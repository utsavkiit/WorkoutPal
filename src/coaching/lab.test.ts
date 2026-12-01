import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCoachLabRequest } from './lab';

test('builds a bounded production-contract request for a headless Coach case', () => {
  let id = 0;
  const result = buildCoachLabRequest({ id: 'remember-morning', category: 'memory capture', input: 'Please remember that I prefer morning workouts.', hard: { memoryCategory: 'preference' } }, '2026-12-01T12:00:00.000Z', () => `id-${++id}`);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.messages[0].text, 'Please remember that I prefer morning workouts.');
  assert.equal(result.value.messages[0].trigger, 'coach_lab');
  assert.equal('workout' in result.value.context, false);
  assert.ok(JSON.stringify(result.value).length < 52_000);
});
