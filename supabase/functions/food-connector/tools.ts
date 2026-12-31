// What the food connector can do, without any network or MCP code, so npm test can run it.
// Everything goes through FoodStore, which only ever holds one signed-in person's data.
import { MAX_BRAND_QUERY, MIN_BRAND_QUERY, brandedDisplayName, normalizeBrandQuery, parseBrandedSearch, toBrandedFood } from '../../../src/nutrition/brandedFoods.ts';
import type { BrandedFood } from '../../../src/nutrition/brandedFoods.ts';
import { MAX_QUANTITY, MEALS, addMacros, isDayKey, quantityToServings, scaleMacros, searchTokens, searchKey, shiftDay, totalMacros, usdaFoodId, validateCustomFood } from '../../../src/nutrition/food.ts';
import type { Confidence, Macros, Meal } from '../../../src/nutrition/food.ts';
import { MICRONUTRIENTS, MICRO_COLUMNS, microColumnValues, microsFromColumns, scaleMicros, totalMicros } from '../../../src/nutrition/micros.ts';
import type { Micros } from '../../../src/nutrition/micros.ts';
import { supplementMacros, supplementMicros, supplementsOn, toRegimenVersion } from '../../../src/regimen/regimen.ts';
import type { UserRegimenRow } from '../../../src/regimen/regimen.ts';

/** A food_log_entries row. Nutrient columns are present too; null means unknown. */
export interface EntryRow {
  id: string; food_id: string; food_name: string; serving_label: string; serving_grams: number | null; quantity: number;
  calories: number; protein_g: number; carbs_g: number; fat_g: number; meal: Meal; confidence: Confidence | null;
  logged_on: string; created_at: string; updated_at: string; deleted_at: string | null; [micro: string]: unknown;
}
/** A row of the person's own foods, saved in the app. Nutrients are for one serving. */
export interface FoodRow {
  id: string; name: string; serving_label: string; serving_grams: number | null;
  calories: number; protein_g: number; carbs_g: number; fat_g: number; [micro: string]: unknown;
}
export interface GoalRow { metric: string; target: number | null; unit: string; valid_from: string; created_at: string; id: string }

export interface FoodStore {
  entriesBetween(from: string, to: string): Promise<EntryRow[]>;
  entry(id: string): Promise<EntryRow | null>;
  /** All or nothing. */
  insertEntries(rows: EntryRow[]): Promise<void>;
  /** Null when the row changed since `expectedUpdatedAt`. */
  updateEntry(id: string, expectedUpdatedAt: string, patch: Partial<EntryRow>): Promise<EntryRow | null>;
  /** Live entries whose name contains every word, newest first. */
  entriesNamed(words: string[], limit: number): Promise<EntryRow[]>;
  myFoods(): Promise<FoodRow[]>;
  myFood(id: string): Promise<FoodRow | null>;
  goals(until: string): Promise<GoalRow[]>;
  regimen(): Promise<UserRegimenRow[]>;
}
export interface Usda {
  search(query: string, dataType: 'SR Legacy' | 'Branded'): Promise<unknown>;
  /** Null when USDA has no such food. */
  food(fdcId: number): Promise<unknown | null>;
}
export interface Context { store: FoodStore; usda: Usda; now: () => Date; newId: () => string }

/** Safe to show to the person; anything else is reported as a general failure. */
export class ToolError extends Error {}

export const MAX_DAYS = 31;
export const MAX_ITEMS = 20;

export interface LogItem {
  meal: Meal; confidence: Confidence;
  /** From search_foods, or `entry:<id>` to repeat something logged before. */
  food_ref?: string; servings?: number; grams?: number;
  /** Without food_ref: an estimate whose nutrition covers the whole amount. */
  name?: string; amount?: string; calories?: number; protein_g?: number; carbs_g?: number; fat_g?: number; nutrients?: Record<string, number>;
}
export interface EntryChange {
  id: string; name?: string; meal?: Meal; date?: string; confidence?: Confidence; servings?: number; grams?: number;
  amount?: string; calories?: number; protein_g?: number; carbs_g?: number; fat_g?: number; nutrients?: Record<string, number>;
}

const round = (value: number) => Math.round(value * 100) / 100;
const macrosOf = (row: Pick<FoodRow, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>): Macros => ({ calories: row.calories, proteinG: row.protein_g, carbsG: row.carbs_g, fatG: row.fat_g });
const macroColumns = (m: Macros) => ({ calories: m.calories, protein_g: m.proteinG, carbs_g: m.carbsG, fat_g: m.fatG });
const microColumns = (micros: Micros) => { const values = microColumnValues(micros); return Object.fromEntries(MICRO_COLUMNS.map((column, i) => [column, values[i]])); };
/** Only the nutrients that are known, so an unknown one is never read as zero. */
const knownMicros = (micros: Micros) => Object.fromEntries(MICRONUTRIENTS.flatMap(({ key, column }) => (micros[key] === undefined ? [] : [[column, micros[key]]])));

function requireDay(value: string): string {
  if (!isDayKey(value)) throw new ToolError(`"${value}" is not a date. Use YYYY-MM-DD.`);
  return value;
}

function describe(row: EntryRow, nutrients = false) {
  const micros = microsFromColumns(row);
  const servings = row.quantity === 1 ? row.serving_label : `${round(row.quantity)} x ${row.serving_label}`;
  return {
    id: row.id, date: row.logged_on, meal: row.meal, food: row.food_name, amount: servings,
    ...(row.serving_grams === null ? {} : { grams: round(row.serving_grams * row.quantity) }),
    calories: round(row.calories), protein_g: round(row.protein_g), carbs_g: round(row.carbs_g), fat_g: round(row.fat_g),
    confidence: row.confidence ?? 'not rated', ...(nutrients ? { nutrients: knownMicros(micros) } : {}),
  };
}

/** Totals follow the app's Food tab: food, plus scheduled supplements on days up to today. */
export async function getFoodLog({ store }: Context, input: { from: string; to?: string; today: string; include_nutrients?: boolean }) {
  const from = requireDay(input.from); const to = requireDay(input.to ?? input.from); const today = requireDay(input.today);
  if (to < from) throw new ToolError('The end date is before the start date.');
  if (to >= shiftDay(from, MAX_DAYS)) throw new ToolError(`Ask for at most ${MAX_DAYS} days at a time.`);
  const [entries, goalRows, regimenRows] = await Promise.all([store.entriesBetween(from, to), store.goals(to), store.regimen()]);
  const versions = regimenRows.map(toRegimenVersion);
  const goals = [...goalRows].sort((a, b) => a.valid_from.localeCompare(b.valid_from) || Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id));
  const days = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) {
    const own = entries.filter(entry => entry.logged_on === day);
    const counted = day <= today;
    const supplements = counted ? supplementsOn(versions, day) : [];
    const totals = addMacros(totalMacros(own.map(macrosOf)), counted ? supplementMacros(versions, day) : { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    const targets = new Map(goals.filter(goal => goal.valid_from <= day).map(goal => [goal.metric, goal.target]));
    days.push({
      date: day,
      meals: Object.fromEntries(MEALS.flatMap(meal => { const rows = own.filter(entry => entry.meal === meal); return rows.length ? [[meal, rows.map(row => describe(row))]] : []; })),
      totals: Object.fromEntries(Object.entries(macroColumns(totals)).map(([key, value]) => [key, round(value)])),
      ...(input.include_nutrients ? { nutrients: totalMicros(own.map(row => ({ micros: microsFromColumns(row) })), counted ? supplementMicros(versions, day) : {}).map(total => ({ nutrient: total.nutrient.column, amount: round(total.amount), foods_with_data: `${total.known} of ${total.of}` })) } : {}),
      ...(supplements.length ? { supplements_in_totals: supplements.map(item => item.name) } : {}),
      goals: Object.fromEntries([...targets].filter(([, target]) => target !== null)),
    });
  }
  return { days };
}

const describeUsda = (food: BrandedFood) => ({
  food_ref: `usda:${food.fdcId}`, food: brandedDisplayName(food), serving: food.servingLabel, serving_grams: food.servingGrams,
  calories: food.calories, protein_g: food.proteinG, carbs_g: food.carbsG, fat_g: food.fatG,
});

export async function searchFoods({ store, usda }: Context, { query: raw }: { query: string }) {
  const query = normalizeBrandQuery(raw); const words = searchTokens(raw);
  if (!query || !words.length) throw new ToolError(`Search for ${MIN_BRAND_QUERY} to ${MAX_BRAND_QUERY} characters.`);
  const matches = (name: string) => { const key = searchKey(name); return words.every(word => key.includes(word)); };
  const [mine, before, generic, brands] = await Promise.all([
    store.myFoods(), store.entriesNamed(words, 40),
    ...(['SR Legacy', 'Branded'] as const).map(type => usda.search(query, type).then(result => parseBrandedSearch(result, query).slice(0, 8).map(describeUsda), () => null)),
  ]);
  const previous = new Map<string, EntryRow>();
  for (const row of before) { const key = `${searchKey(row.food_name)}|${row.serving_label}`; if (!previous.has(key)) previous.set(key, row); }
  return {
    my_foods: mine.filter(food => matches(food.name)).slice(0, 8).map(food => ({ food_ref: `mine:${food.id}`, food: food.name, serving: food.serving_label, serving_grams: food.serving_grams, ...macroColumns(macrosOf(food)) })),
    logged_before: [...previous.values()].slice(0, 8).map(row => { const { id, ...rest } = describe(row); return { food_ref: `entry:${id}`, ...rest }; }),
    usda_foods: generic ?? [], us_brands: brands ?? [],
    ...(generic && brands ? {} : { note: 'USDA search did not fully answer, so some results may be missing. You can still log an estimate.' }),
  };
}

/** GET /food/{id} names some fields differently from search; toBrandedFood reads the search shape. */
export function fromUsdaDetail(raw: unknown): BrandedFood | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, any>;
  return toBrandedFood({
    ...item,
    foodCategory: typeof item.foodCategory === 'string' ? item.foodCategory : item.brandedFoodCategory ?? item.foodCategory?.description,
    foodNutrients: (Array.isArray(item.foodNutrients) ? item.foodNutrients : []).map((n: any) => ({ nutrientId: n?.nutrientId ?? n?.nutrient?.id, value: n?.value ?? n?.amount })),
  });
}

interface Source { foodId: string; name: string; servingLabel: string; servingGrams: number | null; macros: Macros; micros: Micros; /** Servings when the person gives no amount. */ usual: number }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolve({ store, usda }: Context, ref: string): Promise<Source> {
  const [kind, id = ''] = ref.split(':');
  const missing = () => new ToolError(`No food matches "${ref}". Search again, or log an estimate.`);
  if (kind === 'usda' && /^\d{1,12}$/.test(id)) {
    let raw: unknown;
    try { raw = await usda.food(Number(id)); } catch { throw new ToolError('USDA food data is unavailable right now. Nothing was logged. Try again later, or log an estimate.'); }
    const food = fromUsdaDetail(raw);
    if (!food) throw missing();
    return { foodId: usdaFoodId(food.fdcId), name: brandedDisplayName(food), servingLabel: food.servingLabel, servingGrams: food.servingGrams, macros: food, micros: food.micros, usual: 1 };
  }
  if (kind === 'mine' && UUID.test(id)) {
    const food = await store.myFood(id); if (!food) throw missing();
    return { foodId: food.id, name: food.name, servingLabel: food.serving_label, servingGrams: food.serving_grams, macros: macrosOf(food), micros: microsFromColumns(food), usual: 1 };
  }
  if (kind === 'entry' && UUID.test(id)) {
    const row = await store.entry(id); if (!row) throw missing();
    const one = 1 / row.quantity;
    const { calories, proteinG, carbsG, fatG } = macrosOf(row);
    return { foodId: row.food_id, name: row.food_name, servingLabel: row.serving_label, servingGrams: row.serving_grams, macros: { calories: calories * one, proteinG: proteinG * one, carbsG: carbsG * one, fatG: fatG * one }, micros: microsFromColumns(row), usual: row.quantity };
  }
  throw missing();
}

function servingsFrom(input: { servings?: number; grams?: number }, servingGrams: number | null, usual: number): number {
  if (input.servings !== undefined && input.grams !== undefined) throw new ToolError('Give servings or grams, not both.');
  if (input.grams !== undefined && !servingGrams) throw new ToolError('This food has no known weight, so give servings instead of grams.');
  const quantity = input.grams !== undefined ? quantityToServings(input.grams, 'grams', servingGrams) : quantityToServings(input.servings ?? usual, 'servings', servingGrams);
  if (quantity === null || quantity <= 0) throw new ToolError(`The amount must be more than 0 and at most ${MAX_QUANTITY} servings.`);
  return quantity;
}

function microsFromInput(nutrients: Record<string, number> | undefined): Micros {
  const unknown = Object.keys(nutrients ?? {}).filter(column => !MICRO_COLUMNS.includes(column));
  if (unknown.length) throw new ToolError(`Unknown nutrients: ${unknown.join(', ')}.`);
  return Object.fromEntries(MICRONUTRIENTS.flatMap(({ key, column }) => (nutrients?.[column] === undefined ? [] : [[key, nutrients[column]]])));
}

/** The same limits the app applies to a food typed in by hand. */
function checked(name: string, servingLabel: string, servingGrams: number | null, macros: Macros, micros: Micros) {
  const result = validateCustomFood({ name, servingLabel, servingGrams, ...macros, micros });
  if (!result.ok) throw new ToolError(result.errors.join(' '));
  return result.value;
}

export async function logFoods(context: Context, { date, items }: { date: string; items: LogItem[] }) {
  requireDay(date);
  if (!items.length || items.length > MAX_ITEMS) throw new ToolError(`Log between 1 and ${MAX_ITEMS} foods at a time.`);
  const at = context.now().getTime();
  // Each row gets its own millisecond, so the app lists them in the order given.
  const rows = await Promise.all(items.map(async (item, index): Promise<EntryRow> => {
    const time = new Date(at + index).toISOString();
    const common = { id: context.newId(), meal: item.meal, confidence: item.confidence, logged_on: date, created_at: time, updated_at: time, deleted_at: null };
    if (item.food_ref) {
      if ([item.calories, item.protein_g, item.carbs_g, item.fat_g, item.nutrients, item.amount].some(value => value !== undefined)) throw new ToolError('With food_ref, give only servings or grams. Its nutrition is looked up.');
      const food = await resolve(context, item.food_ref);
      const quantity = servingsFrom(item, food.servingGrams, food.usual);
      const micros = item.food_ref.startsWith('entry:') ? scaleMicros(food.micros, quantity / food.usual) : scaleMicros(food.micros, quantity);
      return { ...common, food_id: food.foodId, food_name: food.name, serving_label: food.servingLabel, serving_grams: food.servingGrams, quantity, ...macroColumns(scaleMacros(food.macros, quantity)), ...microColumns(micros) };
    }
    if (item.servings !== undefined || item.grams !== undefined) throw new ToolError('Without food_ref, describe the amount in words, such as "2 rotis", and give the nutrition for all of it.');
    const { calories, protein_g, carbs_g, fat_g } = item;
    if (!item.name || !item.amount || calories === undefined || protein_g === undefined || carbs_g === undefined || fat_g === undefined) throw new ToolError('Without food_ref, each food needs a name, an amount, calories, protein_g, carbs_g and fat_g.');
    const food = checked(item.name, item.amount, null, { calories, proteinG: protein_g, carbsG: carbs_g, fatG: fat_g }, microsFromInput(item.nutrients));
    return { ...common, food_id: context.newId(), food_name: food.name, serving_label: food.servingLabel, serving_grams: null, quantity: 1, ...macroColumns(food), ...microColumns(food.micros) };
  }));
  await context.store.insertEntries(rows);
  return { logged: rows.map(row => describe(row)), day_totals: (await getFoodLog(context, { from: date, today: date })).days[0].totals };
}

/** The server keeps the newest copy of an entry, so every change must be later than the one it replaces. */
async function change({ store, now }: Context, id: string, build: (row: EntryRow, at: string) => Partial<EntryRow>): Promise<EntryRow> {
  const row = UUID.test(id) ? await store.entry(id) : null;
  if (!row) throw new ToolError('That entry is not in your food log.');
  const at = new Date(Math.max(now().getTime(), Date.parse(row.updated_at) + 1)).toISOString();
  const saved = await store.updateEntry(id, row.updated_at, { ...build(row, at), updated_at: at });
  if (!saved) throw new ToolError('That entry was just changed somewhere else. Read the log again before changing it.');
  return saved;
}

export async function updateEntry(context: Context, input: EntryChange) {
  const saved = await change(context, input.id, row => {
    if (row.deleted_at) throw new ToolError('That entry was deleted. Restore it before changing it.');
    const resize = input.servings !== undefined || input.grams !== undefined;
    const quantity = resize ? servingsFrom(input, row.serving_grams, row.quantity) : row.quantity;
    const factor = quantity / row.quantity;
    const scaled = resize ? scaleMacros(macrosOf(row), factor) : macrosOf(row);
    // Corrected numbers are for the whole amount, after any resize.
    const macros: Macros = { calories: input.calories ?? scaled.calories, proteinG: input.protein_g ?? scaled.proteinG, carbsG: input.carbs_g ?? scaled.carbsG, fatG: input.fat_g ?? scaled.fatG };
    const given = microsFromInput(input.nutrients);
    const micros = { ...(resize ? scaleMicros(microsFromColumns(row), factor) : microsFromColumns(row)), ...given };
    if (input.amount !== undefined && (resize || quantity !== 1 || row.serving_grams !== null)) throw new ToolError('This entry is measured in servings, so change servings or grams instead of amount.');
    // Limits apply to what was typed; a large but valid older entry must stay editable.
    const typed = [input.calories, input.protein_g, input.carbs_g, input.fat_g].some(value => value !== undefined);
    const text = checked(input.name ?? row.food_name.slice(0, 120), input.amount ?? row.serving_label.slice(0, 80), null, typed ? macros : { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }, given);
    return {
      ...(input.name === undefined ? {} : { food_name: text.name }), ...(input.amount === undefined ? {} : { serving_label: text.servingLabel }),
      ...(input.meal === undefined ? {} : { meal: input.meal }), ...(input.date === undefined ? {} : { logged_on: requireDay(input.date) }), ...(input.confidence === undefined ? {} : { confidence: input.confidence }),
      ...(resize ? { quantity } : {}), ...(resize || typed ? macroColumns(macros) : {}), ...(resize || input.nutrients ? microColumns(micros) : {}),
    };
  });
  return { updated: describe(saved, input.nutrients !== undefined) };
}

export async function deleteEntry(context: Context, { id }: { id: string }) {
  const saved = await change(context, id, (row, at) => {
    if (row.deleted_at) throw new ToolError('That entry is already deleted.');
    return { deleted_at: at };
  });
  return { deleted: describe(saved), undo: 'restore_food_entry with the same id brings it back.' };
}

export async function restoreEntry(context: Context, { id }: { id: string }) {
  const saved = await change(context, id, row => {
    if (!row.deleted_at) throw new ToolError('That entry is not deleted.');
    return { deleted_at: null };
  });
  return { restored: describe(saved) };
}
