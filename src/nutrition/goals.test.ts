import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GOAL_METRICS, NutritionGoalsInput, goalErrors, goalProgress, goalsFromTargets, macroCalories, microTarget, targetsFromGoals } from './goals';
import { MICRONUTRIENTS } from './micros';

const input = (over: Partial<NutritionGoalsInput> = {}): NutritionGoalsInput => ({ calories: 2200, proteinG: 160, carbsG: 220, fatG: 70, micros: { fiberG: 35 }, ...over });

test('goals must be positive and believable, and every one is optional', () => {
  assert.deepEqual(goalErrors(input()), []);
  assert.deepEqual(goalErrors({ calories: null, proteinG: null, carbsG: null, fatG: null, micros: {} }), []);
  assert.match(goalErrors(input({ calories: 0 }))[0], /Calories must be more than 0/);
  assert.match(goalErrors(input({ proteinG: NaN }))[0], /Protein/);
  assert.match(goalErrors(input({ fatG: 2001 }))[0], /at most 2000 g/);
  assert.match(goalErrors(input({ micros: { sodiumMg: 0 } }))[0], /Sodium must be more than 0/);
  assert.match(goalErrors(input({ micros: { ironMg: NaN } }))[0], /Iron/);
});

test('goals convert to stored metrics and back', () => {
  assert.deepEqual(goalsFromTargets(targetsFromGoals(input())), input());
  assert.deepEqual([...targetsFromGoals(input()).keys()], GOAL_METRICS.map(m => m.metric), 'every goal has a metric and unit');
  assert.equal(goalsFromTargets(new Map([['calories', null]])), null, 'an ended goal is no goal');
  assert.equal(goalsFromTargets(new Map([['from_a_newer_app', 5]])), null);
});

test('bars stop at the goal and report going over', () => {
  assert.deepEqual(goalProgress(550, 2200), { fill: 0.25, percent: 25, over: false });
  assert.deepEqual(goalProgress(2200, 2200), { fill: 1, percent: 100, over: false });
  assert.deepEqual(goalProgress(3300, 2200), { fill: 1, percent: 150, over: true });
});

test('a nutrient is measured against the personal goal first, then the FDA Daily Value', () => {
  const find = (key: string) => MICRONUTRIENTS.find(n => n.key === key)!;
  assert.equal(microTarget(find('fiberG'), { fiberG: 35 }), 35);
  assert.equal(microTarget(find('fiberG'), {}), 28);
  assert.equal(microTarget(find('omega3G')), null);
  assert.equal(microTarget(find('omega3G'), { omega3G: 1.6 }), 1.6);
});

test('macro goals add up to calories only when all three are set', () => {
  assert.equal(macroCalories(input()), 2150);
  assert.equal(macroCalories(input({ fatG: null })), null);
});

test('goals are append-only in Supabase', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261227133317_user_goals.sql', import.meta.url), 'utf8');
  assert.match(sql, /grant select, insert on public\.user_goals to authenticated/);
  assert.doesNotMatch(sql, /for (update|delete|all) to/);
  assert.match(sql, /security_invoker = true/);
});
