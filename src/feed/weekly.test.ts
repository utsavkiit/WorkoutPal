import test from "node:test";
import assert from "node:assert/strict";
import { countWeekWorkouts, weeklyProgressLabel } from "./weekly";
import { planProgress, TrainingPlan } from "../plans/model";
import { WorkoutSession } from "../types";

test("weeklyProgressLabel distinguishes planned fulfillment from actual attendance", () => {
  // 2 of 4 planned fulfilled, but 3 actual workouts (one off-plan).
  const label = weeklyProgressLabel({ weeklyAttendance: 3, completedDayIds: ["a", "b"], totalDays: 4, nextDayId: "c" });
  assert.equal(label.headline, "2 of 4 planned workouts completed");
  assert.equal(label.detail, "3 workouts done this week");
  assert.equal(label.complete, false);
});

test("an extra workout does not advance planned-session fulfillment", () => {
  // Zero planned days fulfilled, two actual (off-plan) workouts.
  const label = weeklyProgressLabel({ weeklyAttendance: 2, completedDayIds: [], totalDays: 4, nextDayId: "a" });
  assert.equal(label.headline, "0 of 4 planned workouts completed");
  assert.equal(label.detail, "2 workouts done this week");
});

test("weeklyProgressLabel omits the attendance line when it matches", () => {
  const label = weeklyProgressLabel({ weeklyAttendance: 2, completedDayIds: ["a", "b"], totalDays: 4, nextDayId: "c" });
  assert.equal(label.detail, undefined);
});

test("weeklyProgressLabel marks a complete plan", () => {
  const label = weeklyProgressLabel({ weeklyAttendance: 4, completedDayIds: ["a", "b", "c", "d"], totalDays: 4, nextDayId: null });
  assert.equal(label.complete, true);
  assert.equal(label.detail, undefined);
});

test("weeklyProgressLabel handles an empty plan", () => {
  const label = weeklyProgressLabel({ weeklyAttendance: 0, completedDayIds: [], totalDays: 0, nextDayId: null });
  assert.equal(label.headline, "No planned sessions");
});

test("countWeekWorkouts counts completed non-empty sessions in the current Monday week only", () => {
  const at = new Date("2026-12-04T12:00:00Z"); // Thursday
  const sessions = [
    { status: "completed", endedAt: "2026-12-02T12:00:00Z", exercises: [{ sets: [{ completedAt: "2026-12-02T12:05:00Z" }] }] }, // this week
    { status: "completed", endedAt: "2026-12-02T13:00:00Z", exercises: [{ sets: [{ completedAt: null }] }] }, // empty, skip
    { status: "completed", endedAt: "2026-11-25T12:00:00Z", exercises: [{ sets: [{ completedAt: "2026-11-25T12:05:00Z" }] }] }, // last week, skip
    { status: "active", endedAt: null, exercises: [{ sets: [{ completedAt: "2026-12-02T12:05:00Z" }] }] }, // active, skip
    { status: "completed", endedAt: "2026-12-03T12:00:00Z", exercises: [{ sets: [{ completedAt: "2026-12-03T12:05:00Z" }] }] }, // this week
  ];
  assert.equal(countWeekWorkouts(sessions, at, "UTC"), 2);
});

// Integration: the Home weekly strip consumes the merged WP-038 canonical
// `planProgress` (weeklyAttendance vs completedDayIds), not a reimplemented
// count. An off-plan workout credits attendance without fulfilling a day.
test("weekly strip tracks the canonical WP-038 weeklyAttendance split", () => {
  const plan: TrainingPlan = {
    version: 1,
    id: "plan",
    name: "Strength",
    timezone: "America/New_York",
    effectiveWeek: "2026-11-30",
    createdAt: "2026-12-01T12:00:00Z",
    sourceRunId: null,
    rationale: "Created by you",
    days: ["a", "b"].map((id) => ({
      id,
      name: id,
      rationale: "",
      evidenceWorkoutIds: [],
      exercises: [{ exerciseId: "bench", name: "Bench", type: "weighted", setCount: 3 }],
    })),
  };
  const completedSet = {
    id: "set",
    workoutExerciseId: "exercise",
    setNumber: 1,
    weight: 100,
    reps: 5,
    unit: "lb" as const,
    completedAt: "2026-12-02T13:00:00Z",
    updatedAt: "2026-12-02T13:00:00Z",
  };
  const base: WorkoutSession = {
    id: "s",
    ownerId: null,
    routineId: null,
    name: "s",
    status: "completed",
    startedAt: "2026-12-02T12:00:00Z",
    endedAt: "2026-12-02T13:00:00Z",
    updatedAt: "2026-12-02T13:00:00Z",
    planAssignment: null,
    exercises: [
      {
        id: "exercise",
        sessionId: "s",
        exerciseId: "bench",
        exerciseName: "Bench",
        exerciseType: "weighted",
        sortOrder: 0,
        sets: [completedSet],
      },
    ],
  };
  const assigned: WorkoutSession = {
    ...base,
    id: "a",
    name: "a",
    planAssignment: { planId: plan.id, dayId: "a", weekStart: "2026-11-30", timezone: plan.timezone },
  };
  const offPlan: WorkoutSession = { ...base, id: "off", name: "off", endedAt: "2026-12-03T13:00:00Z" };

  const progress = planProgress(plan, [assigned, offPlan], new Date("2026-12-04T12:00:00Z"));
  assert.equal(progress.weeklyAttendance, 2, "both completed sessions count toward attendance");
  assert.deepEqual(progress.completedDayIds, ["a"], "only the assigned session fulfils a plan day");
  assert.equal(progress.nextDayId, "b");

  const label = weeklyProgressLabel({
    weeklyAttendance: progress.weeklyAttendance,
    completedDayIds: progress.completedDayIds,
    totalDays: plan.days.length,
    nextDayId: progress.nextDayId,
  });
  assert.equal(label.headline, "1 of 2 planned workouts completed");
  assert.equal(label.detail, "2 workouts done this week");
});
