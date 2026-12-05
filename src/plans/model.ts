import type { ExerciseType, Routine, WorkoutSession } from "../types";

export interface PlanExercise {
  exerciseId: string;
  name: string;
  type: ExerciseType;
  setCount: number;
}
export interface PlanDay {
  id: string;
  name: string;
  exercises: PlanExercise[];
  rationale: string;
  evidenceWorkoutIds: string[];
}
export interface TrainingPlan {
  version: 1;
  id: string;
  name: string;
  days: PlanDay[];
  timezone: string;
  effectiveWeek: string;
  createdAt: string;
  sourceRunId: string | null;
  rationale: string;
}
export interface PlanAssignment {
  planId: string;
  dayId: string;
  weekStart: string;
  timezone: string;
}
export interface PlanDecision {
  id: string;
  status: "accepted" | "declined";
  planId: string | null;
  decidedAt: string;
}
export interface PlanProgress {
  plan: TrainingPlan;
  weekStart: string;
  completedDayIds: string[];
  nextDayId: string | null;
}
export function validTimezone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}
export function weekStart(at: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (kind: string) => parts.find((p) => p.type === kind)!.value;
  const date = new Date(
    `${get("year")}-${get("month")}-${get("day")}T12:00:00Z`,
  );
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
export function nextWeek(start: string) {
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}
export function selectPlan(
  plans: TrainingPlan[],
  at = new Date(),
): TrainingPlan | null {
  return (
    plans
      .filter((p) => p.effectiveWeek <= weekStart(at, p.timezone))
      .sort(
        (a, b) =>
          b.effectiveWeek.localeCompare(a.effectiveWeek) ||
          b.createdAt.localeCompare(a.createdAt) ||
          b.id.localeCompare(a.id),
      )[0] ?? null
  );
}
export function planProgress(
  plan: TrainingPlan,
  sessions: WorkoutSession[],
  at = new Date(),
): PlanProgress {
  const start = weekStart(at, plan.timezone);
  const done = new Set(
    sessions
      .filter(
        (s) =>
          s.status === "completed" &&
          s.planAssignment?.planId === plan.id &&
          s.planAssignment.weekStart === start &&
          s.exercises.some((e) => e.sets.some((set) => !!set.completedAt)),
      )
      .map((s) => s.planAssignment!.dayId),
  );
  return {
    plan,
    weekStart: start,
    completedDayIds: plan.days.filter((d) => done.has(d.id)).map((d) => d.id),
    nextDayId: plan.days.find((d) => !done.has(d.id))?.id ?? null,
  };
}
export function dayFromRoutine(routine: Routine, id: string): PlanDay {
  return {
    id,
    name: routine.name,
    rationale: "",
    evidenceWorkoutIds: [],
    exercises: routine.exercises.map((e) => {
      if (!e.exercise)
        throw new Error("A saved workout contains an unavailable exercise.");
      return {
        exerciseId: e.exerciseId,
        name: e.exercise.name,
        type: e.exercise.type,
        setCount: e.setCount,
      };
    }),
  };
}
export function validatePlan(plan: unknown): asserts plan is TrainingPlan {
  const p = plan as TrainingPlan;
  if (
    !p ||
    p.version !== 1 ||
    typeof p.id !== "string" ||
    !p.id ||
    typeof p.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 100 ||
    !validTimezone(p.timezone) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(p.effectiveWeek) ||
    !Number.isFinite(Date.parse(p.createdAt)) ||
    typeof p.rationale !== "string" ||
    !(p.sourceRunId === null || typeof p.sourceRunId === "string") ||
    !Array.isArray(p.days) ||
    p.days.length < 1 ||
    p.days.length > 7 ||
    new Set(p.days.map((d) => d.id)).size !== p.days.length
  )
    throw new Error("Invalid weekly plan.");
  if (
    weekStart(new Date(`${p.effectiveWeek}T12:00:00Z`), "UTC") !==
    p.effectiveWeek
  )
    throw new Error("Plan must start in a Monday training week.");
  for (const day of p.days) {
    if (
      !day.id ||
      !day.name?.trim() ||
      day.name.length > 100 ||
      typeof day.rationale !== "string" ||
      !Array.isArray(day.evidenceWorkoutIds) ||
      !Array.isArray(day.exercises) ||
      !day.exercises.length ||
      day.exercises.length > 12
    )
      throw new Error("Each day needs a name and 1–12 exercises.");
    if (
      new Set(day.exercises.map((e) => e.exerciseId)).size !==
      day.exercises.length
    )
      throw new Error("An exercise can only appear once per day.");
    for (const e of day.exercises)
      if (
        !e.exerciseId ||
        !e.name?.trim() ||
        !["weighted", "bodyweight"].includes(e.type) ||
        !Number.isInteger(e.setCount) ||
        e.setCount < 1 ||
        e.setCount > 10
      )
        throw new Error("Invalid planned exercise.");
  }
}
