import test from 'node:test';
import assert from 'node:assert/strict';
import { BRAND_SEARCH_FIXTURE } from './brandedFixtures';
import { brandedDisplayName, normalizeBrandQuery, parseBrandedSearch, toBrandedFood, validateBrandedFoods } from './brandedFoods';
import { handle, Deps } from '../../supabase/functions/food-brands/handler';

const nutrient = (nutrientId: number, value: number) => ({ nutrientId, value });
const record = (over: Record<string, unknown> = {}) => ({ fdcId: 1, description: 'Cola', brandName: 'Fizz', servingSize: 50, servingSizeUnit: 'g', foodNutrients: [nutrient(1008, 200), nutrient(1003, 10), nutrient(1005, 20), nutrient(1004, 8.9)], ...over });

test('scales per-100 nutrients to the labelled serving and keeps only the newest copy of a product', () => {
  const foods = parseBrandedSearch(BRAND_SEARCH_FIXTURE, 'trailhouse oat bar');
  assert.deepEqual(foods.map(f => f.fdcId), [900002, 900003], 'older duplicate and record without nutrients are dropped');
  assert.deepEqual(foods[0], { fdcId: 900002, name: 'Test Oat Bar, Honey', brand: 'Trailhouse', category: 'Snack Bars', servingLabel: '1 bar (40 g)', servingGrams: 40, calories: 180, proteinG: 4, carbsG: 26, fatG: 6, micros: { fiberG: 4, sodiumMg: 100, vitaminDMcg: 2 } });
  assert.deepEqual([foods[1].servingLabel, foods[1].servingGrams, foods[1].calories], ['1 cup (240 ml)', null, 120], 'volume servings never pretend to be grams');
});

test('label nutrients scale with the serving, unknown ones stay unknown, and an older server reply still works', () => {
  const [bar, drink] = parseBrandedSearch(BRAND_SEARCH_FIXTURE, 'trailhouse oat');
  assert.deepEqual(drink.micros, {}, 'nothing reported is not zero');
  const { micros: _micros, ...old } = bar;
  assert.deepEqual(validateBrandedFoods({ foods: [old] })[0].micros, {});
  assert.deepEqual(validateBrandedFoods({ foods: [{ ...bar, micros: { fiberG: 3, sodiumMg: 'lots', ironMg: -1, madeUp: 5 } }] })[0].micros, { fiberG: 3 });
});

test('products whose name or brand matches come before ingredient-only matches', () => {
  const foods = parseBrandedSearch({ foods: [record({ fdcId: 1, description: 'Granola' }), record({ fdcId: 2, description: 'Vanilla Cola' })] }, 'fizz vanilla');
  assert.deepEqual(foods.map(f => f.fdcId), [2, 1]);
});

test('incomplete or implausible records are rejected rather than logged as zero', () => {
  assert.equal(toBrandedFood(record({ foodNutrients: [nutrient(1003, 1), nutrient(1005, 1), nutrient(1004, 1)] })), null, 'no calories');
  assert.equal(toBrandedFood(record({ foodNutrients: [nutrient(1008, 400), nutrient(1003, 5)] })), null, 'missing macros that matter');
  assert.equal(toBrandedFood(record({ foodNutrients: [nutrient(1008, 42), nutrient(1005, 10.6)] }))?.fatG, 0, 'omitted zeros are fine when calories add up');
  assert.equal(toBrandedFood(record({ foodNutrients: [nutrient(1008, 4000), nutrient(1003, 1), nutrient(1005, 1), nutrient(1004, 1)] })), null);
  assert.equal(toBrandedFood(null), null);
  const noServing = toBrandedFood(record({ servingSize: undefined, servingSizeUnit: undefined }))!;
  assert.deepEqual([noServing.servingLabel, noServing.calories], ['100 g', 200]);
  assert.throws(() => parseBrandedSearch({ error: 'x' }, 'cola'), /Unexpected/);
});

test('messy real-world labels are cleaned up', () => {
  assert.equal(toBrandedFood(record({ householdServingFullText: '1 POUCH (26g)', servingSize: 26 }))?.servingLabel, '1 pouch (26 g)');
  const cereal = toBrandedFood(record({ householdServingFullText: '3/4 cup with 1/2 cup skim milk', servingSize: 150 }))!;
  assert.deepEqual([cereal.servingLabel, cereal.calories], ['100 g', 200], 'milk weight must not count as cereal');
  assert.equal(toBrandedFood(record({ brandName: 'The Fizz Company-0049000000016' }))?.brand, 'The Fizz Company');
  const twins = parseBrandedSearch({ foods: [record({ fdcId: 1, gtinUpc: '111' }), record({ fdcId: 2, gtinUpc: '222' }), record({ fdcId: 3, gtinUpc: '333', servingSize: 60 })] }, 'cola');
  assert.deepEqual(twins.map(f => f.servingLabel), ['50 g', '60 g']);
});

test('queries, display names and server replies are checked', () => {
  assert.equal(normalizeBrandQuery('  oat   bar '), 'oat bar');
  assert.equal(normalizeBrandQuery('ab'), null);
  assert.equal(normalizeBrandQuery(7), null);
  assert.equal(brandedDisplayName({ name: 'Vanilla Yogurt', brand: 'Chobani' }), 'Chobani Vanilla Yogurt');
  assert.equal(brandedDisplayName({ name: 'Chobani Vanilla', brand: 'CHOBANI' }), 'Chobani Vanilla');
  const [good] = parseBrandedSearch(BRAND_SEARCH_FIXTURE, 'oat');
  assert.deepEqual(validateBrandedFoods({ foods: [good, { ...good, calories: 'NaN' }, null] }), [good]);
  assert.throws(() => validateBrandedFoods({}), /Unexpected/);
});

const post = (body: unknown, authorization: string | null = 'Bearer t') => new Request('http://local/food-brands', { method: 'POST', body: JSON.stringify(body), headers: authorization ? { authorization } : {} });
function deps(over: Partial<Deps> = {}) {
  const calls: { url: string; init: RequestInit }[] = []; const logs: unknown[] = [];
  const value: Deps = { apiKey: 'secret-key', userId: async () => 'user-1', log: fields => { logs.push(fields); }, fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(BRAND_SEARCH_FIXTURE)); }) as typeof fetch, ...over };
  return { value, calls, logs };
}

test('the food-brands function searches only Branded data and keeps the key in a header', async () => {
  const { value, calls } = deps();
  const response = await handle(post({ query: ' trailhouse  oat ' }), value);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).foods.length, 2);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].url.includes('secret-key'));
  assert.equal((calls[0].init.headers as Record<string, string>)['x-api-key'], 'secret-key');
  const sent = JSON.parse(calls[0].init.body as string);
  assert.deepEqual([sent.query, sent.dataType], ['trailhouse oat', ['Branded']]);
});

test('the food-brands function refuses strangers and bad input before spending a USDA request', async () => {
  const anonymous = deps({ userId: async () => null });
  assert.equal((await handle(post({ query: 'cola' }), anonymous.value)).status, 401);
  const { value, calls } = deps();
  assert.equal((await handle(post({ query: 'cola' }, null), value)).status, 401);
  assert.equal((await handle(post({ query: 'a' }), value)).status, 400);
  assert.equal((await handle(post({ query: 'x'.repeat(3000) }), value)).status, 413);
  assert.equal((await handle(new Request('http://local'), value)).status, 405);
  assert.equal((await handle(post({ query: 'cola' }), { ...value, apiKey: '' })).status, 503);
  assert.equal(calls.length + anonymous.calls.length, 0);
});

test('USDA failures map to safe errors and logs never contain the search text or key', async () => {
  for (const [status, expected] of [[429, 429], [403, 502], [500, 502]] as const) {
    const { value, logs } = deps({ fetch: (async () => new Response('secret-key cola', { status })) as typeof fetch });
    const response = await handle(post({ query: 'cola' }), value);
    assert.equal(response.status, expected);
    assert.doesNotMatch(JSON.stringify(logs) + await response.text(), /cola|secret-key/);
  }
  const down = deps({ fetch: (async () => { throw new TypeError('cola secret-key'); }) as typeof fetch });
  assert.equal((await handle(post({ query: 'cola' }), down.value)).status, 502);
  assert.doesNotMatch(JSON.stringify(down.logs), /cola|secret-key/);
});
