import { SEEDED_EXERCISES } from '../data/exercises';
import { ExerciseMuscleMapper, MappingResult, MuscleContribution, MuscleId } from './types';

export const MAPPING_VERSION = 'mapping-v1';
/** Estimation heuristics, not scientifically validated measurements. Configurable per mapper. */
export interface MappingWeights { primary: number; secondary: number }
export const DEFAULT_WEIGHTS: MappingWeights = { primary: 1, secondary: 0.5 };

type Entry = { p: MuscleId[]; s?: MuscleId[] };
const M = (p: MuscleId[], s: MuscleId[] = []): Entry => ({ p, s });

// Curated v1 table, keyed by seeded exercise name (resolved to stable seeded IDs below).
const CURATED: Record<string, Entry> = {
  'Barbell Bench Press': M(['chest'], ['delt_front','triceps']),
  'Incline Barbell Bench Press': M(['chest','delt_front'], ['triceps']),
  'Dumbbell Bench Press': M(['chest'], ['delt_front','triceps']),
  'Incline Dumbbell Press': M(['chest','delt_front'], ['triceps']),
  'Chest Fly': M(['chest'], ['delt_front']),
  'Cable Crossover': M(['chest'], ['delt_front']),
  'Push-Up': M(['chest'], ['delt_front','triceps','abs']),
  'Dip': M(['chest','triceps'], ['delt_front']),
  'Back Squat': M(['quads','glutes'], ['hamstrings','lower_back','abs']),
  'Front Squat': M(['quads'], ['glutes','abs','upper_back']),
  'Goblet Squat': M(['quads'], ['glutes','abs']),
  'Leg Press': M(['quads'], ['glutes','hamstrings']),
  'Leg Extension': M(['quads']),
  'Bulgarian Split Squat': M(['quads','glutes'], ['hamstrings']),
  'Walking Lunge': M(['quads','glutes'], ['hamstrings']),
  'Step-Up': M(['quads','glutes'], ['hamstrings','calves']),
  'Deadlift': M(['hamstrings','glutes','lower_back'], ['quads','traps','lats','forearms']),
  'Romanian Deadlift': M(['hamstrings','glutes'], ['lower_back','forearms']),
  'Sumo Deadlift': M(['glutes','quads','hamstrings'], ['lower_back','traps','forearms']),
  'Hip Thrust': M(['glutes'], ['hamstrings']),
  'Leg Curl': M(['hamstrings']),
  'Good Morning': M(['hamstrings','lower_back'], ['glutes']),
  'Glute Bridge': M(['glutes'], ['hamstrings']),
  'Calf Raise': M(['calves']),
  'Pull-Up': M(['lats'], ['biceps','upper_back','forearms','delt_rear']),
  'Chin-Up': M(['lats','biceps'], ['upper_back','forearms']),
  'Lat Pulldown': M(['lats'], ['biceps','upper_back']),
  'Barbell Row': M(['lats','upper_back'], ['biceps','delt_rear','lower_back','forearms']),
  'Dumbbell Row': M(['lats','upper_back'], ['biceps','delt_rear','forearms']),
  'Seated Cable Row': M(['lats','upper_back'], ['biceps','delt_rear']),
  'Chest-Supported Row': M(['upper_back','lats'], ['biceps','delt_rear']),
  'Face Pull': M(['delt_rear','upper_back'], ['traps']),
  'Overhead Press': M(['delt_front'], ['delt_lateral','triceps','traps','abs']),
  'Dumbbell Shoulder Press': M(['delt_front'], ['delt_lateral','triceps']),
  'Arnold Press': M(['delt_front','delt_lateral'], ['triceps']),
  'Lateral Raise': M(['delt_lateral']),
  'Cable Lateral Raise': M(['delt_lateral']),
  'Rear Delt Fly': M(['delt_rear'], ['upper_back']),
  'Upright Row': M(['delt_lateral','traps'], ['biceps']),
  'Shrug': M(['traps'], ['forearms']),
  'Barbell Curl': M(['biceps'], ['forearms']),
  'Dumbbell Curl': M(['biceps'], ['forearms']),
  'Hammer Curl': M(['biceps','forearms']),
  'Preacher Curl': M(['biceps']),
  'Cable Curl': M(['biceps'], ['forearms']),
  'Concentration Curl': M(['biceps']),
  'Triceps Pushdown': M(['triceps']),
  'Skull Crusher': M(['triceps']),
  'Overhead Triceps Extension': M(['triceps']),
  'Close-Grip Bench Press': M(['triceps'], ['chest','delt_front']),
  'Bench Dip': M(['triceps'], ['chest','delt_front']),
  'Diamond Push-Up': M(['triceps'], ['chest','delt_front']),
  'Wrist Curl': M(['forearms']),
  'Reverse Curl': M(['forearms'], ['biceps']),
  'Plank': M(['abs'], ['obliques','lower_back']),
  'Crunch': M(['abs']),
  'Hanging Leg Raise': M(['abs'], ['obliques','forearms']),
  'Russian Twist': M(['obliques'], ['abs']),
  'Ab Wheel Rollout': M(['abs'], ['lats','obliques']),
  'Cable Crunch': M(['abs']),
  'Mountain Climber': M(['abs'], ['quads','delt_front']),
  'Bicycle Crunch': M(['abs','obliques']),
  'Bodyweight Squat': M(['quads'], ['glutes']),
  'Reverse Lunge': M(['quads','glutes'], ['hamstrings']),
  'Single-Leg Glute Bridge': M(['glutes'], ['hamstrings']),
  'Nordic Curl': M(['hamstrings']),
  'Inverted Row': M(['upper_back','lats'], ['biceps','delt_rear']),
  'Pike Push-Up': M(['delt_front'], ['triceps','chest']),
  'Landmine Press': M(['delt_front','chest'], ['triceps','abs']),
  'Hack Squat': M(['quads'], ['glutes']),
  // Deliberately unmapped: 'Burpee','Muscle-Up','Kettlebell Swing','Farmer Carry','Clean and Press','Power Clean','Thruster'
  // are whole-body movements; attributing them to specific muscles would be guesswork. They surface as "unmapped".
  // Name-only entries for common exercises missing from the seeded catalog.
  'Hanging Knee Raise': M(['abs'], ['obliques','forearms']),
  'Kettlebell Goblet Squat': M(['quads'], ['glutes','abs']),
};

/** Coarse single-muscle fallback for custom exercises, from the broad catalog group. */
const GROUP_FALLBACK: Record<string, MuscleId> = {
  Chest:'chest', Back:'lats', Shoulders:'delt_lateral', Traps:'traps', Biceps:'biceps', Triceps:'triceps', Forearms:'forearms',
  Core:'abs', Glutes:'glutes', Quadriceps:'quads', Hamstrings:'hamstrings', Calves:'calves',
};

const byId = new Map<string, Entry>(SEEDED_EXERCISES.flatMap(e => (CURATED[e.name] ? [[e.id, CURATED[e.name]] as [string, Entry]] : [])));
const norm = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');
// History rows can carry IDs that are absent from the catalog (imports, re-created exercises), so fall back to the exercise name.
const byName = new Map<string, Entry>(Object.entries(CURATED).map(([n, e]) => [norm(n), e]));
export const CURATED_EXERCISE_IDS: ReadonlySet<string> = new Set(byId.keys());

function build(entry: Entry, w: MappingWeights): MuscleContribution[] {
  const out: MuscleContribution[] = entry.p.map(muscle => ({ muscle, role: 'primary', weight: w.primary }));
  for (const muscle of entry.s ?? []) if (!entry.p.includes(muscle)) out.push({ muscle, role: 'secondary', weight: w.secondary });
  return out;
}

export function createMapper(weights: MappingWeights = DEFAULT_WEIGHTS): ExerciseMuscleMapper {
  return {
    version: MAPPING_VERSION,
    resolve({ id, name, muscleGroup }): MappingResult {
      const curated = byId.get(id) ?? byName.get(norm(name));
      if (curated) return { status: 'mapped', source: 'curated', version: MAPPING_VERSION, contributions: build(curated, weights) };
      const fallback = GROUP_FALLBACK[muscleGroup];
      if (fallback) return { status: 'mapped', source: 'inferred', version: MAPPING_VERSION, contributions: build({ p: [fallback] }, weights) };
      return { status: 'unmapped', version: MAPPING_VERSION };
    },
  };
}
export const defaultMapper = createMapper();
