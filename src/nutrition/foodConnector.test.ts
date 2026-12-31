import test from 'node:test';
import assert from 'node:assert/strict';
import { Context, EntryRow, FoodRow, GoalRow, LogItem, ToolError, deleteEntry, fromUsdaDetail, getFoodLog, logFoods, restoreEntry, searchFoods, updateEntry } from '../../supabase/functions/food-connector/tools';
import { Deps, MAX_BODY, handle } from '../../supabase/functions/food-connector/handler';
import type { UserRegimenRow } from '../regimen/regimen';
import { usdaFoodId } from './food';
import { authorizationId, destinationHost } from '../../web/connect/flow.js';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DAY = '2026-12-30';
const banana = { fdcId: 173944, description: 'Bananas, raw', foodCategory: { description: 'Fruits' }, foodNutrients: [[1008, 89], [1003, 1.1], [1005, 22.8], [1004, 0.3], [1092, 358]].map(([id, amount]) => ({ nutrient: { id }, amount })) };

function setup(over: { foods?: FoodRow[]; goals?: GoalRow[]; regimen?: UserRegimenRow[]; usdaDown?: boolean } = {}) {
  const rows = new Map<string, EntryRow>(); let next = 1; let clock = Date.parse('2026-12-30T20:00:00Z');
  const live = () => [...rows.values()].filter(row => !row.deleted_at);
  const context: Context = {
    now: () => new Date(clock), newId: () => uuid(next++),
    store: {
      entriesBetween: async (from, to) => live().filter(row => row.logged_on >= from && row.logged_on <= to),
      entry: async id => rows.get(id) ?? null,
      insertEntries: async added => { for (const row of added) rows.set(row.id, row); },
      updateEntry: async (id, expected, patch) => { const row = rows.get(id); if (!row || row.updated_at !== expected) return null; const saved = { ...row, ...patch } as EntryRow; rows.set(id, saved); return saved; },
      entriesNamed: async (words, limit) => live().filter(row => words.every(word => row.food_name.toLowerCase().includes(word))).reverse().slice(0, limit),
      myFoods: async () => over.foods ?? [], myFood: async id => over.foods?.find(food => food.id === id) ?? null,
      goals: async until => (over.goals ?? []).filter(goal => goal.valid_from <= until), regimen: async () => over.regimen ?? [],
    },
    usda: {
      search: async (_query, type) => { if (over.usdaDown) throw new Error('down'); return { foods: type === 'Branded' ? [] : [{ ...banana, foodCategory: 'Fruits', foodNutrients: banana.foodNutrients.map(n => ({ nutrientId: n.nutrient.id, value: n.amount })) }] }; },
      food: async id => { if (over.usdaDown) throw new Error('down'); return id === banana.fdcId ? banana : null; },
    },
  };
  return { context, rows, setClock: (iso: string) => { clock = Date.parse(iso); } };
}
const estimate = (over: Partial<LogItem> = {}): LogItem => ({ meal: 'dinner', confidence: 'medium', name: 'Dal and rice', amount: '1 bowl', calories: 420, protein_g: 14, carbs_g: 70, fat_g: 9, ...over });

test('a searched food is logged by weight with looked-up nutrition and the identity the app uses', async () => {
  const { context, rows } = setup();
  const found = await searchFoods(context, { query: 'banana' });
  assert.equal(found.usda_foods[0].food_ref, 'usda:173944');
  const result = await logFoods(context, { date: DAY, items: [{ meal: 'breakfast', confidence: 'high', food_ref: 'usda:173944', grams: 118 }] });
  assert.deepEqual([result.logged[0].calories, result.logged[0].grams, result.day_totals.calories], [105, 118, 105]);
  const [row] = rows.values();
  assert.deepEqual([row.food_id, row.quantity, row.potassium_mg, row.iron_mg, row.logged_on], [usdaFoodId(173944), 1.18, 422.44, null, DAY], 'an unreported nutrient stays unknown');
});

test('an estimate covers the whole amount, and one bad food logs nothing', async () => {
  const { context, rows } = setup();
  await logFoods(context, { date: DAY, items: [estimate({ nutrients: { fiber_g: 11 } })] });
  const [row] = rows.values();
  assert.deepEqual([row.quantity, row.serving_label, row.calories, row.fiber_g, row.sodium_mg], [1, '1 bowl', 420, 11, null]);
  for (const bad of [estimate({ name: undefined }), estimate({ calories: 9000 }), estimate({ servings: 2 }), estimate({ nutrients: { sodium_mg: 9e9 } }), estimate({ food_ref: 'usda:173944' }), { meal: 'lunch', confidence: 'high', food_ref: 'usda:1', grams: 5 }, { meal: 'lunch', confidence: 'high', food_ref: 'usda:173944', grams: 5, servings: 1 }] as LogItem[]) {
    await assert.rejects(logFoods(context, { date: DAY, items: [estimate(), bad] }), ToolError);
  }
  await assert.rejects(logFoods(context, { date: '2026-02-30', items: [estimate()] }), /not a date/);
  assert.equal(rows.size, 1);
});

test('own foods and earlier entries can be logged again, keeping the earlier amount unless told otherwise', async () => {
  const food: FoodRow = { id: uuid(900), name: 'Protein shake', serving_label: '1 scoop', serving_grams: 30, calories: 120, protein_g: 24, carbs_g: 3, fat_g: 1, calcium_mg: 100 };
  const { context } = setup({ foods: [food] });
  const first = await logFoods(context, { date: DAY, items: [{ meal: 'snack', confidence: 'high', food_ref: `mine:${food.id}`, servings: 2 }] });
  const again = await logFoods(context, { date: '2026-12-31', items: [{ meal: 'snack', confidence: 'high', food_ref: `entry:${first.logged[0].id}` }, { meal: 'snack', confidence: 'high', food_ref: `entry:${first.logged[0].id}`, grams: 30 }] });
  assert.deepEqual(again.logged.map(entry => [entry.calories, entry.protein_g]), [[240, 48], [120, 24]]);
  const found = await searchFoods(context, { query: 'protein shake' });
  assert.equal(found.my_foods.length, 1); assert.equal(found.logged_before.length, 1, 'repeats are listed once');
});

test('changing the amount rescales everything, and corrected numbers win', async () => {
  const { context, rows } = setup();
  const { logged: [entry] } = await logFoods(context, { date: DAY, items: [{ meal: 'breakfast', confidence: 'high', food_ref: 'usda:173944', grams: 100 }] });
  await updateEntry(context, { id: entry.id, grams: 200, meal: 'snack' });
  assert.deepEqual([rows.get(entry.id)!.calories, rows.get(entry.id)!.potassium_mg, rows.get(entry.id)!.meal, rows.get(entry.id)!.iron_mg], [178, 716, 'snack', null]);
  await updateEntry(context, { id: entry.id, calories: 190 });
  assert.deepEqual([rows.get(entry.id)!.calories, rows.get(entry.id)!.protein_g, rows.get(entry.id)!.quantity], [190, 2.2, 2]);
  await assert.rejects(updateEntry(context, { id: entry.id, calories: -1 }), /Calories/);
  await assert.rejects(updateEntry(context, { id: entry.id, amount: 'a lot' }), /servings or grams/);
  await assert.rejects(updateEntry(context, { id: uuid(777), meal: 'lunch' }), /not in your food log/);
});

test('deleting is reversible, and each change is later than the last even if the clock went back', async () => {
  const { context, rows, setClock } = setup();
  const { logged: [entry] } = await logFoods(context, { date: DAY, items: [estimate()] });
  const before = rows.get(entry.id)!.updated_at;
  setClock('2020-01-01T00:00:00Z');
  await deleteEntry(context, { id: entry.id });
  assert.ok(rows.get(entry.id)!.updated_at > before); assert.equal(rows.get(entry.id)!.deleted_at, rows.get(entry.id)!.updated_at);
  assert.deepEqual((await getFoodLog(context, { from: DAY, today: DAY })).days[0].meals, {});
  await assert.rejects(updateEntry(context, { id: entry.id, meal: 'lunch' }), /deleted/);
  await restoreEntry(context, { id: entry.id });
  assert.equal((await getFoodLog(context, { from: DAY, today: DAY })).days[0].totals.calories, 420);
});

test('daily totals add supplements like the app, and each day keeps the goal it had', async () => {
  const goal = (n: number, target: number | null, valid_from: string): GoalRow => ({ id: uuid(n), metric: 'calories', target, unit: 'kcal', valid_from, created_at: `${valid_from}T00:00:00Z` });
  const iron: UserRegimenRow = { id: uuid(50), owner_id: uuid(1), item_id: uuid(51), kind: 'supplement', name: 'Gummy', dose_amount: 1, dose_unit: 'unit', frequency: 'daily', times_per_day: 2, weekdays: [], interval_days: null, interval_from: null, note: null, nutrients: { calories: 10, iron_mg: 9 }, active: true, valid_from: '2026-12-01', created_at: '2026-12-01T00:00:00Z' };
  const { context } = setup({ goals: [goal(1, 1800, '2026-12-01'), goal(2, 1700, '2026-12-30')], regimen: [iron, { ...iron, id: uuid(52), item_id: uuid(53), kind: 'medication', name: 'Private medicine' }] });
  await logFoods(context, { date: DAY, items: [estimate()] });
  const log = await getFoodLog(context, { from: '2026-12-29', to: '2026-12-31', today: DAY, include_nutrients: true });
  assert.deepEqual(log.days.map(day => [day.totals.calories, day.goals.calories]), [[20, 1800], [440, 1700], [0, 1700]], 'no supplements are assumed for tomorrow');
  assert.deepEqual(log.days[1].nutrients, [{ nutrient: 'iron_mg', amount: 18, foods_with_data: '0 of 1' }]);
  assert.ok(!JSON.stringify(log).includes('Private medicine'), 'medications are never sent');
  await assert.rejects(getFoodLog(context, { from: '2026-01-01', to: '2026-12-31', today: DAY }), /31 days/);
});

test('a USDA outage still lets an estimate through, and never logs a guess for a looked-up food', async () => {
  const { context, rows } = setup({ usdaDown: true });
  assert.match((await searchFoods(context, { query: 'banana' })).note!, /missing/);
  await assert.rejects(logFoods(context, { date: DAY, items: [estimate(), { meal: 'lunch', confidence: 'high', food_ref: 'usda:173944', grams: 5 }] }), /Nothing was logged/);
  assert.equal(rows.size, 0);
  assert.equal(fromUsdaDetail({ description: 'x' }), null);
});

const call = (deps: Partial<Deps>, init: RequestInit & { path?: string } = {}) => handle(new Request(`http://edge/food-connector${init.path ?? ''}`, { method: 'POST', ...init }), {
  projectUrl: 'https://p.test', userId: async () => uuid(1), mcp: async (_request, user) => new Response(user.id), log: () => {}, ...deps,
});
const signedIn = { headers: { authorization: 'Bearer token' } };

test('a caller who is not signed in is told where to sign in', async () => {
  for (const response of [await call({}), await call({ userId: async () => null }, signedIn), await call({}, { headers: { authorization: 'Basic abc' } })]) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer resource_metadata="https://p.test/functions/v1/food-connector/oauth-protected-resource"');
  }
  const metadata = await (await call({}, { method: 'GET', path: '/oauth-protected-resource' })).json();
  assert.deepEqual([metadata.resource, metadata.authorization_servers], ['https://p.test/functions/v1/food-connector', ['https://p.test/auth/v1']]);
});

test('signed-in requests run as that person; large bodies and outages are refused', async () => {
  assert.equal(await (await call({}, { ...signedIn, body: '{}' })).text(), uuid(1));
  assert.equal((await call({}, { ...signedIn, method: 'GET' })).status, 405);
  assert.equal((await call({}, { ...signedIn, body: 'x'.repeat(MAX_BODY + 1) })).status, 413);
  assert.equal((await call({ userId: async () => { throw new Error('auth_unavailable'); } }, signedIn)).status, 503, 'an outage must not look like a sign-out');
});

test('the sign-in page only ever returns people to Claude', () => {
  assert.equal(destinationHost('https://claude.ai/api/mcp/auth_callback?code=1'), 'claude.ai');
  for (const bad of ['http://claude.ai/x', 'https://claude.ai.evil.test/', 'https://evil.test/?claude.ai', 'https://claude.ai@evil.test/', 'https://claude.ai:8443/', 'javascript:alert(1)', '', undefined]) assert.equal(destinationHost(bad as string), null, String(bad));
  assert.equal(authorizationId('?authorization_id=abc-DEF_12345'), 'abc-DEF_12345');
  assert.equal(authorizationId('?authorization_id=../user'), null);
});
