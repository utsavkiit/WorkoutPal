// Turns USDA FoodData Central "Branded" search results into foods the app can log.
// Shared by the food-brands Edge Function (Deno) and the app, so import only files that are
// themselves free of dependencies, with the .ts extension Deno needs.
import { Micros, cleanMicros, microsFromFdc, scaleMicros } from './micros.ts';

export interface BrandedFood {
  fdcId: number;
  name: string;
  brand: string | null;
  category: string | null;
  servingLabel: string;
  /** Null when the label is by volume, because its weight is unknown. */
  servingGrams: number | null;
  /** Nutrients for one serving. */
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Label nutrients beyond the macros; brands usually report only some. */
  micros: Micros;
}

export const MIN_BRAND_QUERY = 3;
export const MAX_BRAND_QUERY = 100;
export const BRAND_PAGE_SIZE = 50;

/** Collapses whitespace; null when the text is too short or too long to be worth a lookup. */
export function normalizeBrandQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const query = raw.trim().replace(/\s+/g, ' ');
  return query.length >= MIN_BRAND_QUERY && query.length <= MAX_BRAND_QUERY ? query : null;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max).trim() : '');
const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Labels are often ALL CAPS; mixed-case names are left as the brand wrote them. */
const titleCase = (value: string) => (/[a-z]/.test(value) ? value : value.toLowerCase().replace(/(^|[\s(/&-])([a-z])/g, (_, lead: string, ch: string) => lead + ch.toUpperCase()));

const GRAMS = new Set(['g', 'grm', 'gm']);
const MILLILITRES = new Set(['ml', 'mlt']);

/** Branded nutrients are per 100 g (or 100 ml); returns null when a record is too incomplete to log honestly. */
export function toBrandedFood(raw: unknown): (BrandedFood & { gtin: string; published: string }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const fdcId = Number(item.fdcId);
  const description = titleCase(text(item.description, 160));
  if (!Number.isInteger(fdcId) || fdcId <= 0 || !description) return null;

  const per100 = new Map<number, number>();
  for (const entry of Array.isArray(item.foodNutrients) ? item.foodNutrients : []) {
    const id = Number(entry?.nutrientId); const value = Number(entry?.value);
    if (entry?.value != null && Number.isFinite(value) && value >= 0 && !per100.has(id)) per100.set(id, value);
  }
  const calories = per100.get(1008) ?? per100.get(2047) ?? per100.get(2048);
  if (calories === undefined || calories > 910) return null;
  const [protein, fat, carbs] = [1003, 1004, 1005].map(id => per100.get(id));
  // Some records drop a macro that is zero. Accept that only when the others explain the calories.
  if (protein === undefined || fat === undefined || carbs === undefined) {
    const explained = 4 * (protein ?? 0) + 9 * (fat ?? 0) + 4 * (carbs ?? 0);
    if (calories - explained > Math.max(10, calories * 0.2)) return null;
  }

  const unit = text(item.servingSizeUnit, 10).toLowerCase(); const size = Number(item.servingSize);
  const byVolume = MILLILITRES.has(unit);
  // "3/4 cup with 1/2 cup skim milk" weighs the milk too, which would inflate the cereal: use 100 g instead.
  const label = text(item.householdServingFullText, 80).toLowerCase();
  const usable = !/\bwith\b/.test(label) && (GRAMS.has(unit) || byVolume) && Number.isFinite(size) && size > 0 && size <= 2000;
  const amount = usable ? round1(size) : 100;
  const measure = `${amount} ${byVolume ? 'ml' : 'g'}`;
  const household = usable ? text(label.replace(/\(\s*[\d.]+\s*(g|grm|ml|mlt)\s*\)/g, ' '), 50) : '';
  const factor = amount / 100;

  const brand = titleCase((text(item.brandName, 60) || text(item.brandOwner, 60)).replace(/-\d{8,}$/, '')) || null;
  return {
    fdcId,
    name: description,
    brand,
    category: text(item.foodCategory, 80) || null,
    servingLabel: household && fold(household) !== fold(measure) ? `${household} (${measure})` : measure,
    servingGrams: byVolume ? null : amount,
    calories: round1(calories * factor), proteinG: round1((protein ?? 0) * factor), carbsG: round1((carbs ?? 0) * factor), fatG: round1((fat ?? 0) * factor),
    micros: scaleMicros(microsFromFdc(per100), factor),
    gtin: text(item.gtinUpc, 20).replace(/^0+/, ''),
    published: text(item.publishedDate, 20),
  };
}

/** Parses a FoodData Central search response: drops unusable records and older copies of the same product. */
export function parseBrandedSearch(response: unknown, query: string): BrandedFood[] {
  const items = (response as { foods?: unknown } | null)?.foods;
  if (!Array.isArray(items)) throw new Error('Unexpected FoodData Central response.');
  const products = new Map<string, NonNullable<ReturnType<typeof toBrandedFood>>>();
  for (const item of items) {
    const food = toBrandedFood(item); if (!food) continue;
    const key = food.gtin || String(food.fdcId);
    const existing = products.get(key);
    // Setting an existing key keeps its place, so relevance order survives.
    if (!existing || food.published > existing.published) products.set(key, food);
  }
  // USDA also matches ingredient lists; products whose brand or name matches come first.
  const words = fold(query).split(' ').filter(Boolean);
  const named = (food: BrandedFood) => { const label = fold(`${food.brand ?? ''} ${food.name}`); return words.every(word => label.includes(word)); };
  // The same product is often listed under several barcodes; one identical row is enough.
  const distinct = new Map([...products.values()].reverse().map(food => [[fold(food.brand ?? ''), fold(food.name), food.servingLabel, food.calories].join('|'), food] as const));
  const foods = [...distinct.values()].reverse().map(({ gtin: _gtin, published: _published, ...food }) => food as BrandedFood);
  return [...foods.filter(named), ...foods.filter(food => !named(food))];
}

/** What a log entry is called: the brand is added unless the product name already says it. */
export function brandedDisplayName(food: { name: string; brand: string | null }): string {
  return food.brand && !fold(food.name).includes(fold(food.brand)) ? `${food.brand} ${food.name}` : food.name;
}

const isAmount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
/** Checks what the Edge Function returned before anything reaches the screen or SQLite. */
export function validateBrandedFoods(data: unknown): BrandedFood[] {
  const foods = (data as { foods?: unknown } | null)?.foods;
  if (!Array.isArray(foods)) throw new Error('Unexpected brand search response.');
  return foods.filter((food): food is BrandedFood => !!food && Number.isInteger(food.fdcId) && food.fdcId > 0
    && typeof food.name === 'string' && !!food.name && typeof food.servingLabel === 'string' && !!food.servingLabel
    && (food.brand === null || typeof food.brand === 'string') && (food.category === null || typeof food.category === 'string')
    && (food.servingGrams === null || (isAmount(food.servingGrams) && food.servingGrams > 0))
    && [food.calories, food.proteinG, food.carbsG, food.fatG].every(isAmount))
    // An older Edge Function sends no micros; the food is still loggable.
    .map(food => ({ ...food, micros: cleanMicros(food.micros) }));
}
