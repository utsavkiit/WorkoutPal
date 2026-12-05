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

function remoteWorkout(db: any, id: string, planAssignment: unknown) {
  const workout = db.getWorkout(id);
  return workout.then((w: any) => ({
    id: w.id,
    owner_id: w.ownerId,
    routine_id: w.routineId,
    name: w.name,
    status: w.status,
    started_at: w.startedAt,
    ended_at: w.endedAt,
    updated_at: new Date(new Date(w.updatedAt).getTime() + 60000).toISOString(),
    plan_assignment: planAssignment,
    workout_exercises: w.exercises.map((e: any) => ({
      id: e.id,
      exercise_id: e.exerciseId,
      exercise_name: e.exerciseName,
      exercise_type: e.exerciseType,
      sort_order: e.sortOrder,
      updated_at: w.updatedAt,
      workout_sets: e.sets.map((s: any) => ({
        id: s.id,
        workout_exercise_id: s.workoutExerciseId,
        set_number: s.setNumber,
        weight: s.weight,
        reps: s.reps,
        unit: s.unit,
        completed_at: s.completedAt,
        updated_at: s.updatedAt,
      })),
    })),
  }));
}

const emptyBundle = {
  exercises: [],
  routines: [],
  preference: null,
  coachingProfiles: [],
  coachingCheckIns: [],
  coachReviews: [],
  coachingRequests: [],
  coachFeedback: [],
  coachProposals: [],
  coachMemories: [],
  coachSummaries: [],
  coachSessions: [],
  coachMessages: [],
  coachMemoryEpisodes: [],
  coachMemoryCandidates: [],
  coachFactEvidence: [],
  trainingPlans: [],
  planRuns: [],
  planDecisions: [],
  workoutDeletions: [],
};

test("linking an existing workout updates weekly credit, syncs, and survives merge and deletion", async () => {
  try {
    const db = await import("./database");
    await db.initializeDatabase();
    const exercise = (await db.listExercises())[0];
    const routineId = await db.saveRoutine({
      name: "Workout A",
      exercises: [{ exerciseId: exercise.id, setCount: 1 }],
    });
    await db.createManualPlan("Weekly", [routineId, routineId]);
    const plan = (await db.listTrainingPlans())[0];

    // A Saved workout completed without a plan day.
    const sessionId = await db.createWorkout(routineId);
    const active = (await db.getActiveWorkout())!;
    await db.setSetCompletion(active.exercises[0].sets[0].id, {
      completed: true,
      weight: 100,
      reps: 5,
    });
    await db.finishWorkout(sessionId);

    let progress = (await db.getTrainingProgress())!;
    assert.equal(progress.weeklyAttendance, 1);
    assert.equal(progress.completedDayIds.length, 0);
    assert.equal(progress.unmatchedSessions.length, 1);
    // Identical duplicate days make the match ambiguous, so no suggestion.
    assert.equal(progress.unmatchedSessions[0].suggestedDayId, null);

    // Link to the first day.
    await db.linkSessionToPlanDay(sessionId, plan.days[0].id);
    progress = (await db.getTrainingProgress())!;
    assert.deepEqual(progress.completedDayIds, [plan.days[0].id]);
    assert.equal(progress.weeklyAttendance, 1);
    assert.equal(progress.unmatchedSessions.length, 0);
    assert.equal(
      (await db.getWorkout(sessionId))!.planAssignment!.dayId,
      plan.days[0].id,
    );
    const snapshot = (await db.getOutbox()).find(
      (o) => o.entity === "workout" && o.entity_id === sessionId,
    )!;
    assert.equal(JSON.parse(snapshot.payload).planAssignment.dayId, plan.days[0].id);

    // Correct to the second day (relink, not a duplicate).
    await db.linkSessionToPlanDay(sessionId, plan.days[1].id);
    progress = (await db.getTrainingProgress())!;
    assert.deepEqual(progress.completedDayIds, [plan.days[1].id]);
    assert.equal((await db.getWorkout(sessionId))!.planAssignment!.dayId, plan.days[1].id);

    // Unlink returns the workout to weekly credit only.
    await db.unlinkSessionFromPlan(sessionId);
    progress = (await db.getTrainingProgress())!;
    assert.equal(progress.completedDayIds.length, 0);
    assert.equal(progress.unmatchedSessions.length, 1);

    // A newer remote unlink removes a local link on merge.
    await db.linkSessionToPlanDay(sessionId, plan.days[0].id);
    await db.mergeRemoteData({
      ...emptyBundle,
      workouts: [await remoteWorkout(db, sessionId, null)],
    });
    assert.equal((await db.getWorkout(sessionId))!.planAssignment, null);

    // A newer remote relink replaces the local link on merge.
    await db.mergeRemoteData({
      ...emptyBundle,
      workouts: [
        await remoteWorkout(db, sessionId, {
          planId: plan.id,
          dayId: plan.days[1].id,
          weekStart: progress.weekStart,
          timezone: plan.timezone,
        }),
      ],
    });
    assert.equal(
      (await db.getWorkout(sessionId))!.planAssignment!.dayId,
      plan.days[1].id,
    );

    // Deletion reconciliation removes the workout and its link.
    await db.mergeWorkoutDeletions([sessionId]);
    assert.equal(await db.getWorkout(sessionId), null);
    assert.equal((await db.getTrainingProgress())!.weeklyAttendance, 0);
  } finally {
    hooks.deregister();
    raw.close();
    delete (globalThis as any).__planTestSQLite;
  }
});
