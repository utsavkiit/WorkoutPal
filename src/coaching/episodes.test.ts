import assert from 'node:assert/strict';
import test from 'node:test';
import { applyThreadOps, CoachOpenThreadV1, CoachSessionSummaryV1, dueThreads, selectEpisodesForPrompt, ThreadOp, validateSessionSummary, validateThreadOps } from './episodes';

const timestamp = '2026-11-28T12:00:00.000Z';
const later = '2026-11-29T12:00:00.000Z';

function thread(id: string, overrides: Partial<CoachOpenThreadV1> = {}): CoachOpenThreadV1 {
  return { id, text: `Thread ${id}`, followUpAfter: null, resolvedAt: null, ...overrides };
}

function summary(id: string, overrides: Partial<CoachSessionSummaryV1> = {}): CoachSessionSummaryV1 {
  return {
    id,
    startedAt: '2026-11-28T11:00:00.000Z',
    endedAt: timestamp,
    summary: `Summary ${id}`,
    topics: ['squat'],
    openThreads: [],
    updatedAt: timestamp,
    ...overrides,
  };
}

function daysBefore(iso: string, days: number) {
  return new Date(Date.parse(iso) - days * 24 * 60 * 60 * 1000).toISOString();
}

test('accepts a well-formed session summary', () => {
  const result = validateSessionSummary(summary('session-1', { openThreads: [thread('t1', { followUpAfter: '2026-12-12' }), thread('t2', { resolvedAt: later })] }));
  assert.equal(result.ok, true);
});

test('rejects an over-long summary, too many topics and too many threads', () => {
  const result = validateSessionSummary(summary('session-1', {
    summary: 'x'.repeat(601),
    topics: ['a', 'b', 'c', 'd', 'e', 'f'],
    openThreads: Array.from({ length: 6 }, (_, index) => thread(`t${index}`)),
  }));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.includes('summary must be 600 characters or fewer.'));
    assert.ok(result.errors.includes('topics must contain at most 5 items.'));
    assert.ok(result.errors.includes('openThreads must contain at most 5 items.'));
  }
});

test('rejects over-long thread text, duplicate thread ids and empty text', () => {
  const result = validateSessionSummary(summary('session-1', {
    openThreads: [thread('t1', { text: 'x'.repeat(201) }), thread('t1'), thread('t3', { text: '   ' })],
  }));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.includes('openThreads[0].text must be 200 characters or fewer.'));
    assert.ok(result.errors.includes('openThreads[1].id must be unique.'));
    assert.ok(result.errors.includes('openThreads[2].text is required.'));
  }
});

test('rejects malformed dates and an end before the start', () => {
  const result = validateSessionSummary(summary('session-1', {
    startedAt: '2026-11-28T13:00:00.000Z',
    endedAt: timestamp,
    updatedAt: 'yesterday',
    openThreads: [thread('t1', { followUpAfter: '2026-02-30' }), thread('t2', { followUpAfter: '2026-12-01T00:00:00.000Z', resolvedAt: '2026-11-28' })],
  }));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.includes('endedAt must not be before startedAt.'));
    assert.ok(result.errors.includes('updatedAt must be an ISO timestamp.'));
    assert.ok(result.errors.includes('openThreads[0].followUpAfter must be a YYYY-MM-DD date or null.'));
    assert.ok(result.errors.includes('openThreads[1].followUpAfter must be a YYYY-MM-DD date or null.'));
    assert.ok(result.errors.includes('openThreads[1].resolvedAt must be an ISO timestamp or null.'));
  }
  assert.equal(validateSessionSummary(null).ok, false);
});

test('rejects thread ops for unknown summaries, unknown threads and invalid types', () => {
  const summaries = [summary('session-1', { openThreads: [thread('t1')] })];
  const result = validateThreadOps([
    { type: 'resolve_thread', summaryId: 'missing', threadId: 't1' },
    { type: 'resolve_thread', summaryId: 'session-1', threadId: 'missing' },
    { type: 'reopen_thread', summaryId: 'session-1', threadId: 't1' },
    { type: 'resolve_thread', summaryId: 'session-1' },
  ], summaries);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.deepEqual(result.errors, [
      'ops[0].summaryId is unknown.',
      'ops[1].threadId is unknown.',
      'ops[2].type is invalid.',
      'ops[3].threadId is required.',
    ]);
  }
  assert.equal(validateThreadOps('nope', summaries).ok, false);
  assert.equal(validateThreadOps([{ type: 'resolve_thread', summaryId: 'session-1', threadId: 't1' }], summaries).ok, true);
});

test('selects the last three summaries by end time', () => {
  const summaries = ['a', 'b', 'c', 'd', 'e'].map((id, index) => summary(id, { endedAt: daysBefore(timestamp, index) }));
  const result = selectEpisodesForPrompt([...summaries].reverse(), timestamp);
  assert.deepEqual(result.recent.map((item) => item.id), ['a', 'b', 'c']);
});

test('includes only unresolved threads from summaries under thirty days old', () => {
  const summaries = [
    summary('recent', { endedAt: daysBefore(timestamp, 1), openThreads: [thread('open'), thread('resolved', { resolvedAt: timestamp })] }),
    summary('older-but-fresh', { endedAt: daysBefore(timestamp, 29), openThreads: [thread('fresh')] }),
    summary('exactly-thirty', { endedAt: daysBefore(timestamp, 30), openThreads: [thread('boundary')] }),
    summary('stale', { endedAt: daysBefore(timestamp, 45), openThreads: [thread('stale')] }),
    summary('newest', { endedAt: timestamp }),
    summary('second', { endedAt: daysBefore(timestamp, 0.5) }),
  ];
  const result = selectEpisodesForPrompt(summaries, timestamp);
  assert.deepEqual(result.openThreads.map((item) => [item.summaryId, item.id]), [['recent', 'open'], ['older-but-fresh', 'fresh']]);
  assert.deepEqual(result.recent.map((item) => item.id), ['newest', 'second', 'recent']);
});

test('caps the compact search index at fifty summaries, most recent first', () => {
  const summaries = Array.from({ length: 60 }, (_, index) => summary(`s${index}`, { endedAt: daysBefore(timestamp, index), topics: [`topic ${index}`] }));
  const result = selectEpisodesForPrompt(summaries, timestamp);
  assert.equal(result.index.length, 50);
  assert.equal(result.indexOmittedCount, 10);
  assert.deepEqual(result.index[0], { id: 's0', startedAt: summaries[0].startedAt, endedAt: timestamp, topics: ['topic 0'] });
  assert.equal(result.index[49].id, 's49');
  assert.equal('summary' in result.index[0], false);
  assert.equal(selectEpisodesForPrompt([], timestamp).indexOmittedCount, 0);
});

test('returns due threads and skips future, resolved and undated threads', () => {
  const summaries = [
    summary('session-1', { openThreads: [
      thread('due-today', { followUpAfter: '2026-11-28' }),
      thread('future', { followUpAfter: '2026-11-29' }),
      thread('resolved', { followUpAfter: '2026-11-20', resolvedAt: timestamp }),
      thread('no-date'),
    ] }),
    summary('session-2', { openThreads: [thread('overdue', { followUpAfter: '2026-11-20' })] }),
  ];
  const result = dueThreads(summaries, '2026-11-28');
  assert.deepEqual(result.map((item) => [item.summaryId, item.id]), [['session-2', 'overdue'], ['session-1', 'due-today']]);
});

test('resolves a thread without mutating the input', () => {
  const before = [summary('session-1', { openThreads: [thread('t1'), thread('t2')] }), summary('session-2', { openThreads: [thread('t1')] })];
  const op: ThreadOp = { type: 'resolve_thread', summaryId: 'session-1', threadId: 't1' };
  const result = applyThreadOps(before, [op], later);
  assert.equal(result[0].openThreads[0].resolvedAt, later);
  assert.equal(result[0].openThreads[1].resolvedAt, null);
  assert.equal(result[0].updatedAt, later);
  assert.equal(result[1], before[1]);
  assert.equal(before[0].openThreads[0].resolvedAt, null);
  assert.equal(before[0].updatedAt, timestamp);
});

test('resolving an already-resolved thread is idempotent', () => {
  const op: ThreadOp = { type: 'resolve_thread', summaryId: 'session-1', threadId: 't1' };
  const once = applyThreadOps([summary('session-1', { openThreads: [thread('t1')] })], [op], later);
  const twice = applyThreadOps(once, [op], '2026-11-30T12:00:00.000Z');
  assert.deepEqual(twice, once);
  assert.equal(twice[0], once[0]);
  const repeated = applyThreadOps([summary('session-1', { openThreads: [thread('t1')] })], [op, op], later);
  assert.deepEqual(repeated, once);
  assert.deepEqual(applyThreadOps(once, [{ type: 'resolve_thread', summaryId: 'missing', threadId: 't1' }], later), once);
});
