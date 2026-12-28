import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

// Exercise production SQL and orchestration, replacing only the native bridge.
const raw = new DatabaseSync(":memory:");
(globalThis as any).__mobilityTestSQLite = {
  execAsync: async (sql: string) => raw.exec(sql),
  runAsync: async (sql: string, ...values: any[]) =>
    raw.prepare(sql).run(...values),
  getFirstAsync: async (sql: string, ...values: any[]) =>
    raw.prepare(sql).get(...values) ?? null,
  getAllAsync: async (sql: string, ...values: any[]) =>
    raw.prepare(sql).all(...values),
  withTransactionAsync: async (work: () => Promise<void>) => {
    raw.exec("BEGIN");
    try {
      await work();
      raw.exec("COMMIT");
    } catch (error) {
      raw.exec("ROLLBACK");
      throw error;
    }
  },
};
const hooks = registerHooks({
  load(url, context, next) {
    if (url.startsWith("data:text/javascript,"))
      return {
        format: "commonjs",
        source:
          "exports.openDatabaseAsync=async()=>globalThis.__mobilityTestSQLite;",
        shortCircuit: true,
      };
    return next(url, context);
  },
  resolve(specifier, context, next) {
    if (specifier === "expo-sqlite")
      return {
        url: "data:text/javascript,export const openDatabaseAsync=async()=>globalThis.__mobilityTestSQLite;",
        shortCircuit: true,
      };
    if (specifier === "expo-crypto") return next("node:crypto", context);
    return next(specifier, context);
  },
});

const OWNER = "0f000000-0000-4000-8000-000000000001";
const remotePlan = (id: string, change: object = {}) => ({
  id, owner_id: OWNER,
  payload: {
    version: 1, id, name: "Hips week", rationale: "", timezone: "America/New_York", effectiveWeek: "2026-12-28", createdAt: "2026-12-28T12:00:00.000Z",
    sessions: [
      { id: "s1", name: "Hips", moves: [{ moveId: "calf-stretch", sets: 1, seconds: 45 }] },
      { id: "s2", name: "Back", moves: [{ moveId: "cat-cow", sets: 1, reps: 10 }] },
    ],
    ...change,
  },
});

test("a pulled mobility plan runs, survives a restart, saves with its outbox item, and deletes", async () => {
  const db = await import("./database");
  const { advance } = await import("../mobility/run");
  await db.initializeDatabase();
  db.setFoodSessionOwner(OWNER);
  const at = new Date("2026-12-29T15:00:00.000Z");
  assert.equal(await db.getMobilityProgress(at), null);
  // A plan naming a move this version lacks must not hide the good one.
  await db.mergeMobility([remotePlan("p1"), remotePlan("p2", { createdAt: "2026-12-29T12:00:00.000Z", sessions: [{ id: "x", name: "X", moves: [{ moveId: "future-move", sets: 1, seconds: 30 }] }] })], [], OWNER);
  assert.equal((await db.getMobilityProgress(at))!.plan.id, "p1");

  const run = await db.startMobilitySession("s1", at);
  assert.equal((await db.startMobilitySession("s2", at)).id, run.id, "one session at a time");
  let next = advance(run, "completed", 45, at.toISOString());
  await db.saveMobilityRun(next);
  assert.deepEqual(await db.getMobilityRun(), next, "progress is on disk after each step");
  next = advance(next, "completed", 95, at.toISOString());
  await db.finishMobilityRun(next, " Tight ");
  assert.equal(await db.getMobilityRun(), null);
  assert.deepEqual((await db.getMobilityProgress(at))!.completedIds, ["s1"]);
  const [item] = (await db.getOutbox(OWNER)).filter((row) => row.entity === "mobility_session");
  const row = JSON.parse(item.payload);
  assert.deepEqual([row.owner_id, row.note, row.active_seconds, row.moves[0].completedSets, row.week_start], [OWNER, "Tight", 95, 1, "2026-12-28"]);
  assert.equal((await db.getOutbox("someone-else")).filter((other) => other.entity === "mobility_session").length, 0);
  assert.equal((await db.listHistory()).length, 0, "mobility never counts as a strength workout");

  // A pull with an old copy cannot undo a deletion waiting to upload.
  await db.deleteMobilitySession(run.id);
  await db.mergeMobility([], [{ ...row, updated_at: "2030-01-01T00:00:00+00:00" }], OWNER);
  assert.deepEqual(await db.listMobilitySessions(), []);
  assert.ok(JSON.parse((await db.getOutbox(OWNER)).find((other) => other.entity === "mobility_session")!.payload).deleted_at);

  // Restored on a new phone, with Postgres timestamps.
  await db.mergeMobility([], [{ ...row, id: "remote", ended_at: "2026-12-29T10:05:00-05:00" }], OWNER);
  assert.equal((await db.listMobilitySessions())[0].endedAt, "2026-12-29T15:05:00.000Z");
  db.setFoodSessionOwner("someone-else");
  assert.deepEqual([await db.listMobilitySessions(), await db.getMobilityProgress(at)], [[], null], "accounts stay separate");
  db.setFoodSessionOwner(OWNER);
});

test("an unfinished session saves nothing, and a failed save keeps it in progress", async () => {
  const db = await import("./database");
  const at = new Date("2026-12-29T15:00:00.000Z");
  const run = await db.startMobilitySession("s2", at);
  await assert.rejects(db.finishMobilityRun(run, ""), /Finish at least one set/);
  assert.equal((await db.getMobilityRun())!.id, run.id);
  await db.discardMobilityRun();
  assert.equal(await db.getMobilityRun(), null);
  await assert.rejects(db.startMobilitySession("gone", at), /plan changed/);
});
