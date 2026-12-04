import { repositories } from '../data/repository';
import { toCompletedSets } from './history';
import { CompletedSet } from './types';

/** First stage of the pipeline: reads local (SQLite, Supabase-synced) workout history. UI never queries Supabase directly. */
export interface WorkoutHistoryRepository { completedSets(): Promise<CompletedSet[]> }

export function createWorkoutHistoryRepository(deps = { history: repositories.workouts.history, exercises: () => repositories.exercises.list() }): WorkoutHistoryRepository {
  return { async completedSets() { const [sessions, exercises] = await Promise.all([deps.history(), deps.exercises()]); return toCompletedSets(sessions, exercises); } };
}
