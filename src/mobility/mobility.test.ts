import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOBILITY_MOVES } from './catalog';
import { MobilityPlan, doseLabel, isCompletedMove, mobilityPlanError, mobilityProgress } from './model';
import { MobilityRun, advance, estimatedMinutes, finishEarly, isFinished, moveRecords, sessionFromRun, startRun, stepsOf } from './run';

const AT = '2026-12-29T15:00:00.000Z';
const plan: MobilityPlan = {
  version: 1, id: 'plan-1', name: 'Hips week', rationale: 'Ankles first.', timezone: 'America/New_York', effectiveWeek: '2026-12-28', createdAt: '2026-12-28T12:00:00.000Z',
  sessions: [
    { id: 's1', name: 'Hips', moves: [{ moveId: 'calf-stretch', sets: 2, seconds: 45 }, { moveId: 'cat-cow', sets: 1, reps: 10 }] },
    { id: 's2', name: 'Back', moves: [{ moveId: 'childs-pose', sets: 1, seconds: 60 }] },
  ],
};
const begin = (session = plan.sessions[0]) => startRun({ id: 'run-1', planId: plan.id, session, weekStart: '2026-12-28', startedAt: AT });
const play = (run: MobilityRun, ...outcomes: ('completed' | 'skipped')[]) => outcomes.reduce((state, outcome, index) => advance(state, outcome, (index + 1) * 50, AT), run);
const saved = (run: MobilityRun) => sessionFromRun(run, { note: '', ownerId: null, at: AT });

test('every move has a unique id, a cue and a picture inside its frame', () => {
  assert.equal(new Set(MOBILITY_MOVES.map((move) => move.id)).size, MOBILITY_MOVES.length);
  for (const { id, cue, pose } of MOBILITY_MOVES) {
    assert.ok(cue && pose.feel.length && pose.legs?.length, id);
    for (const [x, y] of [pose.head, ...pose.torso, ...[pose.prop, pose.ghost, pose.far, pose.legs, pose.arms, pose.feel].flatMap((limbs) => limbs ?? []).flat()]) assert.ok(x >= 0 && x <= 200 && y >= 0 && y <= 187, `${id} ${x},${y}`);
  }
});

test('Supabase offers exactly the moves the app can draw', () => {
  const sql = ['20261228201158_mobility', '20261228210000_workout_warm_ups'].map((name) => readFileSync(`supabase/migrations/${name}.sql`, 'utf8')).join('\n');
  const rows = [...sql.matchAll(/^ {2}\('([a-z-]+)', '((?:[^']|'')+)', '[^']+', '(hold|reps)', (true|false), '((?:[^']|'')+)'\)[,;]$/gm)].map(([, id, name, kind, side, cue]) => [id, name.replace(/''/g, "'"), kind, side === 'true', cue.replace(/''/g, "'")]);
  assert.deepEqual(rows, MOBILITY_MOVES.map(({ id, name, kind, eachSide, cue }) => [id, name, kind, eachSide, cue]));
});

test('a plan must be complete and use known moves with the right kind of dose', () => {
  assert.equal(mobilityPlanError(plan), null);
  const withMove = (move: object) => ({ ...plan, sessions: [{ id: 's', name: 'S', moves: [move] }] });
  for (const bad of [
    null, { ...plan, name: ' ' }, { ...plan, effectiveWeek: '2026-12-29' }, { ...plan, effectiveWeek: '2026-13-01' }, { ...plan, timezone: 'Nowhere' }, { ...plan, sessions: [] },
    { ...plan, sessions: [plan.sessions[0], plan.sessions[0]] }, { ...plan, sessions: [null] },
    withMove({ moveId: 'made-up', sets: 1, seconds: 30 }), withMove({ moveId: 'calf-stretch', sets: 2, reps: 10 }), withMove({ moveId: 'calf-stretch', sets: 0, seconds: 30 }),
    withMove({ moveId: 'cat-cow', sets: 1, reps: 10, seconds: 30 }), withMove({ moveId: 'calf-stretch', sets: 1, seconds: '45' }),
  ]) assert.ok(mobilityPlanError(bad), JSON.stringify(bad));
});

test('steps cover each set on each side, and doses read naturally', () => {
  const [calf, cat] = plan.sessions[0].moves;
  assert.deepEqual(stepsOf([calf]).map(({ set, side }) => `${set}${side}`), ['1left', '1right', '2left', '2right']);
  assert.deepEqual(stepsOf([cat]), [{ move: 0, set: 1, side: null }]);
  assert.deepEqual([doseLabel(calf), doseLabel(cat)], ['2 × 45 s each side', '1 × 10 reps']);
  assert.equal(estimatedMinutes(plan.sessions[0].moves), 4);
});

test('a set on both sides counts once both are done, and skipped work is recorded as not done', () => {
  const run = play(begin(), 'completed', 'completed', 'completed', 'skipped', 'completed');
  assert.ok(isFinished(run));
  const [calf, cat] = moveRecords(run);
  assert.equal(calf.completedSets, 1);
  assert.deepEqual(calf.completed.map(({ set, side, seconds }) => [set, side, seconds]), [[1, 'left', 45], [1, 'right', 45], [2, 'left', 45]]);
  assert.deepEqual([isCompletedMove(calf), isCompletedMove(cat)], [false, true]);
  assert.equal(run.activeSeconds, 250);
  assert.equal(advance(run, 'completed', 999, AT), run, 'a finished session does not advance');
  const early = finishEarly(play(begin(), 'completed'), 60, AT);
  assert.ok(isFinished(early));
  assert.deepEqual(moveRecords(early).map((move) => move.completed.length), [1, 0]);
  assert.equal(sessionFromRun(early, { note: '  Tight  ', ownerId: 'me', at: AT }).note, 'Tight');
});

test('the week counts a planned session once, only with work in it, and starts over on Monday', () => {
  const at = new Date(AT);
  const done = saved(play(begin(), 'completed'));
  const empty = { ...saved(finishEarly(begin(plan.sessions[1]), 1, AT)), id: 'empty' };
  const progress = mobilityProgress([plan], [done, { ...done, id: 'again' }, empty], at)!;
  assert.deepEqual([progress.completedIds, progress.nextId], [['s1'], 's2']);
  const nextWeek = mobilityProgress([plan], [done], new Date('2027-01-04T15:00:00.000Z'))!;
  assert.deepEqual([nextWeek.completedIds, nextWeek.nextId], [[], 's1']);
  const replacement = { ...plan, id: 'plan-2', name: 'New', createdAt: '2026-12-29T12:00:00.000Z' };
  assert.equal(mobilityProgress([replacement, plan], [done], at)!.plan.name, 'New');
  assert.deepEqual(mobilityProgress([replacement], [done], at)!.completedIds, ['s1'], 'a plan replaced midweek keeps finished sessions');
  assert.equal(mobilityProgress([{ ...plan, effectiveWeek: '2027-01-04' }], [], at), null, 'a future plan waits');
});
