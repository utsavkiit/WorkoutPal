import assert from 'node:assert/strict';
import test from 'node:test';
import { CoachingContextV1 } from './context';
import { CoachSessionSummaryV1 } from './episodes';
import { CoachMemoryV1 } from './memory';
import { CoachMemoryEpisodeV1 } from './memoryPipeline';
import {
  CHAT_CHARACTER_LIMIT,
  CHAT_MESSAGE_LIMIT,
  CHAT_REQUEST_CHARACTER_LIMIT,
  ChatMessageV1,
  buildChatRequest,
  currentSessionId,
  newSessionId,
  preparePendingTurn,
  resolvePendingMessage,
  retryPendingTurn,
  validateChatResponse,
} from './chat';

const now = '2026-11-28T12:00:00.000Z';

function message(id: string, overrides: Partial<ChatMessageV1> = {}): ChatMessageV1 {
  return {
    id,
    sessionId: 'session-1',
    role: 'user',
    origin: 'user',
    trigger: null,
    text: `Message ${id}`,
    createdAt: now,
    traceId: null,
    memoryOpIds: [],
    sendStatus: 'sent',
    ...overrides,
  };
}

function memory(id: string, overrides: Partial<CoachMemoryV1> = {}): CoachMemoryV1 {
  return {
    id,
    category: 'preference',
    text: `Memory ${id}`,
    status: 'active',
    source: 'chat',
    sourceTraceId: null,
    reviewAfter: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function summary(id: string): CoachSessionSummaryV1 {
  return {
    id,
    startedAt: '2026-11-28T10:00:00.000Z',
    endedAt: '2026-11-28T11:00:00.000Z',
    summary: 'Discussed squat consistency.',
    topics: ['squat'],
    openThreads: [{ id: 'thread-1', text: 'Check squat schedule', followUpAfter: '2026-11-28', resolvedAt: null }],
    updatedAt: '2026-11-28T11:00:00.000Z',
  };
}

function context(shareWorkoutHistory = true, coachingEnabled = true): CoachingContextV1 {
  return {
    contextVersion: 1,
    contentTrust: 'workoutpal_structured_data_with_untrusted_user_text',
    generationKey: 'generation-key',
    generatedAt: now,
    profile: {
      schemaVersion: 1,
      id: 'profile-1',
      revision: 1,
      effectiveAt: now,
      updatedAt: now,
      goals: [],
      constraints: { availableDaysPerWeek: 3, sessionMinutes: 60, equipment: ['barbell'], considerations: null },
      preferences: { preferredExerciseIds: ['squat'], avoidedExerciseIds: [] },
      consent: { coachingEnabled, shareWorkoutHistory, includeCheckIns: false, consentedAt: now, revokedAt: null },
      weeklyReview: { enabled: false, dayOfWeek: 0, timezone: 'UTC', notificationEnabled: false },
    },
    currentRoutine: { id: 'routine-1', name: 'Strength', version: now, exercises: [] },
    metrics: {
      metricsVersion: 1,
      period: { startDate: '2026-11-01', endDate: '2026-11-28', previousStartDate: '2026-10-04', previousEndDate: '2026-10-31', timezone: 'UTC' },
      completedSessions: 1,
      previousCompletedSessions: 0,
      workingSets: 3,
      previousWorkingSets: 0,
      durationMinutes: 45,
      previousDurationMinutes: 0,
      workoutIds: ['workout-1'],
      previousWorkoutIds: [],
      latestWorkoutId: 'workout-1',
      exercises: [],
      previousExercises: [],
      coverage: { firstWorkoutDate: '2026-11-20', lastWorkoutDate: '2026-11-20', totalCompletedWorkouts: 1, comparableExerciseCount: 0, hasExplicitSchedule: true, hasGoalBaseline: false },
      recommendedKind: 'weekly_review',
    },
    evidenceWorkouts: [{ id: 'workout-1', name: 'Strength', startedAt: now, endedAt: now, durationMinutes: 45, exercises: [] }],
    recentCheckIns: [],
    priorReviewDecision: null,
    truncation: { workoutsOmitted: 0, checkInsOmitted: 0 },
  };
}

function request(overrides: Partial<Parameters<typeof buildChatRequest>[0]> = {}) {
  return buildChatRequest({
    sessionId: 'session-1',
    replyId: 'reply-1',
    messages: [message('message-1')],
    context: context(),
    memories: [],
    summaries: [],
    now,
    ...overrides,
  });
}

test('keeps a session through thirty minutes idle and splits it only after thirty minutes', () => {
  const last = message('last', { createdAt: '2026-11-28T11:30:00.000Z' });
  let ids = 0;
  const makeId = () => `new-${++ids}`;
  assert.equal(currentSessionId(last, '2026-11-28T11:59:59.999Z', makeId), 'session-1');
  assert.equal(currentSessionId(last, now, makeId), 'session-1');
  assert.equal(currentSessionId(last, '2026-11-28T12:00:00.001Z', makeId), 'new-1');
  assert.equal(currentSessionId(null, now, makeId), 'new-2');
});

test('new chat forces a new session id', () => {
  assert.equal(newSessionId(() => 'forced-session'), 'forced-session');
});

test('keeps only the last twenty messages from the requested session', () => {
  const messages = Array.from({ length: 25 }, (_, index) => message(`m-${index}`, { createdAt: `2026-11-28T11:${String(index).padStart(2, '0')}:00.000Z` }));
  messages.push(message('other-session', { sessionId: 'session-2', createdAt: '2026-11-28T11:59:00.000Z' }));
  const result = request({ messages });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.messages.length, CHAT_MESSAGE_LIMIT);
    assert.equal(result.value.messages[0].id, 'm-5');
    assert.equal(result.value.messages.at(-1)?.id, 'm-24');
    assert.equal(result.value.messages.some((item) => item.id === 'other-session'), false);
  }
});

test('caps retained message text at about twenty-four thousand characters', () => {
  const messages = [0, 1, 2].map((index) => message(`m-${index}`, { text: String(index).repeat(15_000), createdAt: `2026-11-28T11:0${index}:00.000Z` }));
  const result = request({ messages });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.messages.reduce((total, item) => total + item.text.length, 0), CHAT_CHARACTER_LIMIT);
    assert.deepEqual(result.value.messages.map((item) => item.id), ['m-1', 'm-2']);
  }
});

test('refuses to build a request when coaching consent is off', () => {
  const result = request({ context: context(false, false) });
  assert.equal(result.ok, false);
  if (!result.ok) assert.deepEqual(result.errors, ['Chat requires explicit coaching consent.']);
});

test('omits workout history without sharing consent and includes it with consent', () => {
  const privateResult = request({ context: context(false, true) });
  const sharedResult = request({ context: context(true, true) });
  assert.equal(privateResult.ok, true);
  assert.equal(sharedResult.ok, true);
  if (privateResult.ok && sharedResult.ok) {
    assert.equal('workout' in privateResult.value.context, false);
    assert.equal(sharedResult.value.context.workout?.evidenceWorkouts[0].id, 'workout-1');
    assert.equal('exerciseCatalog' in sharedResult.value.context, false);
  }
});

test('adds selected memories, recent episodes, open threads and the compact episode index', () => {
  const result = request({ memories: [memory('goal', { category: 'goal' }), memory('archived', { status: 'archived' })], summaries: [summary('summary-1')] });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.value.memories.included.map((item) => item.id), ['goal']);
    assert.deepEqual(result.value.episodes.recent.map((item) => item.id), ['summary-1']);
    assert.deepEqual(result.value.episodes.openThreads.map((item) => item.id), ['thread-1']);
    assert.deepEqual(result.value.episodes.index.map((item) => item.id), ['summary-1']);
    assert.equal('openThreads' in result.value.episodes.recent[0], false);
  }
});

test('does not send omitted memories or non-injected retrieval trace rows', () => {
  const memories = Array.from({ length: 300 }, (_, index) => memory(`memory-${index}`, { text: `Preference ${index} ${'detail '.repeat(20)}` }));
  const memoryEpisodes: CoachMemoryEpisodeV1[] = Array.from({ length: 300 }, (_, index) => ({
    id: `episode-${index}`,
    sessionId: `session-${index}`,
    sourceMessageIds: [`message-${index}`],
    text: `Episode ${index} ${'context '.repeat(20)}`,
    salience: 3,
    createdAt: new Date(Date.parse(now) - index * 60_000).toISOString(),
    consolidatedAt: null,
    archivedAt: null,
  }));
  const result = request({ memories, memoryEpisodes });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.memories.included.length, 20);
    assert.equal(result.value.memories.omitted.length, 0);
    assert.equal(result.value.memories.omittedCount, 280);
    assert.equal(result.value.memoryRetrieval.trace.every((item) => item.injected), true);
    assert.ok(JSON.stringify(result.value).length < 65_536);
  }
});

test('hard-caps requests when structured workout context is very large', () => {
  const oversized = context();
  oversized.evidenceWorkouts = Array.from({ length: 20 }, (_, index) => ({
    id: `workout-${index}`,
    name: `Workout ${index}`,
    startedAt: now,
    endedAt: now,
    durationMinutes: 60,
    exercises: Array.from({ length: 40 }, (_, exerciseIndex) => ({
      exerciseId: `exercise-${exerciseIndex}`,
      exerciseName: `Exercise ${exerciseIndex} ${'detail '.repeat(30)}`,
      sets: Array.from({ length: 10 }, () => ({ reps: 10, weight: 100, completed: true })),
    })),
  })) as CoachingContextV1['evidenceWorkouts'];
  const result = request({ context: oversized, messages: [message('large', { text: 'question '.repeat(3_000) })] });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.ok(JSON.stringify(result.value).length <= CHAT_REQUEST_CHARACTER_LIMIT);
    assert.equal(result.value.messages.at(-1)?.id, 'large');
  }
});

test('accepts a valid chat response and its memory and thread operations', () => {
  const result = validateChatResponse({
    reply: 'Try adding one squat session this week.',
    memoryOps: [{ type: 'update', id: 'memory-1', text: 'Squats on Fridays' }],
    threadOps: [{ type: 'resolve_thread', summaryId: 'summary-1', threadId: 'thread-1' }],
    traceId: 'trace-1',
  }, [memory('memory-1')], [summary('summary-1')]);
  assert.equal(result.ok, true);
});

test('rejects malformed chat responses and invalid operations', () => {
  assert.equal(validateChatResponse(null, [], []).ok, false);
  const result = validateChatResponse({
    reply: ' ',
    memoryOps: [{ type: 'forget', id: 'missing' }],
    threadOps: [{ type: 'resolve_thread', summaryId: 'missing', threadId: 'missing' }],
    traceId: 42,
  }, [], []);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.includes('reply is required.'));
    assert.ok(result.errors.includes('traceId must be a non-empty string or null.'));
    assert.ok(result.errors.some((error) => error.startsWith('memoryOps:')));
    assert.ok(result.errors.some((error) => error.startsWith('threadOps:')));
  }
  assert.equal(validateChatResponse({ reply: 'Reply', memoryOps: 'bad', threadOps: [], traceId: null }, [], []).ok, false);
});

test('resolves pending messages to sent or failed and retry reuses the reply id', () => {
  const turn = preparePendingTurn({ sessionId: 'session-1', text: 'Help me plan.', createdAt: now, makeMessageId: () => 'user-1', makeReplyId: () => 'reply-1' });
  assert.equal(turn.userMessage.sendStatus, 'pending');
  assert.equal(turn.replyId, 'reply-1');

  const arrived = message('reply-1', { role: 'assistant', origin: 'coach', sendStatus: null });
  assert.equal(resolvePendingMessage(turn.userMessage, turn.replyId, [arrived]).sendStatus, 'sent');
  const failed = resolvePendingMessage(turn.userMessage, turn.replyId, []);
  assert.equal(failed.sendStatus, 'failed');
  const retried = retryPendingTurn({ userMessage: failed, replyId: turn.replyId });
  assert.equal(retried.userMessage.sendStatus, 'pending');
  assert.equal(retried.replyId, 'reply-1');
});
