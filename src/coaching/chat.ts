import { CoachingContextV1 } from './context';
import { CoachSessionSummaryV1, EpisodeIndexEntry, EpisodeThreadRef, ThreadOp, selectEpisodesForPrompt, validateThreadOps } from './episodes';
import { CoachMemoryV1, MemoryOp, selectMemoriesForPrompt, validateMemoryOps } from './memory';
import { CoachFactEvidenceV1, CoachMemoryEpisodeV1, retrieveCoachMemory } from './memoryPipeline';

export interface ChatMessageV1 {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  origin: 'user' | 'coach';
  trigger: string | null;
  text: string;
  createdAt: string;
  traceId: string | null;
  memoryOpIds: string[];
  sendStatus: 'pending' | 'sent' | 'failed' | null;
}

export interface PendingChatTurn {
  userMessage: ChatMessageV1;
  replyId: string;
}

export interface ChatRequestMessage {
  id: string;
  role: ChatMessageV1['role'];
  origin: ChatMessageV1['origin'];
  trigger: string | null;
  text: string;
  createdAt: string;
}

export interface CompactCoachingContextV1 {
  contextVersion: CoachingContextV1['contextVersion'];
  contentTrust: CoachingContextV1['contentTrust'];
  generatedAt: string;
  profile: Pick<CoachingContextV1['profile'], 'id' | 'revision' | 'goals' | 'constraints' | 'preferences'>;
  recentCheckIns: CoachingContextV1['recentCheckIns'];
  priorReviewDecision: CoachingContextV1['priorReviewDecision'];
  workout?: Pick<CoachingContextV1, 'currentRoutine' | 'metrics' | 'evidenceWorkouts' | 'truncation'>;
}

export interface ChatRequestV1 {
  sessionId: string;
  replyId: string;
  messages: ChatRequestMessage[];
  context: CompactCoachingContextV1;
  memories: ReturnType<typeof selectMemoriesForPrompt>;
  memoryRetrieval: ReturnType<typeof retrieveCoachMemory>;
  episodes: {
    recent: Omit<CoachSessionSummaryV1, 'openThreads' | 'updatedAt'>[];
    openThreads: EpisodeThreadRef[];
    index: EpisodeIndexEntry[];
    indexOmittedCount: number;
  };
}

export type BuildChatRequestResult =
  | { ok: true; value: ChatRequestV1 }
  | { ok: false; errors: string[] };

export interface ChatResponseV1 {
  reply: string;
  memoryOps: MemoryOp[];
  threadOps: ThreadOp[];
  traceId: string | null;
}

export type ChatResponseValidationResult =
  | { ok: true; value: ChatResponseV1 }
  | { ok: false; errors: string[] };

export const CHAT_SESSION_IDLE_MS = 30 * 60 * 1000;
export const CHAT_MESSAGE_LIMIT = 20;
export const CHAT_CHARACTER_LIMIT = 24_000;
export const CHAT_MEMORY_BUDGET = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function newSessionId(makeId: () => string) {
  return makeId();
}

export function newReplyId(makeId: () => string) {
  return makeId();
}

export function currentSessionId(lastMessage: ChatMessageV1 | null, now: string, makeId: () => string) {
  if (!lastMessage) return newSessionId(makeId);
  const lastTime = Date.parse(lastMessage.createdAt);
  const nowTime = Date.parse(now);
  if (!Number.isFinite(lastTime) || !Number.isFinite(nowTime) || nowTime - lastTime > CHAT_SESSION_IDLE_MS) return newSessionId(makeId);
  return lastMessage.sessionId;
}

export function preparePendingTurn(input: {
  sessionId: string;
  text: string;
  createdAt: string;
  makeMessageId: () => string;
  makeReplyId: () => string;
}): PendingChatTurn {
  return {
    userMessage: {
      id: input.makeMessageId(),
      sessionId: input.sessionId,
      role: 'user',
      origin: 'user',
      trigger: null,
      text: input.text,
      createdAt: input.createdAt,
      traceId: null,
      memoryOpIds: [],
      sendStatus: 'pending',
    },
    replyId: newReplyId(input.makeReplyId),
  };
}

export function resolvePendingMessage(message: ChatMessageV1, replyId: string, messages: ChatMessageV1[]): ChatMessageV1 {
  if (message.role !== 'user' || message.sendStatus !== 'pending') return message;
  const replyArrived = messages.some((candidate) => candidate.id === replyId && candidate.sessionId === message.sessionId && candidate.role === 'assistant');
  return { ...message, sendStatus: replyArrived ? 'sent' : 'failed' };
}

export function retryPendingTurn(turn: PendingChatTurn): PendingChatTurn {
  return { userMessage: { ...turn.userMessage, sendStatus: 'pending' }, replyId: turn.replyId };
}

function trimMessages(messages: ChatMessageV1[], sessionId: string): ChatRequestMessage[] {
  const candidates = messages
    .filter((message) => message.sessionId === sessionId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .slice(-CHAT_MESSAGE_LIMIT);
  const selected: ChatMessageV1[] = [];
  let remaining = CHAT_CHARACTER_LIMIT;

  for (let index = candidates.length - 1; index >= 0 && remaining > 0; index -= 1) {
    const message = candidates[index];
    if (message.text.length <= remaining) {
      selected.unshift(message);
      remaining -= message.text.length;
      continue;
    }
    selected.unshift({ ...message, text: message.text.slice(-remaining) });
    remaining = 0;
  }

  return selected.map(({ id, role, origin, trigger, text, createdAt }) => ({ id, role, origin, trigger, text, createdAt }));
}

function compactContext(context: CoachingContextV1): CompactCoachingContextV1 {
  const base: CompactCoachingContextV1 = {
    contextVersion: context.contextVersion,
    contentTrust: context.contentTrust,
    generatedAt: context.generatedAt,
    profile: {
      id: context.profile.id,
      revision: context.profile.revision,
      goals: context.profile.goals,
      constraints: context.profile.constraints,
      preferences: context.profile.preferences,
    },
    recentCheckIns: context.profile.consent.includeCheckIns ? context.recentCheckIns : [],
    priorReviewDecision: context.priorReviewDecision,
  };
  if (!context.profile.consent.shareWorkoutHistory) return base;
  return {
    ...base,
    workout: {
      currentRoutine: context.currentRoutine,
      metrics: context.metrics,
      evidenceWorkouts: context.evidenceWorkouts,
      truncation: context.truncation,
    },
  };
}

export function buildChatRequest(input: {
  sessionId: string;
  replyId: string;
  messages: ChatMessageV1[];
  context: CoachingContextV1;
  memories: CoachMemoryV1[];
  summaries: CoachSessionSummaryV1[];
  memoryEpisodes?: CoachMemoryEpisodeV1[];
  factEvidence?: CoachFactEvidenceV1[];
  now: string;
  memoryBudget?: number;
}): BuildChatRequestResult {
  if (!input.context.profile.consent.coachingEnabled) return { ok: false, errors: ['Chat requires explicit coaching consent.'] };
  const episodes = selectEpisodesForPrompt(input.summaries, input.now);
  const messages = trimMessages(input.messages, input.sessionId);
  const query = [...messages].reverse().find((message) => message.role === 'user')?.text ?? '';
  const memoryRetrieval = retrieveCoachMemory({ query, memories: input.memories, episodes: input.memoryEpisodes ?? [], evidence: input.factEvidence ?? [], asOf: input.now });
  const selectedMemories = selectMemoriesForPrompt(input.memories, input.memoryBudget ?? CHAT_MEMORY_BUDGET);
  return {
    ok: true,
    value: {
      sessionId: input.sessionId,
      replyId: input.replyId,
      messages,
      context: compactContext(input.context),
      // Omitted memories remain available through the server-side search tool. Sending
      // their complete payloads (and every scored trace row) makes long-lived accounts
      // exceed the Edge Function request limit without improving the model prompt.
      memories: { ...selectedMemories, omitted: [] },
      memoryRetrieval: { ...memoryRetrieval, trace: memoryRetrieval.trace.filter((item) => item.injected) },
      episodes: {
        recent: episodes.recent.map(({ openThreads: _openThreads, updatedAt: _updatedAt, ...summary }) => summary),
        openThreads: episodes.openThreads,
        index: episodes.index,
        indexOmittedCount: episodes.indexOmittedCount,
      },
    },
  };
}

export function validateChatResponse(input: unknown, memories: CoachMemoryV1[], summaries: CoachSessionSummaryV1[]): ChatResponseValidationResult {
  if (!isRecord(input)) return { ok: false, errors: ['Chat response must be an object.'] };
  const errors: string[] = [];
  if (typeof input.reply !== 'string' || !input.reply.trim()) errors.push('reply is required.');
  if (input.traceId !== null && (typeof input.traceId !== 'string' || !input.traceId.trim())) errors.push('traceId must be a non-empty string or null.');

  const memoryResult = validateMemoryOps(input.memoryOps, memories.map((memory) => memory.id));
  if (!memoryResult.ok) errors.push(...memoryResult.errors.map((error) => `memoryOps: ${error}`));
  const threadResult = validateThreadOps(input.threadOps, summaries);
  if (!threadResult.ok) errors.push(...threadResult.errors.map((error) => `threadOps: ${error}`));

  return errors.length ? { ok: false, errors } : {
    ok: true,
    value: {
      reply: input.reply as string,
      memoryOps: memoryResult.ok ? memoryResult.value : [],
      threadOps: threadResult.ok ? threadResult.value : [],
      traceId: input.traceId as string | null,
    },
  };
}
