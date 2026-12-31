import { findMove } from '../mobility/catalog';
import { PlannedMove, plannedMoveError } from '../mobility/model';

export type MoveSection = 'warmUp' | 'coolDown';
export interface TickedMove extends PlannedMove { completedAt: string | null }
/** What a workout's warm-up and cool-down held and what was ticked. Synced as `workout_sessions.moves`. */
export interface WorkoutMoves { warmUp: TickedMove[]; coolDown: TickedMove[] }
/** `planned` says which sections came from the plan rather than from the exercises. */
export interface RecommendedMoves { warmUp: PlannedMove[]; coolDown: PlannedMove[]; planned: Record<MoveSection, boolean> }

const MAX_PLANNED = 8;
const PICKED = 4;
const HOLD_SECONDS = 30;
const REPS: Record<string, number> = { 'march-in-place': 20 };

// Movement before lifting, held stretches after. Each list starts with the best match.
const FOR_MUSCLE: Record<string, Record<MoveSection, string[]>> = {
  Quadriceps: { warmUp: ['bodyweight-squats', 'leg-swings', 'ankle-rocks'], coolDown: ['standing-quad-stretch', 'hip-flexor-stretch'] },
  Hamstrings: { warmUp: ['leg-swings', 'glute-bridge', 'cat-cow'], coolDown: ['seated-forward-fold', 'figure-four-stretch'] },
  Glutes: { warmUp: ['glute-bridge', 'leg-swings', 'bodyweight-squats'], coolDown: ['figure-four-stretch', 'hip-flexor-stretch'] },
  Calves: { warmUp: ['ankle-rocks'], coolDown: ['calf-stretch'] },
  Chest: { warmUp: ['arm-circles', 'wall-slides', 'upper-back-rotation'], coolDown: ['chest-stretch', 'cross-body-shoulder-stretch'] },
  Shoulders: { warmUp: ['wall-slides', 'arm-circles', 'upper-back-rotation'], coolDown: ['cross-body-shoulder-stretch', 'chest-stretch'] },
  Triceps: { warmUp: ['arm-circles', 'wall-slides'], coolDown: ['overhead-triceps-stretch'] },
  Back: { warmUp: ['cat-cow', 'upper-back-rotation', 'arm-circles'], coolDown: ['lat-stretch', 'childs-pose'] },
  Traps: { warmUp: ['arm-circles', 'upper-back-rotation'], coolDown: ['standing-side-bend'] },
  Biceps: { warmUp: ['arm-circles'], coolDown: ['chest-stretch'] },
  Forearms: { warmUp: ['arm-circles'], coolDown: ['cross-body-shoulder-stretch'] },
  Core: { warmUp: ['cat-cow', 'glute-bridge'], coolDown: ['cobra-stretch', 'childs-pose'] },
};
// Also used for a muscle group the user typed.
const WHOLE_BODY: Record<MoveSection, string[]> = { warmUp: ['bodyweight-squats', 'arm-circles', 'leg-swings'], coolDown: ['hip-flexor-stretch', 'childs-pose', 'chest-stretch'] };

export interface TrainedExercise { name: string; muscleGroup: string }
// Deadlifts are filed under Back, but the hips and hamstrings do the lifting.
const muscleOf = ({ name, muscleGroup }: TrainedExercise) => /deadlift/i.test(name) ? 'Hamstrings' : muscleGroup;

function dose(moveId: string): PlannedMove {
  return findMove(moveId)?.kind === 'hold' ? { moveId, sets: 1, seconds: HOLD_SECONDS } : { moveId, sets: 1, reps: REPS[moveId] ?? 10 };
}

/** Takes the best move for each muscle in exercise order, then the second best, until there are enough. */
function pick(exercises: TrainedExercise[], section: MoveSection): PlannedMove[] {
  if (!exercises.length) return [];
  const lists = [...new Set(exercises.map(muscleOf))].map((muscle) => (FOR_MUSCLE[muscle] ?? WHOLE_BODY)[section]);
  const byRank = Array.from({ length: Math.max(...lists.map((list) => list.length)) }, (_, rank) => lists.flatMap((list) => list[rank] ?? [])).flat();
  const ids = new Set([...(section === 'warmUp' ? ['march-in-place'] : []), ...byRank]);
  return [...ids].slice(0, PICKED).map(dose);
}

function usable(moves: PlannedMove[] | undefined): PlannedMove[] | null {
  if (!Array.isArray(moves) || !moves.length || moves.length > MAX_PLANNED) return null;
  return moves.some(plannedMoveError) || new Set(moves.map((move) => move.moveId)).size !== moves.length ? null : moves;
}

/** A plan day's own warm-up and cool-down, or ones matched to the exercises when it has none. */
export function recommendMoves(exercises: TrainedExercise[], day?: Partial<Record<MoveSection, PlannedMove[]>> | null): RecommendedMoves {
  const warmUp = usable(day?.warmUp); const coolDown = usable(day?.coolDown);
  return { warmUp: warmUp ?? pick(exercises, 'warmUp'), coolDown: coolDown ?? pick(exercises, 'coolDown'), planned: { warmUp: !!warmUp, coolDown: !!coolDown } };
}

/** Changing exercises can change the recommendation. A move already ticked always stays. */
export function withTicks(recommended: RecommendedMoves, ticks: WorkoutMoves | null): WorkoutMoves {
  const merge = (section: MoveSection): TickedMove[] => {
    const done = (ticks?.[section] ?? []).filter((move) => move.completedAt);
    const current = new Set(recommended[section].map((move) => move.moveId));
    return [
      ...done.filter((move) => !current.has(move.moveId)),
      ...recommended[section].map((move) => done.find((ticked) => ticked.moveId === move.moveId) ?? { ...move, completedAt: null }),
    ];
  };
  return { warmUp: merge('warmUp'), coolDown: merge('coolDown') };
}

export function markMove(ticks: WorkoutMoves | null, section: MoveSection, { moveId, sets, seconds, reps }: PlannedMove, completedAt: string | null): WorkoutMoves {
  const { warmUp, coolDown } = ticks ?? { warmUp: [], coolDown: [] };
  const others = (section === 'warmUp' ? warmUp : coolDown).filter((ticked) => ticked.moveId !== moveId);
  const planned = { moveId, sets, ...(seconds != null ? { seconds } : { reps }) };
  return { warmUp, coolDown, [section]: completedAt ? [...others, { ...planned, completedAt }] : others };
}
