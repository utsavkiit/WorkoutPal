import test from "node:test";
import assert from "node:assert/strict";
import {
  weekStart,
  nextWeek,
  selectPlan,
  planProgress,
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
  assert.equal(planProgress(plan, sessions, at).completedDayIds.length, 0);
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
