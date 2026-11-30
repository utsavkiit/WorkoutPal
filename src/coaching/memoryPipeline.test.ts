import assert from 'node:assert/strict';
import test from 'node:test';
import { candidateFromMemoryOperation, reconcileMemoryCandidates, retrieveCoachMemory } from './memoryPipeline';

test('inferred candidates need repeated evidence before becoming facts', () => {
  const first = candidateFromMemoryOperation({ id: 'c1', category: 'preference', text: 'Prefers evening workouts', episodeId: 'e1', createdAt: '2026-11-01T00:00:00Z' });
  const pending = reconcileMemoryCandidates({ memories: [], candidates: [first], now: '2026-11-01T01:00:00Z', makeId: () => 'f1' });
  assert.equal(pending.memories.length, 0);
  assert.equal(pending.candidates[0].status, 'pending');
  const second = candidateFromMemoryOperation({ id: 'c2', category: 'preference', text: 'Prefers evening workouts', episodeId: 'e2', createdAt: '2026-11-02T00:00:00Z' });
  const promoted = reconcileMemoryCandidates({ memories: [], candidates: [first, second], now: '2026-11-02T01:00:00Z', makeId: () => 'f1' });
  assert.equal(promoted.memories[0].id, 'f1');
  assert.equal(promoted.evidence.length, 2);
  assert.ok((promoted.memories[0].confidence ?? 0) > 0.8);
});

test('explicit memory candidates promote immediately', () => {
  const candidate = candidateFromMemoryOperation({ id: 'c1', category: 'constraint', text: 'Avoid overhead pressing', episodeId: 'e1', createdAt: '2026-11-01T00:00:00Z', explicit: true });
  const result = reconcileMemoryCandidates({ memories: [], candidates: [candidate], now: '2026-11-01T00:01:00Z', makeId: () => 'f1' });
  assert.equal(result.memories.length, 1);
  assert.equal(result.candidates[0].status, 'promoted');
});

test('retrieval filters expired facts and traces every scored candidate', () => {
  const result = retrieveCoachMemory({
    query: 'evening workout', asOf: '2026-11-30T12:00:00Z', evidence: [],
    memories: [
      { id: 'active', category: 'preference', text: 'Prefers evening workouts', status: 'active', source: 'chat', sourceTraceId: null, reviewAfter: null, confidence: 0.9, validFrom: '2026-11-01', validTo: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
      { id: 'expired', category: 'preference', text: 'Prefers morning workouts', status: 'active', source: 'chat', sourceTraceId: null, reviewAfter: null, confidence: 1, validFrom: '2026-01-01', validTo: '2026-06-01', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    ],
    episodes: [{ id: 'e1', sessionId: 's1', sourceMessageIds: ['m1'], text: 'Evening training went well', salience: 4, createdAt: '2026-11-29T00:00:00Z', consolidatedAt: null, archivedAt: null }],
  });
  assert.deepEqual(result.facts.map((fact) => fact.id), ['active']);
  assert.equal(result.episodes[0].id, 'e1');
  assert.equal(result.trace.length, 2);
});
