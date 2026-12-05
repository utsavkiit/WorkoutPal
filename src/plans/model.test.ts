import test from "node:test";
import assert from "node:assert/strict";
import {
  weekStart,
  nextWeek,
  selectPlan,
  planProgress,
  suggestPlanDay,
  validatePlan,
  TrainingPlan,
} from "./model";
import { WorkoutSession } from "../types";
const plan: TrainingPlan = {
  version: 1,
  id: "plan",
  name: "Strength",
  timezone: "America/New_York",
  effectiveWeek: "2026-11-30",
  createdAt: "2026-12-01T12:00:00Z",
  sourceRunId: null,
  rationale: "Created by you",
  days: ["a", "b", "c"].map((id) => ({
    id,
    name: id,
    rationale: "",
    evidenceWorkoutIds: [],
    exercises: [
      { exerciseId: "bench", name: "Bench", type: "weighted", setCount: 3 },
    ],
  })),
};
function session(
  dayId: string,
  options: Partial<WorkoutSession> = {},
): WorkoutSession {
  return {
    id: dayId,
    ownerId: null,
    routineId: null,
    name: dayId,
    status: "completed",
    startedAt: "2026-12-02T12:00:00Z",
    endedAt: "2026-12-02T13:00:00Z",
    updatedAt: "2026-12-02T13:00:00Z",
    planAssignment: {
      planId: plan.id,
      dayId,
      weekStart: "2026-11-30",
      timezone: plan.timezone,
    },
    exercises: [
      {
        id: "exercise",
        sessionId: dayId,
        exerciseId: "bench",
        exerciseName: "Bench",
        exerciseType: "weighted",
        sortOrder: 0,
        sets: [
          {
            id: "set",
            workoutExerciseId: "exercise",
            setNumber: 1,
            weight: 100,
            reps: 5,
            unit: "lb",
            completedAt: "2026-12-02T13:00:00Z",
            updatedAt: "2026-12-02T13:00:00Z",
          },
        ],
      },
    ],
    ...options,
  };
}
const at = new Date("2026-12-04T12:00:00Z");
test("Monday week boundaries respect timezone and DST", () => {
  assert.equal(
    weekStart(new Date("2026-12-07T04:59:59Z"), plan.timezone),
    "2026-11-30",
  );
  assert.equal(
    weekStart(new Date("2026-12-07T05:00:00Z"), plan.timezone),
    "2026-12-07",
  );
  assert.equal(
    weekStart(new Date("2026-11-02T05:00:00Z"), plan.timezone),
    "2026-11-02",
  );
  assert.equal(nextWeek("2026-12-28"), "2027-01-04");
});
test("partial completed sessions count; out-of-order and repeats count once", () => {
  const progress = planProgress(
    plan,
    [session("c"), session("c", { id: "repeat" }), session("a")],
    at,
  );
  assert.deepEqual(progress.completedDayIds, ["a", "c"]);
  assert.equal(progress.nextDayId, "b");
});
test("active, empty, unrelated, previous-week sessions never complete a day", () => {
  const sessions = [
    session("a", { status: "active" }),
    session("b", { exercises: [] }),
    session("c", { planAssignment: null }),
    session("a", {
      planAssignment: {
        planId: "plan",
        dayId: "a",
        weekStart: "2026-11-23",
        timezone: plan.timezone,
      },
    }),
  ];
  const progress = planProgress(plan, sessions, at);
  assert.equal(progress.completedDayIds.length, 0);
  // Unassigned and other-week workouts still count toward the weekly target,
  // but never fulfil a specific plan day.
  assert.equal(progress.weeklyAttendance, 2);
  assert.equal(progress.unmatchedSessions.length, 1);
  assert.equal(progress.unmatchedSessions[0].sessionId, "c");
});
test("three pre-plan workouts credit the weekly target without fulfilling days", () => {
  const sessions = [
    session("unused", {
      id: "w1",
      planAssignment: null,
      endedAt: "2026-12-01T12:00:00Z",
    }),
    session("unused", {
      id: "w2",
      planAssignment: null,
      endedAt: "2026-12-02T12:00:00Z",
    }),
    session("unused", {
      id: "w3",
      planAssignment: null,
      endedAt: "2026-12-03T12:00:00Z",
    }),
  ];
  const progress = planProgress(plan, sessions, at);
  assert.equal(progress.weeklyAttendance, 3);
  assert.deepEqual(progress.completedDayIds, []);
  assert.equal(progress.nextDayId, "a");
  assert.equal(progress.unmatchedSessions.length, 3);
});
test("repeat and same-date sessions count toward attendance but not distinct days", () => {
  const sessions = [
    session("a"),
    session("a", { id: "repeat", endedAt: "2026-12-02T14:00:00Z" }),
    session("b", {
      id: "same-date",
      endedAt: "2026-12-02T15:00:00Z",
      planAssignment: {
        planId: plan.id,
        dayId: "b",
        weekStart: "2026-11-30",
        timezone: plan.timezone,
      },
    }),
  ];
  const progress = planProgress(plan, sessions, at);
  assert.equal(progress.weeklyAttendance, 3);
  assert.deepEqual(progress.completedDayIds, ["a", "b"]);
  assert.equal(progress.nextDayId, "c");
});
test("suggestPlanDay matches only an exact, unique, incomplete day", () => {
  const distinct = {
    ...plan,
    days: [
      { ...plan.days[0], exercises: [{ exerciseId: "bench", name: "Bench", type: "weighted" as const, setCount: 3 }] },
      { ...plan.days[1], exercises: [{ exerciseId: "squat", name: "Squat", type: "weighted" as const, setCount: 3 }] },
      { ...plan.days[2], exercises: [{ exerciseId: "dead", name: "Deadlift", type: "weighted" as const, setCount: 3 }] },
    ],
  };
  const benchSession = {
    ...session("a"),
    exercises: [
      { ...session("a").exercises[0], exerciseId: "bench" },
    ],
  };
  assert.equal(suggestPlanDay(distinct, benchSession, new Set()), "a");
  // Completed days are never suggested.
  assert.equal(suggestPlanDay(distinct, benchSession, new Set(["a"])), null);
  // A session matching no day is ambiguous (no defensible evidence).
  const unknown = {
    ...benchSession,
    exercises: [{ ...benchSession.exercises[0], exerciseId: "other" }],
  };
  assert.equal(suggestPlanDay(distinct, unknown, new Set()), null);
  // Duplicate days make an otherwise exact match ambiguous.
  assert.equal(suggestPlanDay(plan, benchSession, new Set()), null);
});
test("deletion recomputes completion and a new week resets while historical association survives", () => {
  const completed = session("a");
  assert.equal(planProgress(plan, [completed], at).nextDayId, "b");
  assert.equal(planProgress(plan, [], at).nextDayId, "a");
  assert.equal(
    planProgress(plan, [completed], new Date("2026-12-07T15:00:00Z")).nextDayId,
    "a",
  );
  assert.equal(completed.planAssignment?.weekStart, "2026-11-30");
});
test("replacement plans activate next week and latest pending version wins", () => {
  const later = {
    ...plan,
    id: "later",
    effectiveWeek: "2026-12-07",
    createdAt: "2026-12-04T12:00:00Z",
  };
  assert.equal(selectPlan([plan, later], at)?.id, "plan");
  assert.equal(
    selectPlan([plan, later], new Date("2026-12-08T12:00:00Z"))?.id,
    "later",
  );
});
test("plan validation rejects malformed or empty days", () => {
  validatePlan(plan);
  assert.throws(() => validatePlan({ ...plan, days: [] }));
  assert.throws(() => validatePlan({ ...plan, effectiveWeek: "2026-12-01" }));
  assert.throws(() =>
    validatePlan({ ...plan, days: [plan.days[0], plan.days[0]] }),
  );
});
