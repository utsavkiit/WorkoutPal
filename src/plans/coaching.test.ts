import test from "node:test";
import assert from "node:assert/strict";
import {
  proposalErrors,
  planModelInput,
  proposalIsStale,
  PlanGenerationInput,
  PlanProposal,
} from "./coaching";
import { buildCoachingContext } from "../coaching/context";
import { calculateWeeklyCoachingMetrics } from "../coaching/metrics";
import { CoachingProfileV1 } from "../coaching/goals";
import { WorkoutSession } from "../types";
const profile: CoachingProfileV1 = {
  schemaVersion: 1,
  id: "profile",
  revision: 1,
  effectiveAt: "2026-12-01T12:00:00Z",
  updatedAt: "2026-12-01T12:00:00Z",
  goals: [],
  constraints: {
    availableDaysPerWeek: 3,
    sessionMinutes: 45,
    equipment: ["barbell"],
    considerations: null,
  },
  preferences: { preferredExerciseIds: [], avoidedExerciseIds: [] },
  consent: {
    coachingEnabled: true,
    shareWorkoutHistory: true,
    includeCheckIns: false,
    consentedAt: "2026-12-01T12:00:00Z",
    revokedAt: null,
  },
  weeklyReview: {
    enabled: false,
    dayOfWeek: 1,
    timezone: "UTC",
    notificationEnabled: false,
  },
};
const at = new Date("2026-12-04T15:00:00Z");
const context = buildCoachingContext({
  profile,
  metrics: calculateWeeklyCoachingMetrics([], profile, at),
  workouts: [],
  currentRoutine: null,
  includeCurrentWeek: true,
  generatedAt: at.toISOString(),
});
const input: PlanGenerationInput = {
  version: 1,
  context,
  currentPlan: null,
  requestedAt: at.toISOString(),
};
const exercise = context.exerciseCatalog!.find(
  (e) => e.equipment.toLowerCase() === "barbell",
)!;
const proposal: PlanProposal = {
  name: "Strength",
  rationale: "Three short sessions for the selected frequency.",
  limitations: ["No recorded workouts."],
  days: [1, 2, 3].map((n) => ({
    id: `day-${n}`,
    name: `Workout ${n}`,
    rationale: "Practice a supported lift.",
    evidenceWorkoutIds: [],
    exercises: [
      {
        exerciseId: exercise.id,
        name: exercise.name,
        type: exercise.type as "weighted",
        setCount: 3,
      },
    ],
  })),
};
test("whole-plan validation enforces frequency, catalog, equipment, evidence and weekly limits", () => {
  assert.deepEqual(proposalErrors(proposal, input), []);
  assert.ok(
    proposalErrors({ ...proposal, days: proposal.days.slice(1) }, input).length,
  );
  const invalid = structuredClone(proposal);
  invalid.days[0].evidenceWorkoutIds = ["invented"];
  assert.ok(proposalErrors(invalid, input).length);
  const avoided = structuredClone(input);
  avoided.context.profile.preferences.avoidedExerciseIds = [exercise.id];
  assert.ok(proposalErrors(proposal, avoided).length);
  const missing = structuredClone(input);
  missing.context.profile.constraints.equipment = ["dumbbell"];
  assert.ok(proposalErrors(proposal, missing).length);
  const volume = structuredClone(proposal);
  volume.days.forEach((d) => (d.exercises[0].setCount = 10));
  assert.ok(proposalErrors(volume, input).length);
});
test("generation snapshot preserves earlier preferences and detects context changes", () => {
  const snapshot = structuredClone(input);
  const changed = structuredClone(context);
  changed.profile.constraints.availableDaysPerWeek = 2;
  changed.generationKey = "new";
  assert.equal(snapshot.context.profile.constraints.availableDaysPerWeek, 3);
  assert.equal(proposalIsStale(snapshot, changed, null), true);
  assert.equal(proposalIsStale(snapshot, context, null), false);
});
test("plan generation includes this weeks completed sessions while legacy reviews stay bounded", () => {
  const workout: WorkoutSession = {
    id: "today",
    name: "Today",
    ownerId: null,
    routineId: null,
    status: "completed",
    startedAt: "2026-12-04T12:00:00Z",
    endedAt: "2026-12-04T13:00:00Z",
    updatedAt: "2026-12-04T13:00:00Z",
    exercises: [],
  };
  const base = {
    profile,
    metrics: calculateWeeklyCoachingMetrics([workout], profile, at),
    workouts: [workout],
    currentRoutine: null,
    generatedAt: at.toISOString(),
  };
  assert.equal(buildCoachingContext(base).evidenceWorkouts.length, 0);
  const current = buildCoachingContext({ ...base, includeCurrentWeek: true });
  assert.equal(current.evidenceWorkouts.length, 1);
  assert.notEqual(current.generationKey, context.generationKey);
});

test('compact prompts preserve every workout and completed set without mutating audit evidence', () => {
 const evidence = [{id:'workout',name:'Training',startedAt:'2026-12-04T12:00:00Z',endedAt:'2026-12-04T13:00:00Z',durationMinutes:60,exercises:[{exerciseId:'bench',name:'Bench',type:'weighted',sets:[{id:'set',weight:100,reps:5,unit:'lb',completedAt:'2026-12-04T12:30:00Z'}]}]}];
 const source = {...input,context:{...input.context,evidenceWorkouts:evidence}};
 const original = JSON.stringify(source);
 const compact = planModelInput(source);
 assert.equal(compact.context.evidenceWorkouts[0].id,'workout');
 assert.deepEqual(compact.context.evidenceWorkouts[0].exercises[0].sets,[[100,5,'lb']]);
 assert.equal(JSON.stringify(source),original);
 assert.equal(source.context.evidenceWorkouts[0].exercises[0].sets[0].id,'set');
});
