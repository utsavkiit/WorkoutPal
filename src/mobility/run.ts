import { findMove } from './catalog';
import { MobilityMoveRecord, MobilityPlanSession, MobilitySession, PlannedMove, Side } from './model';

/** Time to get into position before each hold. */
export const PREPARE_SECONDS = 5;
const SECONDS_PER_REP = 3;

export interface Step { move: number; set: number; side: Side | null }
/** A session in progress. It is saved after every step, so closing the app loses at most the current hold. */
export interface MobilityRun {
  id: string;
  planId: string;
  planSessionId: string;
  weekStart: string;
  name: string;
  startedAt: string;
  moves: PlannedMove[];
  /** Position in `stepsOf(moves)`; equal to its length once every step was done or skipped. */
  index: number;
  completed: number[];
  activeSeconds: number;
  endedAt: string | null;
}

export function stepsOf(moves: PlannedMove[]): Step[] {
  return moves.flatMap((planned, move) => {
    const sides: (Side | null)[] = findMove(planned.moveId)?.eachSide ? ['left', 'right'] : [null];
    return Array.from({ length: planned.sets }, (_, index) => sides.map((side) => ({ move, set: index + 1, side }))).flat();
  });
}

export function estimatedMinutes(moves: PlannedMove[]): number {
  const seconds = stepsOf(moves).reduce((total, step) => {
    const move = moves[step.move];
    return total + PREPARE_SECONDS + (move.seconds ?? (move.reps ?? 0) * SECONDS_PER_REP);
  }, 0);
  return Math.max(1, Math.round(seconds / 60));
}

export function startRun(input: { id: string; planId: string; session: MobilityPlanSession; weekStart: string; startedAt: string }): MobilityRun {
  return { id: input.id, planId: input.planId, planSessionId: input.session.id, weekStart: input.weekStart, name: input.session.name, startedAt: input.startedAt, moves: input.session.moves, index: 0, completed: [], activeSeconds: 0, endedAt: null };
}

/** Moves on from the current step, either finished or skipped. */
export function advance(run: MobilityRun, outcome: 'completed' | 'skipped', activeSeconds: number, at: string): MobilityRun {
  const total = stepsOf(run.moves).length;
  if (run.index >= total) return run;
  const index = run.index + 1;
  return { ...run, index, completed: outcome === 'completed' ? [...run.completed, run.index] : run.completed, activeSeconds, endedAt: index >= total ? at : null };
}

/** Goes straight to the summary, leaving the remaining steps undone. */
export const finishEarly = (run: MobilityRun, activeSeconds: number, at: string): MobilityRun => ({ ...run, index: stepsOf(run.moves).length, activeSeconds, endedAt: at });
export const isFinished = (run: MobilityRun) => run.index >= stepsOf(run.moves).length;

export function moveRecords(run: MobilityRun): MobilityMoveRecord[] {
  const steps = stepsOf(run.moves);
  return run.moves.map((planned, index) => {
    const known = findMove(planned.moveId); const eachSide = !!known?.eachSide;
    const completed = run.completed.map((position) => steps[position]).filter((step) => step.move === index)
      .map(({ set, side }) => ({ set, side, ...(planned.seconds != null ? { seconds: planned.seconds } : { reps: planned.reps }) }));
    // A set done on each side counts once both sides are finished.
    const completedSets = Array.from({ length: planned.sets }, (_, set) => completed.filter((entry) => entry.set === set + 1).length).filter((count) => count === (eachSide ? 2 : 1)).length;
    return { ...planned, name: known?.name ?? planned.moveId, eachSide, completedSets, completed };
  });
}

export function sessionFromRun(run: MobilityRun, { note, ownerId, at }: { note: string; ownerId: string | null; at: string }): MobilitySession {
  return { id: run.id, ownerId, planId: run.planId, planSessionId: run.planSessionId, weekStart: run.weekStart, name: run.name, startedAt: run.startedAt, endedAt: run.endedAt ?? at, activeSeconds: Math.round(run.activeSeconds), moves: moveRecords(run), note: note.trim() || null, updatedAt: at };
}
