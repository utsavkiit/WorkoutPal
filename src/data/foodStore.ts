import type { SQLiteDatabase } from 'expo-sqlite';
import { BrandedFood, brandedDisplayName } from '../nutrition/brandedFoods';
import { MICRO_COLUMNS, microColumnValues, microsFromColumns, microsFromTuple, scaleMicros } from '../nutrition/micros';
import { CONFIDENCES, Confidence, Food, FoodLogEntry, FoodSource, Macros, Meal, MEALS, UsdaFoodRow, CustomFoodInput, escapeLike, scaleMacros, searchKey, searchTokens, usdaFoodId, validateCustomFood, isDayKey } from '../nutrition/food';

type DB = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

const microDdl = MICRO_COLUMNS.map(column => `${column} REAL`).join(', ');
const microNames = MICRO_COLUMNS.join(',');
const microMarks = MICRO_COLUMNS.map(() => '?').join(',');
const microUpdates = MICRO_COLUMNS.map(column => `${column}=excluded.${column}`).join(',');

/** All tables are additive (IF NOT EXISTS) so existing installs upgrade in place. */
export const foodSchema = `
CREATE TABLE IF NOT EXISTS foods (
  id TEXT PRIMARY KEY, owner_id TEXT, name TEXT NOT NULL, search_name TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('usda','custom','branded')), fdc_id INTEGER, category TEXT, brand TEXT,
  serving_label TEXT NOT NULL, serving_grams REAL,
  calories REAL NOT NULL, protein_g REAL NOT NULL, carbs_g REAL NOT NULL, fat_g REAL NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  ${microDdl}
);
CREATE INDEX IF NOT EXISTS foods_search ON foods(search_name);
CREATE INDEX IF NOT EXISTS foods_source ON foods(source, archived);
CREATE TABLE IF NOT EXISTS food_log_entries (
  id TEXT PRIMARY KEY, owner_id TEXT, food_id TEXT NOT NULL, food_name TEXT NOT NULL,
  serving_label TEXT NOT NULL, serving_grams REAL, quantity REAL NOT NULL CHECK (quantity > 0),
  calories REAL NOT NULL, protein_g REAL NOT NULL, carbs_g REAL NOT NULL, fat_g REAL NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('breakfast','lunch','dinner','snack')), logged_on TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  confidence TEXT CHECK (confidence IN ('high','medium','low')),
  added_by TEXT, added_by_name TEXT,
  ${microDdl}
);
CREATE INDEX IF NOT EXISTS food_log_day ON food_log_entries(logged_on, created_at);
CREATE INDEX IF NOT EXISTS food_log_food ON food_log_entries(food_id, created_at);
CREATE TABLE IF NOT EXISTS food_catalog_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

/** Adds columns that CREATE TABLE IF NOT EXISTS cannot add to an existing install. Safe to run on every launch. */
export async function upgradeFoodSchema(db: DB): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(food_log_entries)');
  if (!columns.some(column => column.name === 'confidence')) await db.runAsync("ALTER TABLE food_log_entries ADD COLUMN confidence TEXT CHECK (confidence IN ('high','medium','low'))");
  for (const column of ['added_by', 'added_by_name']) if (!columns.some(existing => existing.name === column)) await db.runAsync(`ALTER TABLE food_log_entries ADD COLUMN ${column} TEXT`);
  for (const table of ['foods', 'food_log_entries']) {
    const existing = new Set((await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map(column => column.name));
    for (const column of MICRO_COLUMNS) if (!existing.has(column)) await db.runAsync(`ALTER TABLE ${table} ADD COLUMN ${column} REAL`);
  }
}

/** Bump when the bundled rows change, so existing installs refresh theirs. */
export const USDA_CATALOG_VERSION = 'sr-legacy-2018-04-micros';
const SEED_CHUNK = 60;
const SEED_EPOCH = '2018-04-01T00:00:00.000Z';

type FoodRow = { id: string; owner_id: string | null; name: string; source: FoodSource; fdc_id: number | null; category: string | null; brand: string | null; serving_label: string; serving_grams: number | null; calories: number; protein_g: number; carbs_g: number; fat_g: number; archived: number; created_at: string; updated_at: string };
export type EntryRow = { id: string; owner_id: string | null; food_id: string; food_name: string; serving_label: string; serving_grams: number | null; quantity: number; calories: number; protein_g: number; carbs_g: number; fat_g: number; meal: Meal; confidence: Confidence | null; logged_on: string; created_at: string; updated_at: string; deleted_at: string | null; added_by?: string | null; added_by_name?: string | null };

const toFood = (r: FoodRow): Food => ({ id: r.id, ownerId: r.owner_id, name: r.name, source: r.source, fdcId: r.fdc_id, category: r.category, brand: r.brand, servingLabel: r.serving_label, servingGrams: r.serving_grams, calories: r.calories, proteinG: r.protein_g, carbsG: r.carbs_g, fatG: r.fat_g, micros: microsFromColumns(r), archived: !!r.archived, createdAt: r.created_at, updatedAt: r.updated_at });
export const toEntry = (r: EntryRow): FoodLogEntry => ({ id: r.id, ownerId: r.owner_id, foodId: r.food_id, foodName: r.food_name, servingLabel: r.serving_label, servingGrams: r.serving_grams, quantity: r.quantity, calories: r.calories, proteinG: r.protein_g, carbsG: r.carbs_g, fatG: r.fat_g, micros: microsFromColumns(r), meal: r.meal, confidence: r.confidence, loggedOn: r.logged_on, createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, addedBy: r.added_by ?? null, addedByName: r.added_by_name ?? null });

/**
 * Inserts the bundled USDA catalog once per catalog version. Re-running with the
 * same version is a no-op; a newer version refreshes USDA rows only and never
 * touches custom foods. Call inside a transaction.
 */
export async function seedUsdaFoods(db: DB, rows: readonly UsdaFoodRow[], version = USDA_CATALOG_VERSION): Promise<boolean> {
  const state = await db.getFirstAsync<{ value: string }>('SELECT value FROM food_catalog_state WHERE key=?', 'usda_version');
  if (state?.value === version) return false;
  for (let start = 0; start < rows.length; start += SEED_CHUNK) {
    const chunk = rows.slice(start, start + SEED_CHUNK);
    const params: (string | number | null)[] = [];
    for (const [fdcId, name, category, servingLabel, servingGrams, calories, proteinG, carbsG, fatG, micros] of chunk) {
      params.push(usdaFoodId(fdcId), name, searchKey(name), fdcId, category, servingLabel, servingGrams, calories, proteinG, carbsG, fatG, SEED_EPOCH, SEED_EPOCH, ...microColumnValues(microsFromTuple(micros ?? [])));
    }
    await db.runAsync(
      `INSERT INTO foods (id,name,search_name,source,fdc_id,category,serving_label,serving_grams,calories,protein_g,carbs_g,fat_g,archived,created_at,updated_at,${microNames}) VALUES ${chunk.map(() => `(?,?,?,'usda',?,?,?,?,?,?,?,?,0,?,?,${microMarks})`).join(',')}
       ON CONFLICT(id) DO UPDATE SET name=excluded.name,search_name=excluded.search_name,category=excluded.category,serving_label=excluded.serving_label,serving_grams=excluded.serving_grams,calories=excluded.calories,protein_g=excluded.protein_g,carbs_g=excluded.carbs_g,fat_g=excluded.fat_g,${microUpdates} WHERE foods.source='usda'`,
      ...params,
    );
  }
  await db.runAsync('INSERT INTO food_catalog_state (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'usda_version', version);
  return true;
}

export interface FoodSearchOptions { query: string; scope?: 'all' | 'branded' | 'custom'; limit?: number }

/** Ranks the user's own and previously picked branded foods first, then prefix matches, then word-start matches, then shorter names. */
export async function searchFoods(db: DB, { query, scope = 'all', limit = 40 }: FoodSearchOptions): Promise<Food[]> {
  const tokens = searchTokens(query);
  if (query.trim() && !tokens.length) return [];
  const where = ['archived=0']; const params: (string | number)[] = [];
  if (scope !== 'all') { where.push('source=?'); params.push(scope); }
  for (const token of tokens) { where.push("search_name LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(token)}%`); }
  const first = escapeLike(tokens[0] ?? '');
  const rank = tokens.length ? ", CASE WHEN search_name LIKE ? ESCAPE '\\' THEN 0 WHEN search_name LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END" : '';
  if (tokens.length) params.push(`${first}%`, `% ${first}%`);
  const rows = await db.getAllAsync<FoodRow>(
    `SELECT * FROM foods WHERE ${where.join(' AND ')} ORDER BY (source<>'usda') DESC${rank}, ${tokens.length ? 'length(name), name' : 'name COLLATE NOCASE'} LIMIT ?`,
    ...params, Math.max(1, Math.min(limit, 100)),
  );
  return rows.map(toFood);
}

export async function listRecentFoods(db: DB, limit = 12): Promise<Food[]> {
  const rows = await db.getAllAsync<FoodRow>(
    `SELECT f.* FROM foods f JOIN (SELECT food_id, MAX(created_at) AS last_at FROM food_log_entries WHERE deleted_at IS NULL GROUP BY food_id ORDER BY last_at DESC LIMIT ?) r ON r.food_id=f.id WHERE f.archived=0 ORDER BY r.last_at DESC`,
    Math.max(1, Math.min(limit, 50)),
  );
  return rows.map(toFood);
}

export async function getFood(db: DB, id: string): Promise<Food | null> {
  const row = await db.getFirstAsync<FoodRow>('SELECT * FROM foods WHERE id=?', id);
  return row ? toFood(row) : null;
}

export async function countFoods(db: DB): Promise<number> {
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM foods WHERE archived=0'))?.n ?? 0;
}

export async function insertCustomFood(db: DB, input: CustomFoodInput, ownerId: string | null, id: string, at: string): Promise<Food> {
  const validation = validateCustomFood(input);
  if (!validation.ok) throw new Error(validation.errors.join(' '));
  const v = validation.value;
  const duplicate = await db.getFirstAsync<{ id: string }>("SELECT id FROM foods WHERE source='custom' AND archived=0 AND search_name=? AND serving_label=?", searchKey(v.name), v.servingLabel);
  if (duplicate) throw new Error('You already have a food with this name and serving.');
  await db.runAsync(
    `INSERT INTO foods (id,owner_id,name,search_name,source,fdc_id,category,serving_label,serving_grams,calories,protein_g,carbs_g,fat_g,archived,created_at,updated_at,${microNames}) VALUES (?,?,?,?,'custom',NULL,NULL,?,?,?,?,?,?,0,?,?,${microMarks})`,
    id, ownerId, v.name, searchKey(v.name), v.servingLabel, v.servingGrams, v.calories, v.proteinG, v.carbsG, v.fatG, at, at, ...microColumnValues(v.micros),
  );
  return (await getFood(db, id))!;
}

/** Stores (or refreshes) one branded food. The id comes from the FDC id, so picking it again never duplicates it. */
export async function saveBrandedFood(db: DB, food: BrandedFood, at: string): Promise<Food> {
  const id = usdaFoodId(food.fdcId);
  await db.runAsync(
    `INSERT INTO foods (id,owner_id,name,search_name,source,fdc_id,category,brand,serving_label,serving_grams,calories,protein_g,carbs_g,fat_g,archived,created_at,updated_at,${microNames}) VALUES (?,NULL,?,?,'branded',?,?,?,?,?,?,?,?,?,0,?,?,${microMarks})
     ON CONFLICT(id) DO UPDATE SET name=excluded.name,search_name=excluded.search_name,category=excluded.category,brand=excluded.brand,serving_label=excluded.serving_label,serving_grams=excluded.serving_grams,calories=excluded.calories,protein_g=excluded.protein_g,carbs_g=excluded.carbs_g,fat_g=excluded.fat_g,updated_at=excluded.updated_at,${microUpdates} WHERE foods.source='branded'`,
    id, food.name, searchKey(`${food.brand ?? ''} ${food.name}`), food.fdcId, food.category, food.brand, food.servingLabel, food.servingGrams, food.calories, food.proteinG, food.carbsG, food.fatG, at, at, ...microColumnValues(food.micros),
  );
  return (await getFood(db, id))!;
}

/** USDA foods are shared reference data and cannot be removed; custom foods are soft-archived so history stays intact. */
export async function archiveCustomFood(db: DB, id: string, at: string): Promise<Food | null> {
  const food = await getFood(db, id);
  if (!food || food.source !== 'custom' || food.archived) return null;
  at = new Date(Math.max(Date.parse(at), Date.parse(food.updatedAt) + 1)).toISOString();
  await db.runAsync("UPDATE foods SET archived=1, updated_at=? WHERE id=? AND source='custom'", at, id);
  return getFood(db, id);
}

export interface LogFoodInput { food: Food; quantity: number; meal: Meal; confidence: Confidence; day: string; id: string; at: string; ownerId: string | null }

export async function logFood(db: DB, input: LogFoodInput): Promise<FoodLogEntry> {
  await insertEntry(db, 'food_log_entries', input);
  return (await getEntry(db, input.id))!;
}

/** One set of rules for the user's own log and for meals added to a friend's. */
export async function insertEntry(db: DB, table: 'food_log_entries' | 'friend_food_entries', input: LogFoodInput): Promise<void> {
  const { food, quantity, meal, confidence, day, id, at, ownerId } = input;
  if (!(Number.isFinite(quantity) && quantity > 0)) throw new Error('Enter an amount greater than zero.');
  if (!MEALS.includes(meal)) throw new Error('Choose a meal.');
  if (!CONFIDENCES.includes(confidence)) throw new Error('Choose a confidence level.');
  if (!isDayKey(day)) throw new Error('Invalid date.');
  const macros: Macros = scaleMacros(food, quantity);
  await db.runAsync(
    `INSERT INTO ${table} (id,owner_id,food_id,food_name,serving_label,serving_grams,quantity,calories,protein_g,carbs_g,fat_g,meal,confidence,logged_on,created_at,updated_at,deleted_at,${microNames}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,${microMarks})`,
    id, ownerId, food.id, brandedDisplayName(food), food.servingLabel, food.servingGrams, quantity, macros.calories, macros.proteinG, macros.carbsG, macros.fatG, meal, confidence, day, at, at, ...microColumnValues(scaleMicros(food.micros, quantity)),
  );
}

export async function getEntry(db: DB, id: string): Promise<FoodLogEntry | null> {
  const row = await db.getFirstAsync<EntryRow>('SELECT * FROM food_log_entries WHERE id=?', id);
  return row ? toEntry(row) : null;
}

export async function listEntries(db: DB, day: string): Promise<FoodLogEntry[]> {
  const rows = await db.getAllAsync<EntryRow>('SELECT * FROM food_log_entries WHERE logged_on=? AND deleted_at IS NULL ORDER BY created_at, rowid', day);
  return rows.map(toEntry);
}

/** Rates or re-rates an entry; nutrition is untouched. Returns null when nothing changed. */
export async function setEntryConfidence(db: DB, id: string, confidence: Confidence, at: string): Promise<FoodLogEntry | null> {
  if (!CONFIDENCES.includes(confidence)) throw new Error('Choose a confidence level.');
  const entry = await getEntry(db, id);
  if (!entry || entry.deletedAt || entry.confidence === confidence) return null;
  at = new Date(Math.max(Date.parse(at), Date.parse(entry.updatedAt) + 1)).toISOString();
  await db.runAsync('UPDATE food_log_entries SET confidence=?, updated_at=? WHERE id=?', confidence, at, id);
  return getEntry(db, id);
}

export async function softDeleteEntry(db: DB, id: string, at: string): Promise<FoodLogEntry | null> {
  const entry = await getEntry(db, id);
  if (!entry || entry.deletedAt) return null;
  at = new Date(Math.max(Date.parse(at), Date.parse(entry.updatedAt) + 1)).toISOString();
  await db.runAsync('UPDATE food_log_entries SET deleted_at=?, updated_at=? WHERE id=?', at, at, id);
  return getEntry(db, id);
}

/** Restores an entry removed by mistake (Undo). */
export async function restoreEntry(db: DB, id: string, at: string): Promise<FoodLogEntry | null> {
  const entry = await getEntry(db, id);
  if (!entry || !entry.deletedAt) return null;
  at = new Date(Math.max(Date.parse(at), Date.parse(entry.updatedAt) + 1)).toISOString();
  await db.runAsync('UPDATE food_log_entries SET deleted_at=NULL, updated_at=? WHERE id=?', at, id);
  return getEntry(db, id);
}

export async function attachFoodOwner(db: DB, ownerId: string) {
  await db.runAsync("UPDATE foods SET owner_id=? WHERE source='custom' AND owner_id IS NULL", ownerId);
  await db.runAsync('UPDATE food_log_entries SET owner_id=? WHERE owner_id IS NULL', ownerId);
}
