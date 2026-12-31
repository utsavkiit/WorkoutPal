import test from 'node:test';
import assert from 'node:assert/strict';
import { findMove } from '../mobility/catalog';
import { plannedMoveError } from '../mobility/model';
import { MUSCLE_GROUPS, SEEDED_EXERCISES } from '../data/exercises';
import { markMove, recommendMoves, withTicks } from './warmUp';

const lift = (name: string) => SEEDED_EXERCISES.find((exercise) => exercise.name === name)!;
const ids = (moves: { moveId: string }[]) => moves.map((move) => move.moveId);
const AT = '2026-12-29T15:00:00.000Z';

test('every muscle group gets drills before lifting and held stretches after', () => {
  for (const muscleGroup of [...MUSCLE_GROUPS.slice(1), 'Neck']) {
    const { warmUp, coolDown } = recommendMoves([{ name: 'Any', muscleGroup }]);
    assert.ok(warmUp.length >= 2 && coolDown.length >= 1, muscleGroup);
    for (const move of [...warmUp, ...coolDown]) assert.equal(plannedMoveError(move), null, move.moveId);
    assert.ok(warmUp.every((move) => findMove(move.moveId)!.kind === 'reps') && coolDown.every((move) => findMove(move.moveId)!.kind === 'hold'), muscleGroup);
  }
});

test('the list follows the workout: legs, pressing and a mixed day differ', () => {
  const legs = recommendMoves([lift('Back Squat'), lift('Leg Curl'), lift('Calf Raise')]);
  assert.deepEqual(ids(legs.warmUp), ['march-in-place', 'bodyweight-squats', 'leg-swings', 'ankle-rocks']);
  assert.deepEqual(ids(legs.coolDown), ['standing-quad-stretch', 'seated-forward-fold', 'calf-stretch', 'hip-flexor-stretch']);
  const push = recommendMoves([lift('Barbell Bench Press'), lift('Overhead Press'), lift('Triceps Pushdown')]);
  assert.deepEqual(ids(push.warmUp), ['march-in-place', 'arm-circles', 'wall-slides', 'upper-back-rotation']);
  assert.deepEqual(ids(push.coolDown), ['chest-stretch', 'cross-body-shoulder-stretch', 'overhead-triceps-stretch']);
  assert.ok(ids(recommendMoves([lift('Deadlift')]).warmUp).includes('leg-swings'), 'a deadlift warms up the hips, not only the back');
  assert.deepEqual(recommendMoves([]).warmUp, [], 'nothing to match before the first exercise');
});

test("a plan day's own list wins, and one the app cannot show falls back", () => {
  const warmUp = [{ moveId: 'cat-cow', sets: 2, reps: 8 }];
  const coached = recommendMoves([lift('Back Squat')], { warmUp });
  assert.deepEqual([coached.warmUp, coached.planned], [warmUp, { warmUp: true, coolDown: false }]);
  assert.ok(coached.coolDown.length);
  for (const bad of [[], 'cat-cow', [null], [{ moveId: 'future-move', sets: 1, reps: 5 }], [{ moveId: 'cat-cow', sets: 1, seconds: 30 }], [warmUp[0], warmUp[0]], Array(9).fill(warmUp[0])]) {
    const { planned, warmUp: picked } = recommendMoves([lift('Back Squat')], { warmUp: bad as never });
    assert.equal(planned.warmUp, false); assert.equal(picked[0].moveId, 'march-in-place');
  }
});

test('a ticked move survives a change of exercises, and unticking removes it', () => {
  const push = recommendMoves([lift('Barbell Bench Press')]);
  let ticks = markMove(null, 'warmUp', push.warmUp[1], AT);
  ticks = markMove(ticks, 'coolDown', push.coolDown[0], AT);
  const legs = withTicks(recommendMoves([lift('Back Squat')]), ticks);
  assert.deepEqual(legs.warmUp.map((move) => [move.moveId, !!move.completedAt]), [['arm-circles', true], ['march-in-place', false], ['bodyweight-squats', false], ['leg-swings', false], ['ankle-rocks', false]]);
  assert.equal(legs.coolDown[0].completedAt, AT);
  ticks = markMove(ticks, 'warmUp', push.warmUp[1], null);
  assert.deepEqual(ticks.warmUp, []);
  assert.equal(ticks.coolDown.length, 1);
});
