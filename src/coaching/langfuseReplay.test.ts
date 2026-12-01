import test from 'node:test';
import assert from 'node:assert/strict';
import { groupReplayObservations, normalizeReplayTraceId } from './langfuseReplay';

test('normalizes UUID trace IDs for Langfuse v4', () => {
  assert.equal(normalizeReplayTraceId('23b033f4-9c6f-47a8-8806-922b1710070d'), '23b033f49c6f47a88806922b1710070d');
  assert.throws(() => normalizeReplayTraceId('invalid'), /32 hexadecimal/);
});

test('groups v2 observations into replayable traces and parses JSON IO', () => {
  const traces = groupReplayObservations([
    {
      id: 'child', traceId: 'trace-1', parentObservationId: 'root', name: 'tool',
      startTime: '2026-12-01T00:00:01Z', input: 'plain text', output: '{"ok":true}',
    },
    {
      id: 'root', traceId: 'trace-1', isRootObservation: true, name: 'coach-chat', traceName: 'coach-chat',
      startTime: '2026-12-01T00:00:00Z', input: '{"text":"hello"}', output: '{"reply":"hi"}',
      usageDetails: { input: 10, output: 4 }, totalCost: '0.001',
    },
  ]);
  assert.equal(traces.length, 1);
  assert.deepEqual(traces[0].input, { text: 'hello' });
  assert.deepEqual(traces[0].recordedOutput, { reply: 'hi' });
  assert.deepEqual(traces[0].observations[1].output, { ok: true });
});
