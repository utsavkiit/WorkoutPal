import { CompletedSet } from './types';
import { Exercise, WorkoutSession } from '../types';

/** Pure adapter from repository output to engine input. Sets are attributed to the session's end time. */
export function toCompletedSets(sessions: readonly WorkoutSession[], exercises: readonly Pick<Exercise, 'id' | 'muscleGroup'>[]): CompletedSet[] {
  const groups = new Map(exercises.map(e => [e.id, e.muscleGroup]));
  const out: CompletedSet[] = [];
  for (const session of sessions) {
    if (session.status !== 'completed' || !session.endedAt) continue;
    for (const we of session.exercises) for (const set of we.sets) {
      if (!set.completedAt) continue;
      out.push({ setId: set.id, exerciseId: we.exerciseId, exerciseName: we.exerciseName, muscleGroup: groups.get(we.exerciseId) ?? '', performedAt: session.endedAt, rir: null });
    }
  }
  return out;
}
