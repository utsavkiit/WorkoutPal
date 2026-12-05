// Weekly-progress presentation helpers for the Home "This week" strip.
//
// The Home strip consumes the single canonical weekly-progress helper
// (`getTrainingProgress` -> `planProgress`), never an independent counting
// algorithm. WP-038 (#13) is merged and the canonical `PlanProgress` exposes
// the truthful split:
//
//   - `completedDayIds` — specific planned sessions fulfilled by an assigned
//     session. An off-plan workout never marks a planned day complete.
//   - `weeklyAttendance` — every qualifying session finished this Monday week,
//     including off-plan and legacy/Saved workouts.
//
// So "2 of 4 planned workouts completed" only ever comes from actual plan
// matching (`completedDayIds`), and an extra workout is reported separately as
// actual activity. No counting is reimplemented here.
//
// For the no-plan case there is no plan target, so the strip reports actual
// activity (a count of completed sessions finished this week) using the
// canonical `weekStart` boundary, and never invents a goal.

import { weekStart } from "../plans/model";

export interface WeeklyProgressInput {
  /** WP-038 canonical field: all qualifying completed sessions this week. */
  weeklyAttendance: number;
  /** Specific plan days fulfilled by an assigned session. */
  completedDayIds: string[];
  /** Number of days in the plan. */
  totalDays: number;
  /** Next plan day id, or null when every day is complete. */
  nextDayId: string | null;
}

export interface WeeklyProgressLabel {
  /** Primary line, e.g. "2 of 4 planned sessions completed". */
  headline: string;
  /** Optional secondary line distinguishing actual completions, e.g. "3 workouts done this week". */
  detail?: string;
  /** True when a plan exists and all its days are fulfilled. */
  complete?: boolean;
}

export function weeklyProgressLabel(input: WeeklyProgressInput): WeeklyProgressLabel {
  const fulfilled = input.completedDayIds.length;
  const attendance = input.weeklyAttendance;

  if (input.totalDays <= 0) {
    return { headline: "No planned sessions" };
  }

  const headline = `${fulfilled} of ${input.totalDays} planned workouts completed`;
  const detail = attendance !== fulfilled ? `${attendance} ${attendance === 1 ? "workout" : "workouts"} done this week` : undefined;
  const complete = fulfilled >= input.totalDays && input.nextDayId === null;

  return { headline, detail, complete };
}

export interface WeekSession {
  status: string;
  endedAt: string | null;
  exercises: { sets: { completedAt: string | null }[] }[];
}

// Counts completed, non-empty sessions that finished in the current Monday
// week for the given timezone. Reuses the canonical `weekStart` boundary and the
// canonical completion predicate (completed status + at least one completed
// set); this is a plain activity count for the no-plan state, not a
// plan-progress calculation.
export function countWeekWorkouts(sessions: WeekSession[], at: Date, timezone: string): number {
  const start = weekStart(at, timezone);
  return sessions.filter((session) => {
    if (session.status !== "completed" || !session.endedAt) return false;
    if (weekStart(new Date(session.endedAt), timezone) !== start) return false;
    return session.exercises.some((exercise) => exercise.sets.some((set) => !!set.completedAt));
  }).length;
}
