import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMuscleAnalytics } from './engine';
import { defaultMapper } from './mapping';
import { buildHeatmapModel, buildMuscleDetail } from './model';
import { bandLevel, buildScale, metricValue } from './scales';
import { NOV_23_29_SETS } from './fixtures/nov23to29';
import { toCompletedSets } from './history';
import { MUSCLES } from './types';
import { WorkoutSession } from '../types';

const week = { start: '2026-11-23', end: '2026-11-29' };
const analytics = (sets = NOV_23_29_SETS, range = week) => computeMuscleAnalytics(sets, defaultMapper, range, 'America/Los_Angeles');

test('volume bands: boundaries match the spec', () => {
  const lv = (v: number) => bandLevel('volume', v);
  assert.deepEqual([0, 0.5, 4.5, 5, 9.5, 10, 15.5, 16, 40].map(lv), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
});
test('frequency and intensity bands; missing RIR is level 0 and never a number', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 6].map(v => bandLevel('frequency', v)), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual([null, 4, 3, 2.5, 2, 1, 0.5, 0].map(v => bandLevel('intensity', v)), [0, 1, 1, 2, 2, 3, 4, 4]);
});
test('lower RIR means higher effort (higher level)', () => { assert.ok(bandLevel('intensity', 0) > bandLevel('intensity', 3)); });

test('heatmap color and displayed metric come from the same value (every muscle, every mode)', () => {
  const a = analytics();
  for (const scheme of ['light', 'dark'] as const) for (const mode of ['volume', 'frequency', 'intensity'] as const) {
    const model = buildHeatmapModel(a, mode, scheme); const scale = buildScale(mode, scheme);
    for (const m of MUSCLES) {
      const r = model.regions[m]; const level = bandLevel(mode, metricValue(mode, a.muscles[m], week));
      assert.equal(r.level, level);
      assert.equal(r.color, level === 0 ? scale.none.color : scale.bands[level - 1].color);
      if (mode === 'volume') assert.equal(r.display, `${Math.round(a.muscles[m].equivalent * 10) / 10} sets`);
    }
  }
});
test('real week: expected volume bands', () => {
  const v = buildHeatmapModel(analytics(), 'volume', 'light');
  // chest 6 -> 5-9; triceps 7.5 -> 5-9; quads 12.5 -> 10-15; hamstrings 16.5 -> 16+; calves 5 -> 5-9
  assert.deepEqual([v.regions.chest.level, v.regions.triceps.level, v.regions.quads.level, v.regions.hamstrings.level, v.regions.calves.level], [2, 2, 3, 4, 2]);
  assert.equal(v.regions.hamstrings.display, '16.5 sets');
  assert.equal(v.regions.obliques.level, 1); // 1.5 indirect from hanging knee raise (3 sets x 0.5)
});
test('empty history and intensity without RIR', () => {
  const e = buildHeatmapModel(analytics([]), 'volume', 'dark');
  assert.equal(e.isEmpty, true); for (const m of MUSCLES) assert.equal(e.regions[m].level, 0);
  const i = buildHeatmapModel(analytics(), 'intensity', 'dark');
  for (const m of MUSCLES) { assert.equal(i.regions[m].level, 0); assert.equal(i.regions[m].display, 'Insufficient data'); }
});
test('multi-week volume uses weekly average for bands', () => {
  const four = { start: '2026-11-02', end: '2026-11-29' };
  const a = analytics(NOV_23_29_SETS, four);
  assert.equal(a.muscles.quads.equivalent, 12.5);
  assert.equal(bandLevel('volume', metricValue('volume', a.muscles.quads, four)), 1); // 12.5 / 4 weeks = 3.1/week
});
test('detail: comparison against previous period and RIR text', () => {
  const prev = analytics([], { start: '2026-11-16', end: '2026-11-22' });
  const d = buildMuscleDetail(analytics(), prev, 'chest');
  assert.equal(d.comparison[0].delta, 6); assert.match(d.comparison[0].text, /\+6/);
  assert.equal(d.rirText, 'Insufficient data');
  assert.equal(buildMuscleDetail(analytics(), null, 'chest').comparison.length, 0);
});
test('toCompletedSets ignores active sessions and incomplete sets', () => {
  const mk = (status: 'active' | 'completed', done: boolean): WorkoutSession => ({ id: 's', ownerId: null, routineId: null, name: 'x', status, startedAt: '2026-11-23T10:00:00Z', endedAt: status === 'completed' ? '2026-11-23T11:00:00Z' : null, updatedAt: '', exercises: [{ id: 'we', sessionId: 's', exerciseId: 'e', exerciseName: 'Crunch', exerciseType: 'bodyweight', sortOrder: 0, sets: [{ id: 'x', workoutExerciseId: 'we', setNumber: 1, weight: null, reps: 10, unit: 'lb', completedAt: done ? '2026-11-23T10:30:00Z' : null, updatedAt: '' }] }] });
  assert.equal(toCompletedSets([mk('active', true), mk('completed', false)], []).length, 0);
  const ok = toCompletedSets([mk('completed', true)], [{ id: 'e', muscleGroup: 'Core' }]);
  assert.deepEqual([ok.length, ok[0].performedAt, ok[0].muscleGroup], [1, '2026-11-23T11:00:00Z', 'Core']);
});

import { distributionBars } from './model';
test('distribution bars: daily up to 31 days, weekly beyond', () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, sets: 1 }));
  assert.equal(distributionBars(mk(28)).length, 28);
  const long = Array.from({ length: 70 }, (_, i) => ({ day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), sets: 0.5 }));
  const bars = distributionBars(long); assert.equal(bars.length, 10); assert.equal(bars[0].sets, 3.5);
});
