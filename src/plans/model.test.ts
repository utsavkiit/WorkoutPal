import test from "node:test";
import assert from "node:assert/strict";
import {
  weekStart,
  nextWeek,
  selectPlan,
  planProgress,
  isPlanDaySession,
  suggestPlanDay,
  planTargets,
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

// WP-044 scenario: the week of Dec 7–13, 2026. A 4-day plan was replaced
// mid-week by a 5-day plan. The new plan has a new plan id and a new
// accessories day, but the day ids carried over from the old plan are
// identical, so the three completed workouts still fulfil those days.
const wp044OldPlanId = "b6a06d32-48a2-4d92-9d27-ef3b84591003";
const wp044NewPlanId = "bc871461-1fab-4378-aab1-09bab0d8858f";
const wp044AccessoriesDayId = "27fad731-bfcf-4d22-8bae-1b690515b261";
const wp044DayIds = {
  upperA: "b6a06d32-48a2-4d92-9d27-ef3b84591010",
  lowerA: "b6a06d32-48a2-4d92-9d27-ef3b84591011",
  upperB: "b6a06d32-48a2-4d92-9d27-ef3b84591012",
  lowerB: "b6a06d32-48a2-4d92-9d27-ef3b84591013",
};
const wp044Week = "2026-12-07";
const wp044PlanDay = (id: string, name: string) => ({
  id,
  name,
  rationale: "",
  evidenceWorkoutIds: [],
  exercises: [
    { exerciseId: "bench", name: "Bench", type: "weighted" as const, setCount: 3 },
  ],
});
const wp044OldPlan: TrainingPlan = {
  version: 1,
  id: wp044OldPlanId,
  name: "Weekly hypertrophy - Dec 7-13",
  timezone: "America/New_York",
  effectiveWeek: wp044Week,
  createdAt: "2026-12-07T04:51:00Z",
  sourceRunId: null,
  rationale: "",
  days: [
    wp044PlanDay(wp044DayIds.upperA, "Upper A - Hotel gym"),
    wp044PlanDay(wp044DayIds.lowerA, "Lower A"),
    wp044PlanDay(wp044DayIds.upperB, "Upper B"),
    wp044PlanDay(wp044DayIds.lowerB, "Lower B"),
  ],
};
const wp044NewPlan: TrainingPlan = {
  ...wp044OldPlan,
  id: wp044NewPlanId,
  createdAt: "2026-12-10T14:22:44Z",
  days: [
    wp044PlanDay(wp044DayIds.upperA, "Upper A - Hotel gym"),
    wp044PlanDay(wp044DayIds.lowerA, "Lower A"),
    wp044PlanDay(wp044DayIds.upperB, "Upper B"),
    wp044PlanDay(wp044AccessoriesDayId, "Upper B accessories"),
    wp044PlanDay(wp044DayIds.lowerB, "Lower B"),
  ],
};
const wp044At = new Date("2026-12-10T14:40:00Z"); // Thu Dec 10, 09:40 ET
function wp044Session(
  id: string,
  dayId: string,
  planId: string,
  weekStart: string,
  endedAt: string,
): WorkoutSession {
  return session(dayId, {
    id,
    endedAt,
    planAssignment: {
      planId,
      dayId,
      weekStart,
      timezone: "America/New_York",
    },
  });
}
const wp044Sessions = [
  wp044Session(
    "upper-a-mon",
    wp044DayIds.upperA,
    wp044OldPlanId,
    wp044Week,
    "2026-12-07T13:00:00Z",
  ),
  wp044Session(
    "lower-a-tue",
    wp044DayIds.lowerA,
    wp044OldPlanId,
    wp044Week,
    "2026-12-09T13:00:00Z",
  ),
  wp044Session(
    "upper-b-thu",
    wp044DayIds.upperB,
    wp044OldPlanId,
    wp044Week,
    "2026-12-10T13:35:00Z",
  ),
];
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
test("a same-week revision keeps days completed under the superseded plan", () => {
  // The revision is newer, so it is the selected plan (unchanged behavior).
  assert.equal(selectPlan([wp044OldPlan, wp044NewPlan], wp044At)?.id, wp044NewPlanId);
  const progress = planProgress(wp044NewPlan, wp044Sessions, wp044At);
  assert.deepEqual(progress.completedDayIds, [
    wp044DayIds.upperA,
    wp044DayIds.lowerA,
    wp044DayIds.upperB,
  ]);
  // The new accessories day is the first incomplete day.
  assert.equal(progress.nextDayId, wp044AccessoriesDayId);
  assert.equal(progress.weeklyAttendance, 3);
  assert.equal(progress.unmatchedSessions.length, 0);
  // The superseded plan still reads its own week the same way.
  const superseded = planProgress(wp044OldPlan, wp044Sessions, wp044At);
  assert.deepEqual(superseded.completedDayIds, [
    wp044DayIds.upperA,
    wp044DayIds.lowerA,
    wp044DayIds.upperB,
  ]);
  assert.equal(superseded.nextDayId, wp044DayIds.lowerB);
});
test("sessions for days outside the selected plan, other weeks, or no assignment never fulfil a day", () => {
  const progress = planProgress(
    wp044NewPlan,
    [
      // Day id that the selected plan does not contain (dropped by a revision).
      wp044Session(
        "dropped-day",
        "dropped-by-revision",
        wp044NewPlanId,
        wp044Week,
        "2026-12-10T12:00:00Z",
      ),
      // Right day id, but started in a previous Monday week.
      wp044Session(
        "previous-week",
        wp044DayIds.upperA,
        wp044NewPlanId,
        "2026-11-30",
        "2026-12-10T13:00:00Z",
      ),
      // Carried-over day id, but started under a plan of another week.
      wp044Session(
        "other-week-revision",
        wp044DayIds.lowerA,
        "revision-of-another-week",
        "2026-11-30",
        "2026-12-10T14:00:00Z",
      ),
      // No plan assignment: attendance only.
      session("legacy", {
        id: "legacy",
        planAssignment: null,
        endedAt: "2026-12-10T15:00:00Z",
      }),
    ],
    wp044At,
  );
  assert.deepEqual(progress.completedDayIds, []);
  assert.equal(progress.nextDayId, wp044DayIds.upperA);
  // Every completed, non-empty session that ended this week still counts once
  // toward attendance, including the unassigned one.
  assert.equal(progress.weeklyAttendance, 4);
  assert.deepEqual(
    progress.unmatchedSessions.map((u) => u.sessionId),
    ["legacy"],
  );
});
test("active-workout day matching uses day id and week start, not plan id", () => {
  const carried = {
    planId: wp044OldPlanId,
    dayId: wp044DayIds.upperA,
    weekStart: wp044Week,
    timezone: "America/New_York",
  };
  assert.equal(isPlanDaySession(carried, wp044NewPlan, wp044Week), true);
  assert.equal(isPlanDaySession(carried, wp044NewPlan, "2026-12-14"), false);
  assert.equal(
    isPlanDaySession({ ...carried, dayId: "not-a-plan-day" }, wp044NewPlan, wp044Week),
    false,
  );
  assert.equal(isPlanDaySession(null, wp044NewPlan, wp044Week), false);
  assert.equal(isPlanDaySession(undefined, wp044NewPlan, wp044Week), false);
});

test("coach targets come from the day being trained, then from the first day that has the exercise", () => {
  const target = (min: number) => ({ reps: { min, max: min + 2 }, weight: { min: 135, max: 145, unit: "lb" as const } });
  const bench = plan.days[0].exercises[0];
  const withTargets: TrainingPlan = {
    ...plan,
    days: [
      { ...plan.days[0], exercises: [{ ...bench, target: target(8) }] },
      { ...plan.days[1], exercises: [{ ...bench, target: target(4) }, { ...bench, exerciseId: "row", target: target(10) }] },
    ],
  };
  validatePlan(withTargets);
  assert.equal(planTargets(withTargets, "b").bench.reps.min, 4);
  assert.equal(planTargets(withTargets, "a").bench.reps.min, 8);
  assert.equal(planTargets(withTargets, "a").row.reps.min, 10);
  assert.equal(planTargets(withTargets).bench.reps.min, 8);
  assert.deepEqual(planTargets(plan, "a"), {});
  assert.throws(() =>
    validatePlan({ ...plan, days: [{ ...plan.days[0], exercises: [{ ...bench, target: { reps: { min: 9, max: 8 }, weight: null } }] }] }),
  );
});
