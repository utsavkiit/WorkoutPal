// Daily nutrition goals: what the totals on the Food tab are measured against. Pure, so it can be unit tested directly.
import { Macros } from './food.ts';
import { MICRONUTRIENTS, MicroNutrient, Micros, cleanMicros, microErrors, microsFromColumns } from './micros.ts';

/** The goals in force on one day. Each applies daily until a newer goal supersedes it, so past days keep theirs. */
export interface NutritionGoals {
  /** Null means no goal. */
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  /** A missing nutrient has no personal goal, so the FDA Daily Value is used. */
  micros: Micros;
}
export type NutritionGoalsInput = NutritionGoals;

export const MAX_CALORIE_GOAL = 20000;
export const MAX_MACRO_GOAL_G = 2000;

const MACRO_LIMITS: readonly [keyof Macros, string, number, string][] = [
  ['calories', 'Calories', MAX_CALORIE_GOAL, 'kcal'], ['proteinG', 'Protein', MAX_MACRO_GOAL_G, 'g'], ['carbsG', 'Carbs', MAX_MACRO_GOAL_G, 'g'], ['fatG', 'Fat', MAX_MACRO_GOAL_G, 'g'],
];

export function goalErrors(input: NutritionGoalsInput): string[] {
  const errors = MACRO_LIMITS.flatMap(([key, label, max, unit]) => {
    const value = input[key];
    return value === null || (Number.isFinite(value) && value > 0 && value <= max) ? [] : [`${label} must be more than 0 and at most ${max} ${unit}. Leave it empty for no goal.`];
  });
  const zero = MICRONUTRIENTS.filter(({ key }) => input.micros[key] === 0).map(({ label }) => `${label} must be more than 0. Leave it empty to use the FDA Daily Value.`);
  return [...errors, ...zero, ...microErrors(input.micros)];
}

export const cleanGoals = (input: NutritionGoalsInput): NutritionGoalsInput => {
  const round = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);
  return { calories: round(input.calories), proteinG: round(input.proteinG), carbsG: round(input.carbsG), fatG: round(input.fatG), micros: cleanMicros(input.micros) };
};

/** What a stored nutrition goal can measure, with its unit. Names match the food log columns, so the two can be compared. */
export const GOAL_METRICS: readonly { metric: string; unit: string }[] = [
  { metric: 'calories', unit: 'kcal' }, { metric: 'protein_g', unit: 'g' }, { metric: 'carbs_g', unit: 'g' }, { metric: 'fat_g', unit: 'g' },
  ...MICRONUTRIENTS.map(({ column, unit }) => ({ metric: column, unit })),
];

export const targetsFromGoals = (goals: NutritionGoalsInput): Map<string, number | null> => new Map([
  ['calories', goals.calories], ['protein_g', goals.proteinG], ['carbs_g', goals.carbsG], ['fat_g', goals.fatG],
  ...MICRONUTRIENTS.map(({ key, column }): [string, number | null] => [column, goals.micros[key] ?? null]),
]);

/** Null when no goal is set. Metrics this version does not know are ignored. */
export function goalsFromTargets(targets: ReadonlyMap<string, number | null>): NutritionGoals | null {
  const get = (metric: string) => targets.get(metric) ?? null;
  const goals = { calories: get('calories'), proteinG: get('protein_g'), carbsG: get('carbs_g'), fatG: get('fat_g'), micros: microsFromColumns(Object.fromEntries(targets)) };
  return hasGoals(goals) ? goals : null;
}

export const hasGoals = (goals: NutritionGoalsInput | null): goals is NutritionGoalsInput =>
  goals !== null && (MACRO_LIMITS.some(([key]) => goals[key] !== null) || Object.keys(goals.micros).length > 0);

/** Calories the macro goals add up to (4/4/9 kcal per gram), or null until all three are set. */
export const macroCalories = ({ proteinG, carbsG, fatG }: Pick<NutritionGoalsInput, 'proteinG' | 'carbsG' | 'fatG'>): number | null =>
  proteinG === null || carbsG === null || fatG === null ? null : Math.round(proteinG * 4 + carbsG * 4 + fatG * 9);

/** The amount a nutrient is measured against: the user's goal, otherwise the FDA Daily Value, otherwise nothing. */
export const microTarget = (nutrient: MicroNutrient, goals?: Micros): number | null => goals?.[nutrient.key] ?? nutrient.dailyValue;

export interface GoalProgress { /** Filled part of the bar, 0 to 1. */ fill: number; percent: number; over: boolean }
export const goalProgress = (amount: number, goal: number): GoalProgress => ({ fill: Math.min(1, Math.max(0, amount / goal)), percent: Math.round((amount / goal) * 100), over: amount > goal });
