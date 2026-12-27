import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MICRONUTRIENTS, MICRO_COLUMNS, cleanMicros, formatMicro, formatShare, microColumnValues, microErrors, microSources, microsFromColumns, microsFromFdc, microsFromTuple, scaleMicros, totalMicros } from './micros';

const nutrient = (key: string) => MICRONUTRIENTS.find(n => n.key === key)!;

test('every tracked nutrient has a column on both Supabase tables', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261227044519_food_micronutrients.sql', import.meta.url), 'utf8');
  const blocks = sql.split('alter table ').slice(1);
  assert.deepEqual(blocks.map(b => b.split('\n')[0]), ['public.foods', 'public.food_log_entries']);
  for (const block of blocks) assert.deepEqual([...block.matchAll(/add column (\w+) double precision/g)].map(m => m[1]), MICRO_COLUMNS);
  assert.equal(new Set(MICRO_COLUMNS).size, MICRONUTRIENTS.length);
});

test('FoodData Central amounts map to our nutrients and units', () => {
  const fdc = (entries: [number, number][]) => microsFromFdc(new Map(entries));
  assert.deepEqual(fdc([]), {});
  assert.deepEqual(fdc([[1093, 0]]), { sodiumMg: 0 }, 'a reported zero is kept');
  assert.deepEqual(fdc([[1110, 400]]), { vitaminDMcg: 10 }, 'IU of vitamin D convert exactly');
  assert.deepEqual(fdc([[1110, 400], [1114, 9.9]]), { vitaminDMcg: 9.9 }, 'micrograms win');
  assert.deepEqual(fdc([[1104, 5000]]), {}, 'IU of vitamin A are ambiguous, so unknown');
  assert.deepEqual(fdc([[1270, 0.3], [1278, 0.4], [1272, 1]]), { omega3G: 1.7 }, 'ALA, EPA and DHA add up');
  assert.deepEqual(fdc([[1404, 0.2], [1270, 0.3]]), { omega3G: 0.2 }, 'the exact ALA isomer is not double counted');
  assert.deepEqual(fdc([[1177, 50], [1190, 80]]), { folateMcg: 80 });
});

test('scaling, columns and tuples keep unknown apart from zero', () => {
  const micros = { fiberG: 2.5, sodiumMg: 0, vitaminB12Mcg: 1.234 };
  assert.deepEqual(scaleMicros(micros, 2), { fiberG: 5, sodiumMg: 0, vitaminB12Mcg: 2.468 });
  const values = microColumnValues(micros);
  assert.equal(values.length, MICRONUTRIENTS.length);
  assert.equal(values.filter(v => v === null).length, MICRONUTRIENTS.length - 3);
  assert.deepEqual(microsFromTuple(values), micros);
  assert.deepEqual(microsFromTuple([]), {});
  assert.deepEqual(microsFromColumns({ fiber_g: 2.5, sodium_mg: 0, vitamin_b12_mcg: 1.234, iron_mg: null, name: 'x' }), micros);
  assert.deepEqual(cleanMicros({ fiberG: '3', ironMg: NaN, zincMg: -1, calciumMg: 10, other: 1 }), { calciumMg: 10 });
  assert.deepEqual(cleanMicros(null), {});
});

test('day totals say how many foods they come from', () => {
  const totals = totalMicros([
    { micros: { fiberG: 3, ironMg: 1 } }, { micros: { fiberG: 4 }, deletedAt: null }, { micros: {} },
    { micros: { fiberG: 100, zincMg: 5 }, deletedAt: '2026-12-24T00:00:00.000Z' },
  ]);
  assert.deepEqual(totals.map(t => [t.nutrient.key, t.amount, t.known, t.of]), [['fiberG', 7, 2, 3], ['ironMg', 1, 1, 3]]);
  assert.deepEqual(totalMicros([]), []);
  const [zinc] = totalMicros([{ micros: { zincMg: 2 } }, { micros: {} }], { zincMg: 15 });
  assert.deepEqual([zinc.amount, zinc.known, zinc.of, zinc.supplements], [17, 1, 2, 15], 'supplements add to the total without counting as a food');
  assert.equal(totalMicros([], { zincMg: 15 }).length, 1);
});

test('formatting and limits', () => {
  assert.deepEqual([0, 0.044, 2.44, 99.96, 1840.4].map(formatMicro), ['0', '0.04', '2.4', '100', '1840']);
  assert.deepEqual(microErrors({ fiberG: 5 }), []);
  assert.equal(microErrors({ fiberG: -1, sodiumMg: NaN, vitaminDMcg: 60000 }).length, 3);
});

test('a nutrient lists the foods it came from, largest first, and names the foods without data', () => {
  const food = (foodId: string, micros: object, deletedAt: string | null = null) => ({ foodId, foodName: `Food ${foodId}`, micros, deletedAt });
  const entries = [food('a', { ironMg: 1 }), food('b', { ironMg: 4 }), food('a', { ironMg: 1.5 }), food('c', { ironMg: 0 }), food('d', {}), food('d', {}), food('e', { ironMg: 9 }, 'deleted')];
  const { foods, unknown } = microSources(entries, 'ironMg');
  assert.deepEqual(foods.map(f => [f.name, f.amount]), [['Food b', 4], ['Food a', 2.5]], 'repeat logs are combined; zero and deleted are left out');
  assert.deepEqual(unknown, ['Food d']);
  const [iron] = totalMicros(entries);
  assert.equal(foods.reduce((sum, f) => sum + f.amount, 0), iron.amount, 'the rows add up to the total shown');
  assert.deepEqual(microSources([], 'ironMg'), { foods: [], unknown: [] });
  assert.deepEqual([formatShare(4, 6.5), formatShare(0.01, 6.5), formatShare(0, 0)], ['62%', '<1%', '0%']);
});
