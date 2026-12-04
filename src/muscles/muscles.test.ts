import test from 'node:test';
import assert from 'node:assert/strict';
import { SEEDED_EXERCISES } from '../data/exercises';
import { addDays, localDay, previousRange, resolvePeriod, weekStart } from './dates';
import { computeMuscleAnalytics } from './engine';
import { CURATED_EXERCISE_IDS, createMapper, defaultMapper } from './mapping';
import { CompletedSet, MUSCLES } from './types';

const ex = (name: string) => SEEDED_EXERCISES.find(e => e.name === name)!;
const set = (name: string, performedAt: string, rir?: number | null, i = Math.random()): CompletedSet => { const e = ex(name); return { setId: `${name}-${performedAt}-${i}`, exerciseId: e.id, exerciseName: e.name, muscleGroup: e.muscleGroup, performedAt, rir }; };
const TZ = 'America/Los_Angeles';
const week = { start: '2026-11-23', end: '2026-11-29' };
const run = (sets: CompletedSet[], range = week, tz = TZ) => computeMuscleAnalytics(sets, defaultMapper, range, tz);

test('every curated mapping targets known muscles and has primaries', () => {
  for (const e of SEEDED_EXERCISES) {
    const r = defaultMapper.resolve({ id: e.id, name: e.name, muscleGroup: e.muscleGroup });
    if (r.status === 'mapped') { assert.ok(r.contributions.some(c => c.role === 'primary'), e.name); for (const c of r.contributions) assert.ok(MUSCLES.includes(c.muscle)); }
  }
  assert.ok(CURATED_EXERCISE_IDS.size >= 65);
});

test('compound attribution: bench = chest direct, front delt + triceps indirect', () => {
  const a = run([set('Barbell Bench Press', '2026-11-24T18:00:00Z'), set('Barbell Bench Press', '2026-11-24T18:05:00Z', null, 2)]);
  assert.deepEqual([a.muscles.chest.direct, a.muscles.chest.indirect, a.muscles.chest.equivalent], [2, 0, 2]);
  assert.deepEqual([a.muscles.triceps.direct, a.muscles.triceps.indirect], [0, 1]);
  assert.equal(a.muscles.delt_front.indirect, 1);
  assert.equal(a.muscles.quads.equivalent, 0);
});

test('secondary weights are configurable', () => {
  const m = createMapper({ primary: 1, secondary: 0.25 });
  const a = computeMuscleAnalytics([set('Barbell Bench Press', '2026-11-24T18:00:00Z')], m, week, TZ);
  assert.equal(a.muscles.triceps.indirect, 0.25);
});

test('frequency counts distinct local days once', () => {
  const a = run([set('Barbell Bench Press', '2026-11-24T18:00:00Z'), set('Dip', '2026-11-24T19:00:00Z'), set('Push-Up', '2026-11-26T18:00:00Z')]);
  assert.equal(a.muscles.chest.frequencyDays, 2);
  assert.equal(a.muscles.chest.totalSets, 3);
  assert.equal(a.muscles.triceps.frequencyDays, 2);
});

test('RIR: missing -> null; partial -> mean over recorded sets only', () => {
  assert.equal(run([set('Lateral Raise', '2026-11-24T18:00:00Z')]).muscles.delt_lateral.avgRir, null);
  const a = run([set('Lateral Raise', '2026-11-24T18:00:00Z', 1), set('Lateral Raise', '2026-11-24T18:03:00Z', null), set('Lateral Raise', '2026-11-24T18:06:00Z', 3)]);
  assert.equal(a.muscles.delt_lateral.avgRir, 2);
  assert.equal(a.muscles.delt_lateral.rirSets, 2);
  assert.equal(a.muscles.delt_lateral.totalSets, 3);
});

test('empty history yields zeros and zero-filled daily series', () => {
  const a = run([]);
  for (const m of MUSCLES) { assert.equal(a.muscles[m].equivalent, 0); assert.equal(a.muscles[m].frequencyDays, 0); assert.equal(a.muscles[m].daily.length, 7); }
  assert.equal(a.totalSets, 0); assert.deepEqual(a.unmapped, []);
});

test('unmapped exercises are reported, not attributed; custom uses inferred group', () => {
  const a = run([set('Burpee', '2026-11-24T18:00:00Z'), set('Burpee', '2026-11-24T18:02:00Z')]);
  assert.deepEqual(a.unmapped.map(u => [u.name, u.sets]), [['Burpee', 2]]);
  for (const m of MUSCLES) assert.equal(a.muscles[m].equivalent, 0);
  const custom: CompletedSet = { setId: 'c1', exerciseId: 'custom-1', exerciseName: 'Cable Pec Press', muscleGroup: 'Chest', performedAt: '2026-11-25T18:00:00Z' };
  const b = run([custom]);
  assert.equal(b.muscles.chest.direct, 1);
  assert.equal(b.muscles.chest.exercises[0].inferred, true);
  const none = run([{ ...custom, muscleGroup: 'Weird' }]);
  assert.equal(none.unmapped.length, 1);
});

test('timezone: a late-evening set belongs to the local day, and range edges are inclusive', () => {
  // 2026-11-30T03:30Z is Nov 29 7:30pm in LA (in range) but Nov 30 in UTC (out of range).
  const late = set('Crunch', '2026-11-30T03:30:00Z');
  assert.equal(localDay(late.performedAt, TZ), '2026-11-29');
  assert.equal(run([late]).muscles.abs.direct, 1);
  assert.equal(run([late], week, 'UTC').muscles.abs.direct, 0);
  // Monday 00:00 local start is included, 1 minute before is not.
  assert.equal(run([set('Crunch', '2026-11-23T08:00:00Z')]).muscles.abs.direct, 1);
  assert.equal(run([set('Crunch', '2026-11-23T07:59:00Z')]).muscles.abs.direct, 0);
});

test('weeks: Monday start, DST-safe, previous range, periods', () => {
  assert.equal(weekStart('2026-11-29'), '2026-11-23'); // Sunday belongs to the Mon-start week
  assert.equal(weekStart('2026-11-29', 0), '2026-11-29');
  assert.equal(addDays('2026-11-01', 1), '2026-11-02'); // DST fall-back day in US
  const now = '2026-12-04T20:00:00Z'; // Friday
  assert.deepEqual(resolvePeriod('this_week', now, TZ), { start: '2026-11-30', end: '2026-12-04' });
  assert.deepEqual(resolvePeriod('last_week', now, TZ), week);
  assert.deepEqual(resolvePeriod('last_4_weeks', now, TZ), { start: '2026-11-02', end: '2026-11-29' });
  assert.deepEqual(previousRange(week), { start: '2026-11-16', end: '2026-11-22' });
  assert.throws(() => resolvePeriod('custom', now, TZ, { custom: { start: '2026-02-30', end: '2026-03-01' } }));
  // Sunday 11pm in LA is still Sunday even though UTC is already Monday.
  assert.deepEqual(resolvePeriod('this_week', '2026-12-07T06:00:00Z', TZ), { start: '2026-11-30', end: '2026-12-06' });
});

test('exercise breakdown and daily distribution', () => {
  const a = run([set('Barbell Bench Press', '2026-11-24T18:00:00Z'), set('Close-Grip Bench Press', '2026-11-26T18:00:00Z')]);
  const t = a.muscles.triceps;
  assert.equal(t.equivalent, 1.5);
  assert.deepEqual(t.exercises.map(e => [e.name, e.direct, e.indirect]), [['Close-Grip Bench Press', 1, 0], ['Barbell Bench Press', 0, 0.5]]);
  assert.deepEqual(t.daily.filter(d => d.sets).map(d => [d.day, d.sets]), [['2026-11-24', 0.5], ['2026-11-26', 1]]);
});

test('name fallback resolves history IDs missing from the catalog', () => {
  const r = defaultMapper.resolve({ id: 'not-in-catalog', name: '  back  SQUAT ', muscleGroup: '' });
  assert.equal(r.status, 'mapped'); if (r.status === 'mapped') assert.equal(r.source, 'curated');
});

test('real history Nov 23-29: hand-computed totals', async () => {
  const { NOV_23_29_SETS } = await import('./fixtures/nov23to29');
  assert.equal(NOV_23_29_SETS.length, 63);
  for (const tz of ['America/Los_Angeles', 'America/New_York']) {
    const a = run(NOV_23_29_SETS, week, tz);
    assert.equal(a.totalSets, 63, tz);
    assert.deepEqual(a.unmapped, [], tz);
    const g = (m: keyof typeof a.muscles) => [a.muscles[m].direct, a.muscles[m].indirect, a.muscles[m].frequencyDays];
    assert.deepEqual(g('chest'), [6, 0, 2]);
    assert.deepEqual(g('triceps'), [3, 4.5, 2]);
    assert.deepEqual(g('quads'), [11, 1.5, 2]);
    assert.deepEqual(g('hamstrings'), [11, 5.5, 2]);
    assert.deepEqual(g('calves'), [5, 0, 2]);
    assert.deepEqual(g('lats'), [9, 1.5, 3]);
    for (const m of MUSCLES) assert.equal(a.muscles[m].avgRir, null);
  }
});
