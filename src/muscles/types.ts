// Pure types for the muscle heatmap pipeline. No React Native or data-layer imports.
export const MUSCLES = ['chest','delt_front','delt_lateral','delt_rear','biceps','triceps','forearms','lats','traps','upper_back','lower_back','abs','obliques','glutes','quads','hamstrings','calves'] as const;
export type MuscleId = typeof MUSCLES[number];
export const MUSCLE_LABELS: Record<MuscleId,string> = {
  chest:'Chest',delt_front:'Front deltoids',delt_lateral:'Lateral deltoids',delt_rear:'Rear deltoids',biceps:'Biceps',triceps:'Triceps',forearms:'Forearms',
  lats:'Lats',traps:'Traps',upper_back:'Upper back',lower_back:'Lower back',abs:'Abs',obliques:'Obliques',glutes:'Glutes',quads:'Quadriceps',hamstrings:'Hamstrings',calves:'Calves',
};

/** One completed set, normalized by the history repository. `rir` is optional and not persisted yet. */
export interface CompletedSet {
  setId: string;
  exerciseId: string;
  exerciseName: string;
  /** Broad catalog group, used only to infer a mapping for custom exercises. */
  muscleGroup: string;
  /** ISO instant the set is attributed to. The repository supplies the workout session's end time: set-level completedAt values can be bulk-stamped (imports) or edited after the fact. */
  performedAt: string;
  rir?: number | null;
}

export type MappingSource = 'curated' | 'inferred';
export interface MuscleContribution { muscle: MuscleId; role: 'primary' | 'secondary'; weight: number }
export type MappingResult =
  | { status: 'mapped'; source: MappingSource; version: string; contributions: MuscleContribution[] }
  | { status: 'unmapped'; version: string };

export interface ExerciseMuscleMapper { readonly version: string; resolve(exercise: { id: string; name: string; muscleGroup: string }): MappingResult }

/** Inclusive range of local calendar days (YYYY-MM-DD). */
export interface DayRange { start: string; end: string }

export interface ExerciseBreakdown { exerciseId: string; name: string; sets: number; direct: number; indirect: number; inferred: boolean }
export interface MuscleStats {
  muscle: MuscleId;
  direct: number;
  indirect: number;
  /** direct + indirect: the "equivalent sets" used for volume bands. */
  equivalent: number;
  frequencyDays: number;
  /** Mean RIR across contributing sets that recorded one; null when none did. */
  avgRir: number | null;
  rirSets: number;
  totalSets: number;
  exercises: ExerciseBreakdown[];
  /** One entry per day in range (zero-filled), equivalent sets that day. */
  daily: { day: string; sets: number }[];
}
export interface UnmappedExercise { exerciseId: string; name: string; sets: number }
export interface MuscleAnalytics {
  range: DayRange;
  timeZone: string;
  mappingVersion: string;
  muscles: Record<MuscleId, MuscleStats>;
  unmapped: UnmappedExercise[];
  totalSets: number;
}
