// Pure food-logging domain rules. No I/O so they can be unit tested directly.
import { Micros, cleanMicros, microErrors } from './micros';

export type FoodSource = 'usda' | 'custom' | 'branded';
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEALS: readonly Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABELS: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };

/** How far the logged calories can be trusted: weighed or labelled food is high, a restaurant is medium, a friend's home is low. */
export type Confidence = 'high' | 'medium' | 'low';
export const CONFIDENCES: readonly Confidence[] = ['high', 'medium', 'low'];
export const CONFIDENCE_LABELS: Record<Confidence, string> = { high: 'High', medium: 'Medium', low: 'Low' };
export const CONFIDENCE_HINTS: Record<Confidence, string> = {
  high: 'You know the calories, like a labelled or weighed food.',
  medium: 'A fair estimate, like a restaurant meal.',
  low: 'A rough guess, like a meal at a friend’s place.',
};

/** Nutrients for exactly one serving of the food. */
export interface Macros { calories: number; proteinG: number; carbsG: number; fatG: number }

export interface Food extends Macros {
  id: string;
  ownerId: string | null;
  name: string;
  source: FoodSource;
  fdcId: number | null;
  category: string | null;
  /** Brand name for packaged foods from USDA's Branded data. */
  brand: string | null;
  servingLabel: string;
  /** Weight of one serving. Null for custom foods entered without a weight. */
  servingGrams: number | null;
  /** Vitamins, minerals and more for one serving; only the ones that are known. */
  micros: Micros;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FoodLogEntry extends Macros {
  id: string;
  ownerId: string | null;
  foodId: string;
  foodName: string;
  servingLabel: string;
  servingGrams: number | null;
  /** Number of servings. Gram entries are converted to servings at log time. */
  quantity: number;
  /** Snapshot for the whole amount logged, like the macros. */
  micros: Micros;
  meal: Meal;
  /** Null for entries logged before confidence existed. */
  confidence: Confidence | null;
  /** Local calendar day, YYYY-MM-DD. */
  loggedOn: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** The friend who logged this, or null when the owner did. */
  addedBy: string | null;
  addedByName: string | null;
}

/** Column order of the tuples in src/data/usdaFoods.json (see scripts/build-usda-foods.mjs). */
export type UsdaFoodRow = [fdcId: number, name: string, category: string, servingLabel: string, servingGrams: number, calories: number, proteinG: number, carbsG: number, fatG: number, micros?: (number | null)[]];

export const MAX_QUANTITY = 1000;
export const MAX_CALORIES_PER_SERVING = 5000;
export const MAX_GRAMS_PER_SERVING_NUTRIENT = 1000;

/** Stable UUID for a USDA food so the same food always has the same identity. */
export const usdaFoodId = (fdcId: number) => `f00d0000-0000-4000-8000-${String(fdcId).padStart(12, '0')}`;

const round1 = (value: number) => Math.round(value * 10) / 10;
export const roundMacros = (m: Macros): Macros => ({ calories: round1(m.calories), proteinG: round1(m.proteinG), carbsG: round1(m.carbsG), fatG: round1(m.fatG) });
export const addMacros = (a: Macros, b: Macros): Macros => ({ calories: a.calories + b.calories, proteinG: a.proteinG + b.proteinG, carbsG: a.carbsG + b.carbsG, fatG: a.fatG + b.fatG });
export const ZERO_MACROS: Macros = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };

/** Nutrients for `quantity` servings, rounded to one decimal. */
export function scaleMacros(food: Macros, quantity: number): Macros {
  return roundMacros({ calories: food.calories * quantity, proteinG: food.proteinG * quantity, carbsG: food.carbsG * quantity, fatG: food.fatG * quantity });
}

/** Sum of the macros of live (not deleted) entries. */
export function totalMacros(entries: readonly (Macros & { deletedAt?: string | null })[]): Macros {
  return roundMacros(entries.filter(e => !e.deletedAt).reduce(addMacros, ZERO_MACROS));
}

export type QuantityUnit = 'servings' | 'grams';

/** Converts what the user typed into a number of servings, or null when it is not a valid amount. */
export function quantityToServings(raw: string | number, unit: QuantityUnit, servingGrams: number | null): number | null {
  const value = typeof raw === 'number' ? raw : Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  const servings = unit === 'grams' ? (servingGrams && servingGrams > 0 ? value / servingGrams : NaN) : value;
  if (!Number.isFinite(servings) || servings > MAX_QUANTITY) return null;
  return Math.round(servings * 10000) / 10000;
}

export const formatQuantity = (quantity: number) => String(Math.round(quantity * 100) / 100);
/** Calories are shown as whole numbers; macros keep one decimal. */
export const formatKcal = (value: number) => String(Math.round(value));
export const formatMacro = (value: number) => (Math.abs(value - Math.round(value)) < 0.05 ? String(Math.round(value)) : value.toFixed(1));

export interface CustomFoodInput { name: string; servingLabel: string; servingGrams?: number | null; calories: number; proteinG: number; carbsG: number; fatG: number; micros?: Micros }
export type CustomFoodValidation = { ok: true; value: Required<CustomFoodInput> } | { ok: false; errors: string[] };

export function validateCustomFood(input: CustomFoodInput): CustomFoodValidation {
  const errors: string[] = [];
  const name = input.name.trim().replace(/\s+/g, ' ');
  const servingLabel = input.servingLabel.trim().replace(/\s+/g, ' ');
  if (!name) errors.push('Enter a food name.'); else if (name.length > 120) errors.push('Food name must be 120 characters or fewer.');
  if (!servingLabel) errors.push('Describe one serving, for example "1 cup" or "100 g".'); else if (servingLabel.length > 80) errors.push('Serving description must be 80 characters or fewer.');
  const servingGrams = input.servingGrams ?? null;
  if (servingGrams !== null && !(Number.isFinite(servingGrams) && servingGrams > 0 && servingGrams <= 5000)) errors.push('Serving weight must be between 0 and 5000 g.');
  if (!(Number.isFinite(input.calories) && input.calories >= 0 && input.calories <= MAX_CALORIES_PER_SERVING)) errors.push(`Calories must be between 0 and ${MAX_CALORIES_PER_SERVING}.`);
  for (const [label, value] of [['Protein', input.proteinG], ['Carbs', input.carbsG], ['Fat', input.fatG]] as const) {
    if (!(Number.isFinite(value) && value >= 0 && value <= MAX_GRAMS_PER_SERVING_NUTRIENT)) errors.push(`${label} must be between 0 and ${MAX_GRAMS_PER_SERVING_NUTRIENT} g.`);
  }
  errors.push(...microErrors(input.micros ?? {}));
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { name, servingLabel, servingGrams, ...roundMacros({ calories: input.calories, proteinG: input.proteinG, carbsG: input.carbsG, fatG: input.fatG }), micros: cleanMicros(input.micros) } };
}

/** Parses an optional nutrient field. Empty means unknown, so it is left out rather than saved as zero. */
export const parseOptionalField = (raw: string): number | undefined => (raw.trim() === '' ? undefined : parseNumberField(raw));

/** Parses an optional numeric form field. Empty is 0 for nutrients, null for optional weight. */
export function parseNumberField(raw: string): number {
  const text = raw.trim().replace(',', '.');
  return text === '' ? 0 : Number(text);
}

/** Local calendar day as YYYY-MM-DD. Uses the device's timezone, not UTC. */
export function localDayKey(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0'); const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
export const isDayKey = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && localDayKey(parseDayKey(value)) === value;
export function parseDayKey(key: string): Date { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); }
export function shiftDay(key: string, days: number): string { const date = parseDayKey(key); date.setDate(date.getDate() + days); return localDayKey(date); }

export function dayLabel(key: string, today: string = localDayKey()): string {
  if (key === today) return 'Today';
  if (key === shiftDay(today, -1)) return 'Yesterday';
  if (key === shiftDay(today, 1)) return 'Tomorrow';
  return parseDayKey(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/** Lower-cased search key; accents and punctuation are folded so "jalapeño" matches "jalapeno". */
export const searchKey = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9% ]+/g, ' ').replace(/\s+/g, ' ').trim();
export const searchTokens = (query: string) => searchKey(query).split(' ').filter(Boolean).slice(0, 6);

/** Escapes LIKE wildcards; pair with `ESCAPE '\\'`. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, ch => `\\${ch}`);

/** The meal that fits the time of day, so logging starts in the right place. */
export const defaultMeal = (hour = new Date().getHours()): Meal => (hour < 11 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 21 ? 'dinner' : 'snack');
