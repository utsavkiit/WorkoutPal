import test from 'node:test';
import assert from 'node:assert/strict';
import { RegimenDetails, RegimenVersion, cleanRegimen, formatRegimen, isDueOn, nutrientFromDose, regimenErrors, regimenHistory, regimenOn, supplementMacros, supplementMicros } from './regimen';

const details = (over: Partial<RegimenDetails> = {}): RegimenDetails => ({ kind: 'supplement', name: 'Vitamin D', doseAmount: 1, doseUnit: 'softgel', frequency: 'daily', timesPerDay: 1, weekdays: [], intervalDays: null, note: null, nutrients: { vitaminDMcg: 25 }, macros: {}, ...over });
let n = 0;
const version = (over: Partial<RegimenVersion> = {}): RegimenVersion => ({ ...details(), id: `v${++n}`, itemId: 'd', intervalFrom: null, active: true, validFrom: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z', ...over });

test('a later version applies from its day on, and stopping ends the item', () => {
  const versions = [version({ validFrom: '2026-12-20', active: false }), version(), version({ validFrom: '2026-12-10', timesPerDay: 2 })];
  assert.deepEqual(regimenOn(versions, '2026-11-30'), []);
  assert.deepEqual(['2026-12-09', '2026-12-10', '2026-12-20'].map(day => supplementMicros(versions, day)), [{ vitaminDMcg: 25 }, { vitaminDMcg: 50 }, {}]);
  assert.deepEqual(regimenHistory(versions, 'd').map(v => [v.validFrom, v.validTo, v.active]), [['2026-12-20', null, false], ['2026-12-10', '2026-12-20', true], ['2026-12-01', '2026-12-10', true]]);
  const sameDay = [version(), version({ doseAmount: 2, createdAt: '2026-12-01T01:00:00.000Z' })];
  assert.deepEqual(regimenHistory(sameDay, 'd').map(v => v.doseAmount), [2], 'a version replaced the day it began never applied');
});

test('schedules decide which days count', () => {
  const weekdays = version({ frequency: 'weekdays', weekdays: [1, 5] });
  assert.deepEqual(['2026-12-25', '2026-12-26', '2026-12-28'].map(day => isDueOn(weekdays, day)), [true, false, true]);
  const interval = version({ frequency: 'interval', intervalDays: 3, intervalFrom: '2026-12-30', validFrom: '2026-12-30' });
  assert.deepEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-02'].map(day => isDueOn(interval, day)), [false, true, false, true]);
  assert.equal(isDueOn(version({ frequency: 'as_needed' }), '2026-12-25'), false, 'as-needed is never assumed taken');
  assert.deepEqual(supplementMicros([version({ kind: 'medication' })], '2026-12-25'), {});
});

test('calories and macros count on scheduled days, for supplements only', () => {
  const macros = { calories: 120, proteinG: 24 };
  const versions = [version({ itemId: 'whey', macros, timesPerDay: 2, frequency: 'weekdays', weekdays: [5] }), version({ itemId: 'pill', kind: 'medication', macros })];
  assert.deepEqual(supplementMacros(versions, '2026-12-25'), { calories: 240, proteinG: 48, carbsG: 0, fatG: 0 });
  assert.deepEqual(supplementMacros(versions, '2026-12-26'), { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  assert.equal(regimenErrors(details({ macros: { calories: -1, proteinG: NaN } })).length, 2);
  assert.deepEqual(cleanRegimen(details({ kind: 'medication', macros })).macros, {});
});

test('descriptions read naturally', () => {
  const line = (over: Partial<RegimenDetails>) => formatRegimen(details(over));
  assert.equal(line({ doseAmount: 5, doseUnit: 'g' }), '5 g, every day');
  assert.equal(line({ doseAmount: 2, doseUnit: 'capsule', timesPerDay: 2 }), '2 capsules, twice a day');
  assert.equal(line({ frequency: 'weekdays', weekdays: [1, 3], timesPerDay: 3 }), '1 softgel, 3 times a day, Mon, Wed');
  assert.equal(line({ frequency: 'interval', intervalDays: 2 }), '1 softgel, every other day');
  assert.equal(line({ frequency: 'as_needed' }), '1 softgel, as needed');
});

test('validation and cleaning follow the chosen type and frequency', () => {
  assert.deepEqual(regimenErrors(details()), []);
  assert.equal(regimenErrors(details({ name: ' ', doseAmount: 0, timesPerDay: 1.5 })).length, 3);
  assert.equal(regimenErrors(details({ frequency: 'weekdays' })).length, 1);
  assert.equal(regimenErrors(details({ frequency: 'interval', intervalDays: 1 })).length, 1);
  assert.deepEqual(regimenErrors(details({ frequency: 'as_needed', timesPerDay: NaN })), []);
  assert.equal(regimenErrors(details({ nutrients: { vitaminDMcg: NaN } })).length, 1);
  const cleaned = cleanRegimen(details({ kind: 'medication', name: ' X ', weekdays: [3], intervalDays: 4, note: ' ' }));
  assert.deepEqual([cleaned.name, cleaned.weekdays, cleaned.intervalDays, cleaned.note, cleaned.nutrients], ['X', [], null, null, {}]);
});

test('a dose converts only when the name is one tracked vitamin or mineral', () => {
  const read = (name: string, doseAmount: number, doseUnit: string) => { const found = nutrientFromDose({ name, doseAmount, doseUnit }); return found && [found.nutrient.key, found.amount]; };
  assert.deepEqual(read('Vitamin D3', 2000, 'IU'), ['vitaminDMcg', 50]);
  assert.deepEqual(read('Magnesium glycinate', 0.2, 'g'), ['magnesiumMg', 200]);
  assert.deepEqual(read('Vitamin B12', 1, 'mg'), ['vitaminB12Mcg', 1000]);
  for (const none of [read('Calcium and zinc', 5, 'mg'), read('Vitamin A', 5000, 'IU'), read('Zinc', 1, 'tablet'), read('Creatine', 5, 'g'), read('Zinc', NaN, 'mg')]) assert.equal(none, null);
});
