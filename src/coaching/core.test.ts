import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalToolSource, runTurn } from './core';

test('shared core validates a deterministic model response and searches bounded memory', async () => {
  const memories: any[] = [{ id: 'm1', category: 'injury', text: 'Left knee is sensitive', status: 'active', source: 'user', sourceTraceId: null, reviewAfter: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }];
  const tools = createLocalToolSource({ memories, summaries: [] });
  assert.equal((await tools.searchMemories('knee')).length, 1);
  const result = await runTurn({ request: { sessionId: 's', replyId: 'r', messages: [], context: {} as any, memories: { included: memories, omitted: [], omittedCount: 0 }, episodes: { recent: [], openThreads: [], index: [], indexOmittedCount: 0 } }, memories, summaries: [], tools, model: { generate: async () => ({ reply: 'Understood.', memoryOps: [], threadOps: [], traceId: 'trace-1' }), consolidate: async () => ({}) } });
  assert.equal(result.reply, 'Understood.');
});
