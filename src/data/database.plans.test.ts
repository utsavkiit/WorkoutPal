import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

// Exercise production SQL and orchestration, replacing only the native bridge.
const raw = new DatabaseSync(":memory:");
(globalThis as any).__planTestSQLite = {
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
          "exports.openDatabaseAsync=async()=>globalThis.__planTestSQLite;",
        shortCircuit: true,
      };
    return next(url, context);
  },
  resolve(specifier, context, next) {
    if (specifier === "expo-sqlite")
      return {
        url: "data:text/javascript,export const openDatabaseAsync=async()=>globalThis.__planTestSQLite;",
        shortCircuit: true,
      };
    if (specifier === "expo-crypto") return next("node:crypto", context);
    return next(specifier, context);
  },
});

test("production SQLite plan lifecycle preserves snapshots, serializes starts and reconciles deletion before push", async () => {
  try {
    process.env.EXPO_PUBLIC_E2E_FIXTURES = "1";
    const db = await import("./database");
    await db.initializeDatabase();
    const exercise = (await db.listExercises())[0];
    const routineId = await db.saveRoutine({
      name: "Original workout",
      exercises: [{ exerciseId: exercise.id, setCount: 2 }],
    });
    await db.createManualPlan("Weekly strength", [routineId, routineId]);
    const plan = (await db.listTrainingPlans())[0];
    await db.saveRoutine({
      id: routineId,
      name: "Edited workout",
      exercises: [{ exerciseId: exercise.id, setCount: 1 }],
    });
    assert.equal(
      (await db.listTrainingPlans())[0].days[0].name,
      "Original workout",
    );
    const starts = await Promise.all([
      db.startPlanDay(plan.days[0].id),
      db.startPlanDay(plan.days[1].id),
    ]);
    assert.equal(starts[0], starts[1]);
    assert.equal(
      raw
        .prepare(
          "SELECT count(*) n FROM workout_sessions WHERE status='active'",
        )
        .get()?.n,
      1,
    );
    const workout = (await db.getActiveWorkout())!;
    await assert.rejects(() => db.finishWorkout(workout.id), /one set/);
    await db.setSetCompletion(workout.exercises[0].sets[0].id, {
      completed: true,
      weight: 100,
      reps: 5,
    });
    assert.deepEqual(await db.getWorkoutTargets(workout.planAssignment), {});
    await db.finishWorkout(workout.id);
    assert.equal((await db.getTrainingProgress())?.completedDayIds.length, 1);
    const pending = (await db.getOutbox()).find(
      (item) => item.entity === "workout" && item.entity_id === workout.id,
    )!;
    assert.equal(
      JSON.parse(pending.payload).planAssignment.dayId,
      plan.days[0].id,
    );
    await db.mergeWorkoutDeletions([workout.id]);
    assert.equal(await db.getWorkout(workout.id), null);
    assert.equal((await db.getTrainingProgress())?.completedDayIds.length, 0);
    assert.equal(
      (await db.getOutbox()).some((item) => item.entity_id === workout.id),
      false,
    );
    await db.createManualPlan("Replacement", [routineId]);
    assert.equal((await db.getTrainingProgress())?.plan.id, plan.id);
    assert.equal((await db.listTrainingPlans()).length, 2);
    const fixture = (await db.listPlanRuns())[0];
    const input = {
      version: 1 as const,
      context: (await db.getCoachingContext(new Date(), true))!,
      currentPlan: plan,
      requestedAt: new Date().toISOString(),
    };
    const run = {
      ...fixture,
      id: "98000000-0000-4000-8000-000000000001",
      input,
    };
    await db.storePlanRun(run);
    await Promise.all([
      db.decidePlanRun(run.id, true),
      db.decidePlanRun(run.id, true),
    ]);
    assert.equal(
      (await db.listPlanDecisions()).filter((d) => d.id === run.id).length,
      1,
    );
    const adoption = (await db.getOutbox()).find(
      (item) =>
        item.entity === "coach_plan_adoption" && item.entity_id === run.id,
    )!;
    assert.equal(JSON.parse(adoption.payload).plan.sourceRunId, run.id);
    // The coach's targets survive adoption and sync, and apply from the plan's own week.
    const planned = fixture.proposal!.days[0].exercises[0];
    assert.deepEqual(JSON.parse(adoption.payload).plan.days[0].exercises[0].target, planned.target);
    const adopted = (await db.listTrainingPlans()).find((p) => p.id === run.id)!;
    assert.deepEqual(
      await db.getWorkoutTargets({ planId: run.id, dayId: "day-1", weekStart: adopted.effectiveWeek, timezone: adopted.timezone }),
      { [planned.exerciseId]: planned.target },
    );
    assert.deepEqual(await db.getWorkoutTargets(), {});
    assert.deepEqual(
      await db.getWorkoutTargets(null, new Date(`${adopted.effectiveWeek}T18:00:00Z`)),
      { [planned.exerciseId]: planned.target },
    );
    const stale = { ...run, id: "98000000-0000-4000-8000-000000000002" };
    await db.storePlanRun(stale);
    await db.saveRoutine({
      id: routineId,
      name: "Changed constraints input",
      exercises: [{ exerciseId: exercise.id, setCount: 3 }],
    });
    await assert.rejects(
      () => db.decidePlanRun(stale.id, true),
      /training data changed/,
    );
    assert.equal(
      (await db.listPlanDecisions()).some((d) => d.id === stale.id),
      false,
    );
  } finally {
    hooks.deregister();
    raw.close();
    delete (globalThis as any).__planTestSQLite;
  }
});
