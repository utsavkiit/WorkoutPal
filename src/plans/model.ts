import type { ExerciseType, Routine, WeightUnit, WorkoutSession } from "../types";
import type { PlannedMove } from "../mobility/model";
import { validTarget } from "./coaching";

/** What the coach wants from each working set. `weight` is null for bodyweight
 * work and for exercises without logged sets to base a weight on. */
export interface SetTarget {
  reps: { min: number; max: number };
  weight: { min: number; max: number; unit: WeightUnit } | null;
}
export interface PlanExercise {
  exerciseId: string;
  name: string;
  type: ExerciseType;
  setCount: number;
  /** Absent in manual plans and in coach plans made before prompt v3. */
  target?: SetTarget;
}
export interface PlanDay {
  id: string;
  name: string;
  exercises: PlanExercise[];
  rationale: string;
  evidenceWorkoutIds: string[];
  /** Absent in most plans; the app then picks moves for the day's exercises. A
   * list the app cannot show is ignored, so it never hides the plan itself. */
  warmUp?: PlannedMove[];
  coolDown?: PlannedMove[];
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
export interface UnmatchedWorkout {
  sessionId: string;
  name: string;
  endedAt: string;
  suggestedDayId: string | null;
}
export interface PlanProgress {
  plan: TrainingPlan;
  weekStart: string;
  completedDayIds: string[];
  nextDayId: string | null;
  /** Number of qualifying workouts finished this Monday week (the weekly
   * training-frequency credit), independent of plan-day assignment. */
  weeklyAttendance: number;
  /** Qualifying workouts finished this week that have no plan-day assignment. */
  unmatchedSessions: UnmatchedWorkout[];
}
export function validTimezone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}
export function localDateKey(at: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (kind: string) => parts.find((p) => p.type === kind)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function weekStart(at: Date, timezone: string): string {
  const date = new Date(`${localDateKey(at, timezone)}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
export function nextWeek(start: string) {
  const date = new Date(`${start}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}
/** What decides which weekly plan is in force. Shared by training and mobility plans. */
export type WeeklyVersion = Pick<
  TrainingPlan,
  "id" | "timezone" | "effectiveWeek" | "createdAt"
>;
export function selectPlan<Plan extends WeeklyVersion>(
  plans: Plan[],
  at = new Date(),
): Plan | null {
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
/** Suggests a plan day for an unmatched workout only on defensible evidence: a
 * unique incomplete day whose exercises exactly match the session's. Ambiguous
 * or empty matches return null so the user selects explicitly. */
export function suggestPlanDay(
  plan: TrainingPlan,
  session: WorkoutSession,
  completedDayIds: Set<string>,
): string | null {
  const sessionIds = new Set(session.exercises.map((e) => e.exerciseId));
  if (!sessionIds.size) return null;
  const matches = plan.days.filter((d) => {
    if (completedDayIds.has(d.id)) return false;
    const dayIds = new Set(d.exercises.map((e) => e.exerciseId));
    if (dayIds.size !== sessionIds.size) return false;
    for (const id of sessionIds) if (!dayIds.has(id)) return false;
    return true;
  });
  return matches.length === 1 ? matches[0].id : null;
}

/** True when a session was started for one of this plan's days in the given
 * Monday week. Day ids are stable across a same-week plan revision, so a
 * session recorded under a superseded revision (different planId) still
 * fulfils the surviving day; the weekStart guard keeps other weeks out. */
export function isPlanDaySession(
  assignment: PlanAssignment | null | undefined,
  plan: TrainingPlan,
  start: string,
): boolean {
  return (
    !!assignment &&
    assignment.weekStart === start &&
    plan.days.some((d) => d.id === assignment.dayId)
  );
}

export function planProgress(
  plan: TrainingPlan,
  sessions: WorkoutSession[],
  at = new Date(),
): PlanProgress {
  const start = weekStart(at, plan.timezone);
  const hasCompletedSet = (s: WorkoutSession) =>
    s.status === "completed" &&
    s.exercises.some((e) => e.sets.some((set) => !!set.completedAt));

  // Specific-day completion preserves the original assigned-session semantics:
  // a completed session fulfils a plan day only when it was started for one of
  // this plan's days in this Monday week (start-week), regardless of when it
  // finished and of which plan revision stored the assignment. A plan revision
  // saved mid-week reuses the day ids it carries over, so earlier workouts for
  // those days must keep counting.
  const done = new Set(
    sessions
      .filter(
        (s) =>
          hasCompletedSet(s) && isPlanDaySession(s.planAssignment, plan, start),
      )
      .map((s) => s.planAssignment!.dayId),
  );

  // Weekly attendance is the training-frequency credit: every completed,
  // non-empty session that finished in this Monday week counts once, whether
  // or not it was launched from a plan day (legacy history and Saved workouts
  // included). Repeat sessions and multiple sessions on one local date each
  // count as a workout, so they never advance specific-day completion.
  const weekSessions = sessions.filter(
    (s) =>
      hasCompletedSet(s) &&
      s.endedAt &&
      weekStart(new Date(s.endedAt), plan.timezone) === start,
  );
  const unmatchedSessions: UnmatchedWorkout[] = weekSessions
    .filter((s) => !s.planAssignment)
    .sort((a, b) => (a.endedAt! < b.endedAt! ? -1 : 1))
    .map((s) => ({
      sessionId: s.id,
      name: s.name,
      endedAt: s.endedAt!,
      suggestedDayId: suggestPlanDay(plan, s, done),
    }));

  return {
    plan,
    weekStart: start,
    completedDayIds: plan.days.filter((d) => done.has(d.id)).map((d) => d.id),
    nextDayId: plan.days.find((d) => !done.has(d.id))?.id ?? null,
    weeklyAttendance: weekSessions.length,
    unmatchedSessions,
  };
}
/** Coach targets by exercise. The day being trained wins; an exercise that is
 * only planned on another day uses the first day that has it. */
export function planTargets(
  plan: TrainingPlan,
  dayId?: string,
): Record<string, SetTarget> {
  const targets: Record<string, SetTarget> = {};
  const days = [...plan.days].sort(
    (a, b) => Number(b.id === dayId) - Number(a.id === dayId),
  );
  for (const e of days.flatMap((day) => day.exercises))
    if (e.target) targets[e.exerciseId] ??= e.target;
  return targets;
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
        e.setCount > 10 ||
        (e.target !== undefined && !validTarget(e.target, e.type))
      )
        throw new Error("Invalid planned exercise.");
  }
}
