import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  archiveCustomFood, attachFoodOwner, countFoods, foodSchema, getFood, insertCustomFood, listEntries, listRecentFoods, logFood,
  restoreEntry, saveBrandedFood, searchFoods, seedUsdaFoods, softDeleteEntry,
} from './foodStore';
import { BrandedFood } from '../nutrition/brandedFoods';
import { UsdaFoodRow, totalMacros, usdaFoodId } from '../nutrition/food';
import usdaFoods from './usdaFoods.json';

const catalog = usdaFoods as UsdaFoodRow[];
const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T11:00:00.000Z';
const T2 = '2026-12-24T12:00:00.000Z';

function adapter(db: DatabaseSync) {
  return {
    runAsync: async (sql: string, ...params: any[]) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
  } as any;
}
function setup() { const raw = new DatabaseSync(':memory:'); raw.exec(foodSchema); return { raw, db: adapter(raw) }; }
const custom = (name: string, extra: Partial<Parameters<typeof insertCustomFood>[1]> = {}) => ({ name, servingLabel: '1 serving', servingGrams: 100, calories: 200, proteinG: 10, carbsG: 20, fatG: 5, ...extra });

test('the bundled USDA catalog is a complete, unique, plausible dataset', () => {
  assert.ok(catalog.length > 5000, `expected thousands of foods, got ${catalog.length}`);
  assert.equal(new Set(catalog.map(r => r[0])).size, catalog.length, 'fdc ids are unique');
  for (const [fdc, name, , label, grams, kcal, p, c, f] of catalog) {
    assert.ok(Number.isInteger(fdc) && name && label && grams > 0, String(fdc));
    for (const v of [kcal, p, c, f]) assert.ok(Number.isFinite(v) && v >= 0, `${fdc} ${name}`);
    assert.ok(kcal <= 9 * grams + 1, `${fdc} ${name} has more than 9 kcal/g`);
  }
  const egg = catalog.find(r => r[1] === 'Egg, whole, raw, fresh')!;
  assert.deepEqual(egg.slice(3), ['1 large (50 g)', 50, 71.5, 6.3, 0.4, 4.8]);
});

test('seedUsdaFoods loads the catalog once and is idempotent', async () => {
  const { raw, db } = setup();
  try {
    assert.equal(await seedUsdaFoods(db, catalog), true);
    assert.equal(await countFoods(db), catalog.length);
    assert.equal(await seedUsdaFoods(db, catalog), false, 'second run is a no-op');
    assert.equal(await countFoods(db), catalog.length);
    const banana = await getFood(db, usdaFoodId(173944));
    assert.equal(banana?.name, 'Bananas, raw');
    assert.equal(banana?.source, 'usda');
    assert.equal(banana?.ownerId, null);
  } finally { raw.close(); }
});

test('a newer catalog version refreshes USDA rows but never touches custom foods or log history', async () => {
  const { raw, db } = setup();
  try {
    const rows: UsdaFoodRow[] = [[1, 'Test food', 'Cat', '1 cup (100 g)', 100, 100, 1, 2, 3]];
    await seedUsdaFoods(db, rows, 'v1');
    const mine = await insertCustomFood(db, custom('My shake'), null, 'c1', T0);
    const entry = await logFood(db, { food: (await getFood(db, usdaFoodId(1)))!, quantity: 2, meal: 'lunch', day: '2026-12-24', id: 'e1', at: T0, ownerId: null });
    await seedUsdaFoods(db, [[1, 'Test food', 'Cat', '1 cup (100 g)', 100, 120, 1, 2, 3], [2, 'Another', 'Cat', '100 g', 100, 50, 0, 0, 0]], 'v2');
    assert.equal((await getFood(db, usdaFoodId(1)))?.calories, 120);
    assert.equal(await countFoods(db), 3);
    assert.deepEqual(await getFood(db, mine.id), mine);
    assert.equal((await listEntries(db, '2026-12-24'))[0].calories, entry.calories, 'logged entries keep their snapshot');
  } finally { raw.close(); }
});

test('searchFoods ranks own foods, then prefix, then word-start, then shorter names', async () => {
  const { raw, db } = setup();
  try {
    await seedUsdaFoods(db, catalog);
    await insertCustomFood(db, custom('Homemade banana bread'), null, 'c1', T0);
    const results = await searchFoods(db, { query: 'banana', limit: 10 });
    assert.equal(results[0].name, 'Homemade banana bread', 'custom food first');
    const usda = results.slice(1);
    const firstWordStart = usda.findIndex(f => !f.name.toLowerCase().startsWith('banana'));
    const lastPrefix = usda.map(f => f.name.toLowerCase().startsWith('banana')).lastIndexOf(true);
    assert.ok(firstWordStart === -1 || lastPrefix < firstWordStart, 'prefix matches precede others');
    assert.equal(usda[0].name, 'Bananas, raw');

    const multi = await searchFoods(db, { query: 'chicken breast roasted' });
    assert.ok(multi.length > 0);
    for (const f of multi) assert.ok(['chicken', 'breast', 'roasted'].every(t => f.name.toLowerCase().includes(t)), f.name);

    assert.deepEqual(await searchFoods(db, { query: 'zzzzqqq' }), []);
    assert.equal((await searchFoods(db, { query: 'jalapeno' })).some(f => /jalape/i.test(f.name)), true);
  } finally { raw.close(); }
});

test('searchFoods treats LIKE wildcards literally, honours scope, and hides archived foods', async () => {
  const { raw, db } = setup();
  try {
    await seedUsdaFoods(db, catalog);
    const percent = await searchFoods(db, { query: '%', limit: 100 });
    assert.ok(percent.length > 0, 'names containing a literal % are found');
    assert.ok(percent.every(f => f.name.includes('%')), 'and nothing else is matched');
    assert.deepEqual(await searchFoods(db, { query: '_' }), [], 'punctuation-only queries match nothing');
    assert.deepEqual(await searchFoods(db, { query: 'zzz_' }), []);
    const a = await insertCustomFood(db, custom('Zed shake'), null, 'c1', T0);
    await insertCustomFood(db, custom('Alpha shake'), null, 'c2', T0);
    assert.deepEqual((await searchFoods(db, { query: '', scope: 'custom' })).map(f => f.name), ['Alpha shake', 'Zed shake']);
    assert.deepEqual((await searchFoods(db, { query: 'shake', scope: 'custom' })).every(f => f.source === 'custom'), true);
    await archiveCustomFood(db, a.id, T1);
    assert.deepEqual((await searchFoods(db, { query: 'zed shake' })).map(f => f.name), []);
  } finally { raw.close(); }
});

test('custom foods validate, reject duplicates and can be archived; USDA foods cannot', async () => {
  const { raw, db } = setup();
  try {
    await seedUsdaFoods(db, catalog);
    await assert.rejects(() => insertCustomFood(db, custom(' '), null, 'c0', T0), /Enter a food name/);
    await assert.rejects(() => insertCustomFood(db, custom('Bad', { calories: -1 }), null, 'c0', T0), /Calories/);
    const food = await insertCustomFood(db, custom('Greek yogurt bowl'), 'user-1', 'c1', T0);
    assert.equal(food.source, 'custom');
    assert.equal(food.ownerId, 'user-1');
    await assert.rejects(() => insertCustomFood(db, custom('greek  YOGURT bowl'), null, 'c2', T0), /already have/);
    const archived = await archiveCustomFood(db, 'c1', T1);
    assert.equal(archived?.archived, true);
    assert.equal(archived?.updatedAt, T1);
    assert.equal(await archiveCustomFood(db, 'c1', T2), null, 'already archived');
    assert.equal(await archiveCustomFood(db, usdaFoodId(173944), T1), null, 'USDA foods are read only');
    assert.equal((await getFood(db, usdaFoodId(173944)))?.archived, false);
    await insertCustomFood(db, custom('Greek yogurt bowl'), null, 'c3', T2);
  } finally { raw.close(); }
});

test('logging snapshots scaled macros and totals survive later food changes', async () => {
  const { raw, db } = setup();
  try {
    const food = await insertCustomFood(db, custom('Oat bowl', { servingLabel: '1 bowl (250 g)', servingGrams: 250, calories: 301, proteinG: 11, carbsG: 52.2, fatG: 6.1 }), null, 'f1', T0);
    const a = await logFood(db, { food, quantity: 1.5, meal: 'breakfast', day: '2026-12-24', id: 'e1', at: T0, ownerId: null });
    await logFood(db, { food, quantity: 1, meal: 'snack', day: '2026-12-24', id: 'e2', at: T1, ownerId: null });
    await logFood(db, { food, quantity: 1, meal: 'dinner', day: '2026-12-25', id: 'e3', at: T1, ownerId: null });
    assert.deepEqual([a.calories, a.proteinG, a.carbsG, a.fatG], [451.5, 16.5, 78.3, 9.1]);
    assert.equal(a.foodName, 'Oat bowl');
    assert.equal(a.servingLabel, '1 bowl (250 g)');
    await archiveCustomFood(db, 'f1', T2);
    const day = await listEntries(db, '2026-12-24');
    assert.deepEqual(day.map(e => e.id), ['e1', 'e2']);
    assert.deepEqual(totalMacros(day), { calories: 752.5, proteinG: 27.5, carbsG: 130.5, fatG: 15.2 });
    assert.equal((await listEntries(db, '2026-12-25')).length, 1);
    assert.equal((await listEntries(db, '2026-12-26')).length, 0);
  } finally { raw.close(); }
});

test('logFood rejects invalid amounts, meals and days without writing', async () => {
  const { raw, db } = setup();
  try {
    const food = await insertCustomFood(db, custom('Rice'), null, 'f1', T0);
    const base = { food, quantity: 1, meal: 'lunch' as const, day: '2026-12-24', id: 'e', at: T0, ownerId: null };
    await assert.rejects(() => logFood(db, { ...base, quantity: 0 }), /greater than zero/);
    await assert.rejects(() => logFood(db, { ...base, quantity: NaN }), /greater than zero/);
    await assert.rejects(() => logFood(db, { ...base, meal: 'brunch' as any }), /Choose a meal/);
    await assert.rejects(() => logFood(db, { ...base, day: '2026-02-31' }), /Invalid date/);
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM food_log_entries').get()!.n, 0);
  } finally { raw.close(); }
});

test('deleting an entry is a soft delete that can be undone', async () => {
  const { raw, db } = setup();
  try {
    const food = await insertCustomFood(db, custom('Rice'), null, 'f1', T0);
    await logFood(db, { food, quantity: 1, meal: 'lunch', day: '2026-12-24', id: 'e1', at: T0, ownerId: null });
    const deleted = await softDeleteEntry(db, 'e1', T1);
    assert.equal(deleted?.deletedAt, T1);
    assert.equal(deleted?.updatedAt, T1);
    assert.deepEqual(await listEntries(db, '2026-12-24'), []);
    assert.equal(await softDeleteEntry(db, 'e1', T2), null, 'already deleted');
    assert.equal(await softDeleteEntry(db, 'missing', T2), null);
    const restored = await restoreEntry(db, 'e1', T2);
    assert.equal(restored?.deletedAt, null);
    assert.equal((await listEntries(db, '2026-12-24')).length, 1);
  } finally { raw.close(); }
});

test('recent foods are distinct, newest first, and skip deleted entries and archived foods', async () => {
  const { raw, db } = setup();
  try {
    const a = await insertCustomFood(db, custom('A food'), null, 'a', T0);
    const b = await insertCustomFood(db, custom('B food'), null, 'b', T0);
    const c = await insertCustomFood(db, custom('C food'), null, 'c', T0);
    const log = (food: typeof a, id: string, at: string) => logFood(db, { food, quantity: 1, meal: 'snack', day: '2026-12-24', id, at, ownerId: null });
    await log(a, 'e1', '2026-12-24T08:00:00.000Z');
    await log(b, 'e2', '2026-12-24T09:00:00.000Z');
    await log(a, 'e3', '2026-12-24T10:00:00.000Z');
    await log(c, 'e4', '2026-12-24T11:00:00.000Z');
    assert.deepEqual((await listRecentFoods(db)).map(f => f.name), ['C food', 'A food', 'B food']);
    await softDeleteEntry(db, 'e4', T2);
    await archiveCustomFood(db, 'b', T2);
    assert.deepEqual((await listRecentFoods(db)).map(f => f.name), ['A food']);
  } finally { raw.close(); }
});

test('attachFoodOwner claims only unowned custom foods and entries', async () => {
  const { raw, db } = setup();
  try {
    await seedUsdaFoods(db, catalog.slice(0, 3));
    const food = await insertCustomFood(db, custom('Mine'), null, 'f1', T0);
    await logFood(db, { food, quantity: 1, meal: 'lunch', day: '2026-12-24', id: 'e1', at: T0, ownerId: null });
    await logFood(db, { food, quantity: 1, meal: 'lunch', day: '2026-12-24', id: 'e2', at: T0, ownerId: 'other' });
    await attachFoodOwner(db, 'u1');
    assert.equal((await getFood(db, 'f1'))?.ownerId, 'u1');
    assert.equal((await getFood(db, usdaFoodId(catalog[0][0])))?.ownerId, null, 'USDA rows stay unowned');
    assert.deepEqual((await listEntries(db, '2026-12-24')).map(e => e.ownerId), ['u1', 'other']);
  } finally { raw.close(); }
});

const branded = (over: Partial<BrandedFood> = {}): BrandedFood => ({ fdcId: 2757738, name: 'Vanilla Greek Yogurt', brand: 'Chobani', category: 'Yogurt', servingLabel: '1 container (150 g)', servingGrams: 150, calories: 110, proteinG: 12, carbsG: 15, fatG: 0, ...over });

test('a picked branded food is kept once, refreshed on re-pick, and searchable offline by brand', async () => {
  const { raw, db } = setup();
  try {
    await seedUsdaFoods(db, catalog);
    const saved = await saveBrandedFood(db, branded(), T0);
    assert.deepEqual([saved.source, saved.brand, saved.fdcId, saved.archived], ['branded', 'Chobani', 2757738, false]);
    assert.equal((await searchFoods(db, { query: 'chobani vanilla' }))[0].id, saved.id, 'the brand is searchable though it is not in the name');
    assert.equal((await searchFoods(db, { query: 'yogurt' }))[0].id, saved.id, 'picked brands rank above the generic catalog');
    await logFood(db, { food: saved, quantity: 1, meal: 'snack', day: '2026-12-24', id: 'e1', at: T0, ownerId: null });

    const again = await saveBrandedFood(db, branded({ calories: 120 }), T1);
    assert.deepEqual([again.id, again.calories, again.createdAt, again.updatedAt], [saved.id, 120, T0, T1]);
    assert.deepEqual((await searchFoods(db, { query: '', scope: 'branded' })).map(f => f.id), [saved.id]);
    assert.deepEqual(await searchFoods(db, { query: '', scope: 'custom' }), []);
    assert.equal((await listEntries(db, '2026-12-24'))[0].calories, 110, 'history keeps its snapshot');
    assert.deepEqual((await listRecentFoods(db)).map(f => f.id), [saved.id]);
    await seedUsdaFoods(db, catalog, 'next');
    assert.equal((await getFood(db, saved.id))?.calories, 120, 'a catalog refresh leaves branded foods alone');
    assert.equal(await archiveCustomFood(db, saved.id, T2), null);
  } finally { raw.close(); }
});

test('the food schema upgrades an existing database in place and can be applied repeatedly', async () => {
  const raw = new DatabaseSync(':memory:');
  try {
    raw.exec("CREATE TABLE exercises (id TEXT PRIMARY KEY, name TEXT); INSERT INTO exercises VALUES ('x','Squat');");
    raw.exec(foodSchema);
    const db = adapter(raw);
    await seedUsdaFoods(db, catalog.slice(0, 5));
    const food = await insertCustomFood(db, custom('Keeper'), null, 'f1', T0);
    await logFood(db, { food, quantity: 1, meal: 'lunch', day: '2026-12-24', id: 'e1', at: T0, ownerId: null });
    raw.exec(foodSchema);
    raw.exec(foodSchema);
    assert.equal(raw.prepare('SELECT name FROM exercises').get()!.name, 'Squat');
    assert.equal(await countFoods(db), 6);
    assert.equal((await listEntries(db, '2026-12-24')).length, 1);
  } finally { raw.close(); }
});
