import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

// Exercise production SQL and orchestration, replacing only the native bridge.
const raw = new DatabaseSync(":memory:");
(globalThis as any).__warmUpTestSQLite = {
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
          "exports.openDatabaseAsync=async()=>globalThis.__warmUpTestSQLite;",
        shortCircuit: true,
      };
    return next(url, context);
  },
  resolve(specifier, context, next) {
    if (specifier === "expo-sqlite")
      return {
        url: "data:text/javascript,export const openDatabaseAsync=async()=>globalThis.__warmUpTestSQLite;",
        shortCircuit: true,
      };
    if (specifier === "expo-crypto") return next("node:crypto", context);
    return next(specifier, context);
  },
});

const BENCH = "00000000-0000-4000-8000-000000000001";
const SQUAT = "00000000-0000-4000-8000-000000000009";
const OWNER = "0f000000-0000-4000-8000-000000000001";
const names = (moves: { moveId: string }[]) => moves.map((move) => move.moveId);

async function finishOneSet(db: typeof import("./database"), id: string) {
  const workout = (await db.getWorkout(id))!;
  await db.setSetCompletion(workout.exercises[0].sets[0].id, { completed: true, weight: 100, reps: 5 });
  await db.finishWorkout(id);
}

test("ticks survive a restart and a changed exercise list, then save, queue and restore with the workout", async () => {
  const db = await import("./database");
  await db.initializeDatabase();
  const id = await db.createWorkout(null);
  assert.deepEqual((await db.getWorkoutMoves(id)).warmUp, []);
  await db.addExerciseToWorkout(id, BENCH);
  const { warmUp, coolDown, planned } = await db.getWorkoutMoves(id);
  assert.deepEqual(names(warmUp), ["march-in-place", "arm-circles", "wall-slides", "upper-back-rotation"]);
  assert.equal(planned.warmUp, false);

  // Quick taps run together without losing one.
  await Promise.all([db.setWorkoutMove(id, "warmUp", warmUp[0], true), db.setWorkoutMove(id, "warmUp", warmUp[1], true), db.setWorkoutMove(id, "coolDown", coolDown[0], true)]);
  await db.setWorkoutMove(id, "warmUp", warmUp[0], false);
  await db.addExerciseToWorkout(id, SQUAT);
  await db.removeWorkoutExercise((await db.getWorkout(id))!.exercises[0].id);
  const legs = await db.getWorkoutMoves(id);
  assert.deepEqual(names(legs.warmUp.filter((move) => move.completedAt)), ["arm-circles"]);
  assert.ok(names(legs.warmUp).includes("bodyweight-squats"));

  await finishOneSet(db, id);
  const saved = (await db.getWorkout(id))!;
  assert.deepEqual(saved.moves, { warmUp: legs.warmUp, coolDown: legs.coolDown }, "skipped moves are kept as skipped");
  const queued = JSON.parse((await db.getOutbox()).find((row) => row.entity === "workout" && row.entity_id === id)!.payload);
  assert.deepEqual(queued.moves, saved.moves);
  await assert.rejects(db.setWorkoutMove(id, "warmUp", warmUp[0], true), /no longer in progress/);

  const remote = (change: object) => ({ id, owner_id: OWNER, routine_id: null, name: "Synced", status: "completed", started_at: saved.startedAt, ended_at: saved.endedAt, updated_at: "2030-01-01T00:00:00.000Z", plan_assignment: null, workout_exercises: [], ...change });
  const empty = { exercises: [], routines: [], preference: null, coachingProfiles: [], coachingCheckIns: [], coachReviews: [], coachingRequests: [], coachFeedback: [], coachProposals: [], coachMemories: [], coachSummaries: [], coachSessions: [], coachMessages: [], coachMemoryEpisodes: [], coachMemoryCandidates: [], coachFactEvidence: [] };
  await db.deleteWorkout(id);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM workout_moves").get()!.n, 0);
  await db.mergeRemoteData({ ...empty, workouts: [remote({ moves: saved.moves })] });
  assert.deepEqual((await db.getWorkout(id))!.moves, saved.moves);
  await db.mergeRemoteData({ ...empty, workouts: [remote({ id: "older", moves: null })] });
  assert.equal((await db.getWorkout("older"))!.moves, null, "older workouts have none");
});

test("a plan day shows its own warm-up, and a bad list never hides the plan", async () => {
  const db = await import("./database");
  const at = new Date("2026-12-29T15:00:00.000Z");
  const day = (id: string, change: object) => ({ id, name: id, rationale: "", evidenceWorkoutIds: [], exercises: [{ exerciseId: SQUAT, name: "Back Squat", type: "weighted", setCount: 1 }], ...change });
  const plan = { version: 1, id: "plan", name: "Week", timezone: "America/New_York", effectiveWeek: "2026-12-28", createdAt: "2026-12-28T12:00:00.000Z", sourceRunId: null, rationale: "", days: [
    day("own", { warmUp: [{ moveId: "cat-cow", sets: 2, reps: 8 }] }), day("bad", { warmUp: [{ moveId: "future-move", sets: 1, reps: 5 }] }),
  ] };
  raw.prepare("INSERT INTO training_plans VALUES (?,?,?)").run("plan", OWNER, JSON.stringify(plan));
  const progress = (await db.getTrainingProgress(at))!;
  const moves = await db.getPlanMoves(progress.plan);
  assert.deepEqual([names(moves.own.warmUp), moves.own.planned.warmUp], [["cat-cow"], true]);
  assert.deepEqual([moves.bad.warmUp[0].moveId, moves.bad.planned.warmUp], ["march-in-place", false]);
  const id = await db.startPlanDay("own", at);
  const active = await db.getWorkoutMoves(id);
  assert.deepEqual([names(active.warmUp), active.planned], [["cat-cow"], { warmUp: true, coolDown: false }]);
  await finishOneSet(db, id);
  assert.equal((await db.getWorkout(id))!.moves!.warmUp[0].completedAt, null);
});
