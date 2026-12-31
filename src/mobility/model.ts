import { WeeklyVersion, selectPlan, validTimezone, weekStart } from '../plans/model';
import { findMove } from './catalog';

/** One stretch or drill in a plan. Holds have `seconds`, drills have `reps`. For a move done on each side, both are per side. */
export interface PlannedMove { moveId: string; sets: number; seconds?: number; reps?: number }
export interface MobilityPlanSession { id: string; name: string; moves: PlannedMove[] }
export interface MobilityPlan extends WeeklyVersion {
  version: 1;
  name: string;
  rationale: string;
  sessions: MobilityPlanSession[];
}

export type Side = 'left' | 'right';
/** One finished hold or one finished set of reps on one side. */
export interface CompletedSet { set: number; side: Side | null; seconds?: number; reps?: number }
export interface MobilityMoveRecord extends PlannedMove { name: string; eachSide: boolean; completedSets: number; completed: CompletedSet[] }
export interface MobilitySession {
  id: string;
  ownerId: string | null;
  planId: string;
  planSessionId: string;
  weekStart: string;
  name: string;
  startedAt: string;
  endedAt: string;
  activeSeconds: number;
  moves: MobilityMoveRecord[];
  note: string | null;
  updatedAt: string;
}

const within = (value: unknown, min: number, max: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const text = (value: unknown, max: number) => typeof value === 'string' && !!value.trim() && value.length <= max;

/** Why the app cannot show a planned move, or null when it can. */
export function plannedMoveError(move: PlannedMove): string | null {
  const known = findMove(move?.moveId);
  if (!known) return `Unknown move: ${move?.moveId}.`;
  if (!within(move.sets, 1, 10)) return `${known.name} needs 1 to 10 sets.`;
  if (known.kind === 'hold' ? !within(move.seconds, 5, 600) || move.reps != null : !within(move.reps, 1, 100) || move.seconds != null) return `${known.name} needs ${known.kind === 'hold' ? 'seconds from 5 to 600' : 'reps from 1 to 100'}.`;
  return null;
}
/** Why the app cannot show a plan, or null when it can. Mirrors `public.validate_mobility_plan` in Supabase. */
export function mobilityPlanError(value: unknown): string | null {
  const plan = value as MobilityPlan;
  if (!plan || plan.version !== 1 || !text(plan.id, 100) || !text(plan.name, 100) || typeof plan.rationale !== 'string') return 'The plan needs an id, a name and a rationale.';
  if (!validTimezone(plan.timezone) || !Number.isFinite(Date.parse(plan.createdAt))) return 'The plan needs a timezone and a creation time.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.effectiveWeek) || !Number.isFinite(Date.parse(plan.effectiveWeek)) || weekStart(new Date(`${plan.effectiveWeek}T12:00:00Z`), 'UTC') !== plan.effectiveWeek) return 'The plan must start on a Monday.';
  if (!Array.isArray(plan.sessions) || !within(plan.sessions.length, 1, 14)) return 'The plan needs 1 to 14 sessions.';
  if (new Set(plan.sessions.map((session) => session?.id)).size !== plan.sessions.length) return 'Session ids must be unique.';
  for (const session of plan.sessions) {
    if (!text(session?.id, 100) || !text(session.name, 100) || !Array.isArray(session.moves) || !within(session.moves.length, 1, 15)) return 'Each session needs a name and 1 to 15 moves.';
    for (const move of session.moves) {
      const error = plannedMoveError(move);
      if (error) return error;
    }
  }
  return null;
}

export const isCompletedMove = (move: MobilityMoveRecord) => move.completedSets >= move.sets;

export interface MobilityProgress { plan: MobilityPlan; weekStart: string; completedIds: string[]; nextId: string | null }
/** The plan for this week and which of its sessions are done. A session counts once at least one set of it was finished. */
export function mobilityProgress(plans: MobilityPlan[], sessions: MobilitySession[], at = new Date()): MobilityProgress | null {
  const plan = selectPlan(plans, at);
  if (!plan) return null;
  const start = weekStart(at, plan.timezone);
  const done = new Set(sessions.filter((session) => session.weekStart === start && session.moves.some((move) => move.completed.length)).map((session) => session.planSessionId));
  return {
    plan, weekStart: start,
    completedIds: plan.sessions.filter((session) => done.has(session.id)).map((session) => session.id),
    nextId: plan.sessions.find((session) => !done.has(session.id))?.id ?? null,
  };
}

export const minutesLabel = (activeSeconds: number) => `${Math.max(1, Math.round(activeSeconds / 60))} min`;

/** "2 × 45 s each side", "1 × 10 reps". */
export function doseLabel(move: PlannedMove): string {
  const amount = move.seconds != null ? `${move.seconds} s` : `${move.reps} reps`;
  return `${move.sets} × ${amount}${findMove(move.moveId)?.eachSide ? ' each side' : ''}`;
}
