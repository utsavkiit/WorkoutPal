export interface CoachOpenThreadV1 {
  id: string;
  text: string;
  followUpAfter: string | null;
  resolvedAt: string | null;
}

export interface CoachSessionSummaryV1 {
  id: string;
  startedAt: string;
  endedAt: string;
  summary: string;
  topics: string[];
  openThreads: CoachOpenThreadV1[];
  updatedAt: string;
}

export type ThreadOp = { type: 'resolve_thread'; summaryId: string; threadId: string };

export type EpisodeThreadRef = CoachOpenThreadV1 & { summaryId: string };

export interface EpisodeIndexEntry {
  id: string;
  startedAt: string;
  endedAt: string;
  topics: string[];
}

export type SessionSummaryValidationResult =
  | { ok: true; value: CoachSessionSummaryV1 }
  | { ok: false; errors: string[] };

export type ThreadOpsValidationResult =
  | { ok: true; value: ThreadOp[] }
  | { ok: false; errors: string[] };

export const SUMMARY_MAX_CHARS = 600;
export const TOPICS_MAX = 5;
export const TOPIC_MAX_CHARS = 80;
export const THREADS_MAX = 5;
export const THREAD_TEXT_MAX_CHARS = 200;
export const RECENT_EPISODES = 3;
export const OPEN_THREAD_MAX_AGE_DAYS = 30;
export const EPISODE_INDEX_MAX = 50;

const dayMs = 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
}

function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function requiredText(value: unknown, path: string, maximum: number, errors: string[]): value is string {
  if (typeof value !== 'string' || !value.trim()) {
    errors.push(`${path} is required.`);
    return false;
  }
  if (value.trim().length > maximum) errors.push(`${path} must be ${maximum} characters or fewer.`);
  return true;
}

function validateThread(value: unknown, path: string, errors: string[]): string | null {
  if (!isRecord(value)) {
    errors.push(`${path} must be an object.`);
    return null;
  }
  const hasId = requiredText(value.id, `${path}.id`, 80, errors);
  requiredText(value.text, `${path}.text`, THREAD_TEXT_MAX_CHARS, errors);
  if (value.followUpAfter !== null && !isDateOnly(value.followUpAfter)) errors.push(`${path}.followUpAfter must be a YYYY-MM-DD date or null.`);
  if (value.resolvedAt !== null && !isIsoTimestamp(value.resolvedAt)) errors.push(`${path}.resolvedAt must be an ISO timestamp or null.`);
  return hasId ? value.id as string : null;
}

export function validateSessionSummary(input: unknown): SessionSummaryValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ['Session summary must be an object.'] };

  requiredText(input.id, 'id', 80, errors);
  if (!isIsoTimestamp(input.startedAt)) errors.push('startedAt must be an ISO timestamp.');
  if (!isIsoTimestamp(input.endedAt)) errors.push('endedAt must be an ISO timestamp.');
  if (!isIsoTimestamp(input.updatedAt)) errors.push('updatedAt must be an ISO timestamp.');
  if (isIsoTimestamp(input.startedAt) && isIsoTimestamp(input.endedAt) && Date.parse(input.endedAt) < Date.parse(input.startedAt)) {
    errors.push('endedAt must not be before startedAt.');
  }
  requiredText(input.summary, 'summary', SUMMARY_MAX_CHARS, errors);

  if (!Array.isArray(input.topics)) {
    errors.push('topics must be an array.');
  } else {
    if (input.topics.length > TOPICS_MAX) errors.push(`topics must contain at most ${TOPICS_MAX} items.`);
    input.topics.forEach((topic, index) => requiredText(topic, `topics[${index}]`, TOPIC_MAX_CHARS, errors));
  }

  if (!Array.isArray(input.openThreads)) {
    errors.push('openThreads must be an array.');
  } else {
    if (input.openThreads.length > THREADS_MAX) errors.push(`openThreads must contain at most ${THREADS_MAX} items.`);
    const ids = new Set<string>();
    input.openThreads.forEach((thread, index) => {
      const id = validateThread(thread, `openThreads[${index}]`, errors);
      if (id === null) return;
      if (ids.has(id)) errors.push(`openThreads[${index}].id must be unique.`);
      ids.add(id);
    });
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: input as unknown as CoachSessionSummaryV1 };
}

export function validateThreadOps(ops: unknown, summaries: CoachSessionSummaryV1[]): ThreadOpsValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(ops)) return { ok: false, errors: ['Thread operations must be an array.'] };
  const threadIdsBySummary = new Map(summaries.map((summary) => [summary.id, new Set(summary.openThreads.map((thread) => thread.id))]));

  ops.forEach((op, index) => {
    const path = `ops[${index}]`;
    if (!isRecord(op)) {
      errors.push(`${path} must be an object.`);
      return;
    }
    if (op.type !== 'resolve_thread') {
      errors.push(`${path}.type is invalid.`);
      return;
    }
    if (typeof op.summaryId !== 'string' || !op.summaryId.trim()) {
      errors.push(`${path}.summaryId is required.`);
      return;
    }
    const threadIds = threadIdsBySummary.get(op.summaryId);
    if (!threadIds) {
      errors.push(`${path}.summaryId is unknown.`);
      return;
    }
    if (typeof op.threadId !== 'string' || !op.threadId.trim()) errors.push(`${path}.threadId is required.`);
    else if (!threadIds.has(op.threadId)) errors.push(`${path}.threadId is unknown.`);
  });

  return errors.length ? { ok: false, errors } : { ok: true, value: ops as ThreadOp[] };
}

export function applyThreadOps(summaries: CoachSessionSummaryV1[], ops: ThreadOp[], now: string): CoachSessionSummaryV1[] {
  return ops.reduce<CoachSessionSummaryV1[]>((current, op) => current.map((summary) => {
    if (summary.id !== op.summaryId) return summary;
    const target = summary.openThreads.find((thread) => thread.id === op.threadId);
    if (!target || target.resolvedAt !== null) return summary;
    return {
      ...summary,
      openThreads: summary.openThreads.map((thread) => thread.id === op.threadId ? { ...thread, resolvedAt: now } : thread),
      updatedAt: now,
    };
  }), summaries);
}

function mostRecentFirst(a: CoachSessionSummaryV1, b: CoachSessionSummaryV1) {
  return Date.parse(b.endedAt) - Date.parse(a.endedAt) || a.id.localeCompare(b.id);
}

function threadRefs(summary: CoachSessionSummaryV1): EpisodeThreadRef[] {
  return summary.openThreads.map((thread) => ({ ...thread, summaryId: summary.id }));
}

export function isThreadDue(thread: CoachOpenThreadV1, today: string) {
  return thread.resolvedAt === null && thread.followUpAfter !== null && thread.followUpAfter <= today;
}

export function dueThreads(summaries: CoachSessionSummaryV1[], today: string): EpisodeThreadRef[] {
  return summaries
    .flatMap(threadRefs)
    .filter((thread) => isThreadDue(thread, today))
    .sort((a, b) => (a.followUpAfter as string).localeCompare(b.followUpAfter as string) || a.summaryId.localeCompare(b.summaryId) || a.id.localeCompare(b.id));
}

export function selectEpisodesForPrompt(summaries: CoachSessionSummaryV1[], now: string) {
  const sorted = [...summaries].sort(mostRecentFirst);
  const cutoff = Date.parse(now) - OPEN_THREAD_MAX_AGE_DAYS * dayMs;
  const recent = sorted.slice(0, RECENT_EPISODES);
  const openThreads = sorted
    .filter((summary) => Date.parse(summary.endedAt) > cutoff)
    .flatMap(threadRefs)
    .filter((thread) => thread.resolvedAt === null);
  const index: EpisodeIndexEntry[] = sorted.slice(0, EPISODE_INDEX_MAX).map((summary) => ({
    id: summary.id,
    startedAt: summary.startedAt,
    endedAt: summary.endedAt,
    topics: summary.topics,
  }));
  return { recent, openThreads, index, indexOmittedCount: Math.max(0, sorted.length - EPISODE_INDEX_MAX) };
}
