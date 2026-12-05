import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  planSchema,
  insertPlan,
  readPlans,
  assignSession,
  upsertSessionAssignment,
  unassignSession,
  insertDecision,
  readDecisions,
} from "./planStore";
import { TrainingPlan } from "../plans/model";
function adapter(db: DatabaseSync): any {
  return {
    runAsync: async (sql: string, ...params: any[]) =>
      db.prepare(sql).run(...params),
    getFirstAsync: async (sql: string, ...params: any[]) =>
      db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, ...params: any[]) =>
      db.prepare(sql).all(...params),
  };
}
const plan: TrainingPlan = {
  version: 1,
  id: "plan",
  name: "Strength",
  timezone: "UTC",
  effectiveWeek: "2026-11-30",
  createdAt: "2026-12-01T12:00:00Z",
  sourceRunId: null,
  rationale: "Created by you",
  days: [
    {
      id: "a",
      name: "A",
      rationale: "",
      evidenceWorkoutIds: [],
      exercises: [
        { exerciseId: "bench", name: "Bench", type: "weighted", setCount: 3 },
      ],
    },
  ],
};
test("additive upgrade preserves existing sessions and routines; plan and links survive restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "plans-"));
  const file = join(dir, "test.db");
  let db = new DatabaseSync(file);
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; CREATE TABLE workout_sessions(id TEXT PRIMARY KEY); CREATE TABLE routines(id TEXT PRIMARY KEY,name TEXT); INSERT INTO routines VALUES('old','Original'); INSERT INTO workout_sessions VALUES('session');",
    );
    db.exec(planSchema);
    db.exec(planSchema);
    await insertPlan(adapter(db), plan);
    await insertPlan(adapter(db), plan);
    const reordered = {
      ...plan,
      days: plan.days.map((d) => ({
        ...d,
        exercises: d.exercises.map((e) => ({
          setCount: e.setCount,
          type: e.type,
          name: e.name,
          exerciseId: e.exerciseId,
        })),
      })),
    };
    await insertPlan(adapter(db), reordered);
    await assignSession(adapter(db), "session", {
      planId: "plan",
      dayId: "a",
      weekStart: "2026-11-30",
      timezone: "UTC",
    });
    db.close();
    db = new DatabaseSync(file);
    db.exec("PRAGMA foreign_keys=ON");
    assert.equal((await readPlans(adapter(db))).length, 1);
    assert.equal(
      db.prepare("select name from routines").get()?.name,
      "Original",
    );
    assert.equal(
      db.prepare("select count(*) n from workout_plan_links").get()?.n,
      1,
    );
    await assert.rejects(
      () => insertPlan(adapter(db), { ...plan, name: "Mutated" }),
      /adopted differently/,
    );
    await assert.rejects(() =>
      assignSession(adapter(db), "session", {
        planId: "missing",
        dayId: "a",
        weekStart: "2026-11-30",
        timezone: "UTC",
      }),
    );
    db.exec("DELETE FROM workout_sessions WHERE id='session'");
    assert.equal(
      db.prepare("select count(*) n from workout_plan_links").get()?.n,
      0,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("atomic adoption rollback prevents partial plan and decision records", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE workout_sessions(id TEXT PRIMARY KEY);" + planSchema);
  const db = adapter(raw);
  try {
    raw.exec("BEGIN");
    await insertPlan(db, plan);
    await insertDecision(db, {
      id: "run",
      status: "accepted",
      planId: "plan",
      decidedAt: "2026-12-04T12:00:00Z",
    });
    raw.exec("ROLLBACK");
    assert.equal((await readPlans(db)).length, 0);
    assert.equal((await readDecisions(db)).length, 0);
    await insertDecision(db, {
      id: "run",
      status: "declined",
      planId: null,
      decidedAt: "2026-12-04T12:00:00Z",
    });
    await assert.rejects(
      () =>
        insertDecision(db, {
          id: "run",
          status: "accepted",
          planId: "plan",
          decidedAt: "2026-12-04T12:00:00Z",
        }),
      /different decision/,
    );
  } finally {
    raw.close();
  }
});

test("plan links can be corrected and removed without disturbing the workout", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE workout_sessions(id TEXT PRIMARY KEY);" + planSchema);
  raw.exec("INSERT INTO workout_sessions VALUES('session')");
  const db = adapter(raw);
  try {
    await insertPlan(db, plan);
    const a = { planId: "plan", dayId: "a", weekStart: "2026-11-30", timezone: "UTC" };
    await assignSession(db, "session", a);
    // Correcting a link overwrites rather than adding a duplicate.
    await upsertSessionAssignment(db, "session", {
      ...a,
      dayId: "a",
    });
    assert.equal(
      raw.prepare("select count(*) n from workout_plan_links").get()?.n,
      1,
    );
    await upsertSessionAssignment(db, "session", {
      planId: "plan",
      dayId: "a",
      weekStart: "2026-11-30",
      timezone: "UTC",
    });
    assert.equal(
      raw
        .prepare("select payload from workout_plan_links where session_id='session'")
        .get()?.payload,
      JSON.stringify(a),
    );
    // Unlinking removes the link but the workout row survives.
    await unassignSession(db, "session");
    assert.equal(
      raw.prepare("select count(*) n from workout_plan_links").get()?.n,
      0,
    );
    assert.equal(
      raw.prepare("select count(*) n from workout_sessions").get()?.n,
      1,
    );
    // Linking to a nonexistent plan day is rejected.
    await assert.rejects(
      () =>
        upsertSessionAssignment(db, "session", {
          planId: "plan",
          dayId: "missing",
          weekStart: "2026-11-30",
          timezone: "UTC",
        }),
      /does not belong to a saved plan/,
    );
  } finally {
    raw.close();
  }
});
