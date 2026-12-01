export type MemoryCategory = 'goal' | 'preference' | 'injury' | 'constraint' | 'schedule' | 'equipment' | 'personal' | 'other';

export interface CoachMemoryV1 {
  id: string;
  category: MemoryCategory;
  text: string;
  status: 'active' | 'archived';
  source: 'chat' | 'user';
  sourceTraceId: string | null;
  reviewAfter: string | null;
  confidence?: number;
  validFrom?: string;
  validTo?: string | null;
  lastConfirmedAt?: string;
  supersedesId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MemoryOp =
  | { type: 'save'; category: MemoryCategory; text: string; reviewAfter?: string | null }
  | { type: 'update'; id: string; text?: string; category?: string; reviewAfter?: string | null }
  | { type: 'forget'; id: string };

export type MemoryOpsValidationResult =
  | { ok: true; value: MemoryOp[] }
  | { ok: false; errors: string[] };

const memoryCategories: MemoryCategory[] = ['goal', 'preference', 'injury', 'constraint', 'schedule', 'equipment', 'personal', 'other'];
const priorityCategories = new Set<MemoryCategory>(['injury', 'goal', 'constraint']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMemoryCategory(value: unknown): value is MemoryCategory {
  return typeof value === 'string' && memoryCategories.includes(value as MemoryCategory);
}

function isDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateText(value: unknown, path: string, errors: string[]) {
  if (typeof value !== 'string' || !value.trim()) {
    errors.push(`${path} is required.`);
    return;
  }
  if (value.trim().length > 280) errors.push(`${path} must be 280 characters or fewer.`);
}

function validateReviewAfter(value: unknown, path: string, errors: string[]) {
  if (value !== null && !isDateOnly(value)) errors.push(`${path} must be a YYYY-MM-DD date or null.`);
}

export function validateMemoryOps(ops: unknown, existingIds: Iterable<string>, limit = 5): MemoryOpsValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(ops)) return { ok: false, errors: ['Memory operations must be an array.'] };
  if (!Number.isInteger(limit) || limit < 1) errors.push('Memory operation limit must be a positive integer.');
  if (ops.length > limit) errors.push(`Memory operations must contain at most ${limit} items.`);
  const knownIds = new Set(existingIds);

  ops.forEach((op, index) => {
    const path = `ops[${index}]`;
    if (!isRecord(op)) {
      errors.push(`${path} must be an object.`);
      return;
    }
    if (op.type === 'save') {
      if (!isMemoryCategory(op.category)) errors.push(`${path}.category is invalid.`);
      validateText(op.text, `${path}.text`, errors);
      if ('reviewAfter' in op) validateReviewAfter(op.reviewAfter, `${path}.reviewAfter`, errors);
      return;
    }
    if (op.type === 'update') {
      if (typeof op.id !== 'string' || !op.id.trim()) errors.push(`${path}.id is required.`);
      else if (!knownIds.has(op.id)) errors.push(`${path}.id is unknown.`);
      if ('text' in op) validateText(op.text, `${path}.text`, errors);
      if ('category' in op && !isMemoryCategory(op.category)) errors.push(`${path}.category is invalid.`);
      if ('reviewAfter' in op) validateReviewAfter(op.reviewAfter, `${path}.reviewAfter`, errors);
      return;
    }
    if (op.type === 'forget') {
      if (typeof op.id !== 'string' || !op.id.trim()) errors.push(`${path}.id is required.`);
      else if (!knownIds.has(op.id)) errors.push(`${path}.id is unknown.`);
      return;
    }
    errors.push(`${path}.type is invalid.`);
  });

  return errors.length ? { ok: false, errors } : { ok: true, value: ops as MemoryOp[] };
}

function normalizeText(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function applyMemoryOps(memories: CoachMemoryV1[], ops: MemoryOp[], now: string, makeId: () => string): CoachMemoryV1[] {
  return ops.reduce<CoachMemoryV1[]>((current, op) => {
    if (op.type === 'save') {
      const existingIndex = current.findIndex((memory) => normalizeText(memory.text) === normalizeText(op.text));
      if (existingIndex >= 0) {
        return current.map((memory, index) => index === existingIndex ? {
          ...memory,
          category: op.category,
          text: op.text,
          reviewAfter: op.reviewAfter === undefined ? memory.reviewAfter : op.reviewAfter,
          updatedAt: now,
        } : memory);
      }
      return [...current, {
        id: makeId(),
        category: op.category,
        text: op.text,
        status: 'active',
        source: 'chat',
        sourceTraceId: null,
        reviewAfter: op.reviewAfter ?? null,
        createdAt: now,
        updatedAt: now,
      }];
    }
    if (op.type === 'update') {
      return current.map((memory) => memory.id === op.id ? {
        ...memory,
        text: op.text === undefined ? memory.text : op.text,
        category: isMemoryCategory(op.category) ? op.category : memory.category,
        reviewAfter: op.reviewAfter === undefined ? memory.reviewAfter : op.reviewAfter,
        updatedAt: now,
      } : memory);
    }
    return current.filter((memory) => memory.id !== op.id);
  }, memories);
}

export function invertMemoryOp(op: MemoryOp, memoriesBefore: CoachMemoryV1[], createdId?: string): MemoryOp {
  if (op.type === 'save') {
    const previous = memoriesBefore.find((memory) => normalizeText(memory.text) === normalizeText(op.text));
    if (previous) return { type: 'update', id: previous.id, text: previous.text, category: previous.category, reviewAfter: previous.reviewAfter };
    if (!createdId) throw new Error('createdId is required to invert a save that created a memory.');
    return { type: 'forget', id: createdId };
  }
  const previous = memoriesBefore.find((memory) => memory.id === op.id);
  if (!previous) throw new Error(`Cannot invert ${op.type} for unknown memory ${op.id}.`);
  if (op.type === 'update') return { type: 'update', id: previous.id, text: previous.text, category: previous.category, reviewAfter: previous.reviewAfter };
  return { type: 'save', category: previous.category, text: previous.text, reviewAfter: previous.reviewAfter };
}

export function isDueForReview(memory: CoachMemoryV1, today: string) {
  return memory.status === 'active' && memory.reviewAfter !== null && memory.reviewAfter <= today;
}

export function selectMemoriesForPrompt(memories: CoachMemoryV1[], budget: number) {
  const active = memories.filter((memory) => memory.status === 'active');
  const recentFirst = (a: CoachMemoryV1, b: CoachMemoryV1) => b.updatedAt.localeCompare(a.updatedAt);
  const priority = active.filter((memory) => priorityCategories.has(memory.category)).sort(recentFirst);
  const remaining = active.filter((memory) => !priorityCategories.has(memory.category)).sort(recentFirst);
  const available = Math.max(0, Math.floor(budget) - priority.length);
  const included = [...priority, ...remaining.slice(0, available)];
  const omitted = remaining.slice(available);
  return { included, omitted, omittedCount: omitted.length };
}
