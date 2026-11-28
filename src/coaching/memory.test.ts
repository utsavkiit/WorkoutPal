import assert from 'node:assert/strict';
import test from 'node:test';
import { applyMemoryOps, CoachMemoryV1, invertMemoryOp, isDueForReview, MemoryOp, selectMemoriesForPrompt, validateMemoryOps } from './memory';

const timestamp = '2026-11-28T12:00:00.000Z';
const later = '2026-11-29T12:00:00.000Z';

function memory(id: string, overrides: Partial<CoachMemoryV1> = {}): CoachMemoryV1 {
  return {
    id,
    category: 'preference',
    text: `Memory ${id}`,
    status: 'active',
    source: 'chat',
    sourceTraceId: null,
    reviewAfter: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

test('rejects updates and forgets for unknown memory ids', () => {
  const result = validateMemoryOps([{ type: 'update', id: 'missing', text: 'Changed' }, { type: 'forget', id: 'also-missing' }], ['known']);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.errors.filter((error) => error.includes('id is unknown')).length, 2);
});

test('rejects memory text over 280 characters', () => {
  const result = validateMemoryOps([{ type: 'save', category: 'goal', text: 'x'.repeat(281) }], []);
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.errors.includes('ops[0].text must be 280 characters or fewer.'));
});

test('rejects more than five memory operations by default', () => {
  const ops: MemoryOp[] = Array.from({ length: 6 }, (_, index) => ({ type: 'save', category: 'other', text: `Fact ${index}` }));
  const result = validateMemoryOps(ops, []);
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.errors.includes('Memory operations must contain at most 5 items.'));
});

test('allows the end-of-session limit to be raised to fifteen operations', () => {
  const ops: MemoryOp[] = Array.from({ length: 15 }, (_, index) => ({ type: 'save', category: 'other', text: `Fact ${index}` }));
  assert.equal(validateMemoryOps(ops, [], 15).ok, true);
  assert.equal(validateMemoryOps([...ops, { type: 'save', category: 'other', text: 'One too many' }], [], 15).ok, false);
});

test('turns a normalized-text save into an update without creating a duplicate', () => {
  const before = [memory('existing', { category: 'personal', text: '  Trains   before WORK  ', reviewAfter: '2026-12-01' })];
  let idCalls = 0;
  const result = applyMemoryOps(before, [{ type: 'save', category: 'schedule', text: 'trains before work', reviewAfter: null }], later, () => { idCalls += 1; return 'new'; });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'existing');
  assert.equal(result[0].category, 'schedule');
  assert.equal(result[0].text, 'trains before work');
  assert.equal(result[0].reviewAfter, null);
  assert.equal(result[0].updatedAt, later);
  assert.equal(idCalls, 0);
  assert.equal(before[0].updatedAt, timestamp);
});

test('inverts a save that created a memory', () => {
  const save: MemoryOp = { type: 'save', category: 'goal', text: 'Bench 225 pounds' };
  const applied = applyMemoryOps([], [save], later, () => 'created');
  const restored = applyMemoryOps(applied, [invertMemoryOp(save, [], applied[0].id)], timestamp, () => 'unused');
  assert.deepEqual(restored, []);
});

test('inverts an update by restoring its previous fields', () => {
  const before = [memory('memory-1', { category: 'goal', text: 'Train twice weekly', reviewAfter: '2026-12-01' })];
  const update: MemoryOp = { type: 'update', id: 'memory-1', category: 'schedule', text: 'Train three times weekly', reviewAfter: null };
  const applied = applyMemoryOps(before, [update], later, () => 'unused');
  const restored = applyMemoryOps(applied, [invertMemoryOp(update, before)], timestamp, () => 'unused');
  assert.deepEqual(restored, before);
});

test('inverts a forget by re-saving the forgotten memory', () => {
  const before = [memory('memory-1', { category: 'injury', text: 'Left knee is sore', reviewAfter: '2026-12-01' })];
  const forget: MemoryOp = { type: 'forget', id: 'memory-1' };
  const applied = applyMemoryOps(before, [forget], later, () => 'unused');
  const restored = applyMemoryOps(applied, [invertMemoryOp(forget, before)], timestamp, () => 'memory-1');
  assert.deepEqual(restored, before);
});

test('checks due, future, timeless and archived memories for review', () => {
  assert.equal(isDueForReview(memory('due', { reviewAfter: '2026-11-28' }), '2026-11-28'), true);
  assert.equal(isDueForReview(memory('future', { reviewAfter: '2026-11-29' }), '2026-11-28'), false);
  assert.equal(isDueForReview(memory('timeless'), '2026-11-28'), false);
  assert.equal(isDueForReview(memory('archived', { status: 'archived', reviewAfter: '2026-11-27' }), '2026-11-28'), false);
});

test('always includes injury, goal and constraint memories even over budget', () => {
  const memories = [
    memory('preference', { updatedAt: '2026-11-28T15:00:00.000Z' }),
    memory('goal', { category: 'goal', updatedAt: '2026-11-28T14:00:00.000Z' }),
    memory('injury', { category: 'injury', updatedAt: '2026-11-28T13:00:00.000Z' }),
    memory('constraint', { category: 'constraint', updatedAt: '2026-11-28T12:00:00.000Z' }),
    memory('archived', { category: 'goal', status: 'archived' }),
  ];
  const result = selectMemoriesForPrompt(memories, 1);
  assert.deepEqual(result.included.map((item) => item.id), ['goal', 'injury', 'constraint']);
  assert.deepEqual(result.omitted.map((item) => item.id), ['preference']);
  assert.equal(result.omittedCount, 1);
});

test('fills the remaining prompt budget with the most recently updated memories', () => {
  const memories = [
    memory('old', { updatedAt: '2026-11-26T12:00:00.000Z' }),
    memory('priority', { category: 'goal', updatedAt: '2026-11-25T12:00:00.000Z' }),
    memory('newest', { category: 'schedule', updatedAt: '2026-11-28T12:00:00.000Z' }),
    memory('middle', { category: 'equipment', updatedAt: '2026-11-27T12:00:00.000Z' }),
  ];
  const result = selectMemoriesForPrompt(memories, 3);
  assert.deepEqual(result.included.map((item) => item.id), ['priority', 'newest', 'middle']);
  assert.deepEqual(result.omitted.map((item) => item.id), ['old']);
  assert.equal(result.omittedCount, 1);
});
