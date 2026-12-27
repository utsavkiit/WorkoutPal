import test from 'node:test';
import assert from 'node:assert/strict';
import { dayLabel, escapeLike, formatKcal, formatMacro, formatQuantity, isDayKey, localDayKey, parseNumberField, quantityToServings, scaleMacros, searchKey, searchTokens, shiftDay, totalMacros, usdaFoodId, validateCustomFood } from './food';

const banana = { calories: 200.3, proteinG: 2.5, carbsG: 51.4, fatG: 0.7 };

test('scaleMacros multiplies a serving and rounds to one decimal', () => {
  assert.deepEqual(scaleMacros(banana, 1), banana);
  assert.deepEqual(scaleMacros(banana, 0.5), { calories: 100.2, proteinG: 1.3, carbsG: 25.7, fatG: 0.4 });
  assert.deepEqual(scaleMacros(banana, 3), { calories: 600.9, proteinG: 7.5, carbsG: 154.2, fatG: 2.1 });
});

test('totalMacros sums live entries and ignores deleted ones', () => {
  const total = totalMacros([
    { calories: 100.1, proteinG: 1, carbsG: 2, fatG: 3 },
    { calories: 50.2, proteinG: 4, carbsG: 5, fatG: 6, deletedAt: null },
    { calories: 999, proteinG: 99, carbsG: 99, fatG: 99, deletedAt: '2026-12-24T00:00:00.000Z' },
  ]);
  assert.deepEqual(total, { calories: 150.3, proteinG: 5, carbsG: 7, fatG: 9 });
  assert.deepEqual(totalMacros([]), { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
});

test('quantityToServings converts grams using the serving weight and rejects bad input', () => {
  assert.equal(quantityToServings('2', 'servings', null), 2);
  assert.equal(quantityToServings('1,5', 'servings', null), 1.5);
  assert.equal(quantityToServings('150', 'grams', 100), 1.5);
  assert.equal(quantityToServings(75, 'grams', 50), 1.5);
  assert.equal(quantityToServings('150', 'grams', null), null, 'grams need a serving weight');
  for (const bad of ['', 'abc', '0', '-1', 'NaN', '1001']) assert.equal(quantityToServings(bad, 'servings', 10), null, bad);
  assert.equal(quantityToServings('100100', 'grams', 100), null, 'over the max servings');
  assert.equal(quantityToServings('100000', 'grams', 100), 1000, 'the cap itself is allowed');
});

test('formatters trim noise', () => {
  assert.equal(formatQuantity(1.5), '1.5');
  assert.equal(formatQuantity(0.3333), '0.33');
  assert.equal(formatQuantity(2), '2');
  assert.equal(formatMacro(12), '12');
  assert.equal(formatMacro(12.04), '12');
  assert.equal(formatMacro(12.5), '12.5');
  assert.equal(formatKcal(200.3), '200');
  assert.equal(formatKcal(400.6), '401');
  assert.equal(formatKcal(0), '0');
});

test('validateCustomFood trims, normalizes and enforces bounds', () => {
  const ok = validateCustomFood({ name: '  Protein   bar ', servingLabel: ' 1 bar ', servingGrams: 60, calories: 210.04, proteinG: 20, carbsG: 22, fatG: 7 });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.value, { name: 'Protein bar', servingLabel: '1 bar', servingGrams: 60, calories: 210, proteinG: 20, carbsG: 22, fatG: 7, micros: {} });
  const noWeight = validateCustomFood({ name: 'Soup', servingLabel: '1 bowl', calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  assert.equal(noWeight.ok, true, 'zero-calorie foods and a missing weight are allowed');
  if (noWeight.ok) assert.equal(noWeight.value.servingGrams, null);

  const bad = validateCustomFood({ name: ' ', servingLabel: '', servingGrams: -1, calories: -5, proteinG: NaN, carbsG: 1001, fatG: Infinity });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.errors.length, 7);
  const tooBig = validateCustomFood({ name: 'x', servingLabel: 'y', calories: 5001, proteinG: 0, carbsG: 0, fatG: 0 });
  assert.equal(tooBig.ok, false);
});

test('parseNumberField treats blank as zero and accepts a decimal comma', () => {
  assert.equal(parseNumberField(''), 0);
  assert.equal(parseNumberField(' 12,5 '), 12.5);
  assert.ok(Number.isNaN(parseNumberField('abc')));
});

test('usdaFoodId is a stable, valid UUID', () => {
  assert.equal(usdaFoodId(173944), 'f00d0000-0000-4000-8000-000000173944');
  assert.match(usdaFoodId(1), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('day helpers use local calendar days across month and year boundaries', () => {
  assert.equal(localDayKey(new Date(2026, 11, 24, 23, 59)), '2026-12-24');
  assert.equal(localDayKey(new Date(2026, 0, 1, 0, 1)), '2026-01-01');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDay('2028-03-01', -1), '2028-02-29');
  assert.equal(isDayKey('2026-02-30'), false);
  assert.equal(isDayKey('2026-2-3'), false);
  assert.equal(isDayKey('2026-12-24'), true);
  assert.equal(dayLabel('2026-12-24', '2026-12-24'), 'Today');
  assert.equal(dayLabel('2026-12-23', '2026-12-24'), 'Yesterday');
  assert.equal(dayLabel('2026-12-25', '2026-12-24'), 'Tomorrow');
});

test('search keys fold accents, punctuation and case; LIKE wildcards are escaped', () => {
  assert.equal(searchKey('Jalapeño Peppers, raw'), 'jalapeno peppers raw');
  assert.deepEqual(searchTokens('  Chicken,  BREAST '), ['chicken', 'breast']);
  assert.equal(searchTokens('a b c d e f g h').length, 6);
  assert.equal(escapeLike('50%_off\\'), '50\\%\\_off\\\\');
});
