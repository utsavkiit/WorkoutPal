import { CoachMemoryV1, MemoryCategory } from './memory';

export interface CoachMemoryEpisodeV1 {
  id: string;
  sessionId: string;
  sourceMessageIds: string[];
  text: string;
  salience: 1 | 2 | 3 | 4 | 5;
  createdAt: string;
  consolidatedAt: string | null;
  archivedAt: string | null;
}

export interface CoachMemoryCandidateV1 {
  id: string;
  category: MemoryCategory;
  text: string;
  extractionConfidence: number;
  source: 'explicit' | 'inferred';
  status: 'pending' | 'promoted' | 'rejected' | 'conflict';
  effectiveDate: string | null;
  evidenceEpisodeIds: string[];
  promotedFactId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CoachFactEvidenceV1 {
  factId: string;
  episodeId: string;
  candidateId: string;
  createdAt: string;
}

export interface MemoryRetrievalTraceEntry {
  id: string;
  kind: 'fact' | 'episode';
  score: number;
  injected: boolean;
  evidenceCount?: number;
}

const boundedConfidence = (value: number) => Math.max(0, Math.min(1, value));
const normalized = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
const tokens = (value: string) => new Set(normalized(value).split(/[^a-z0-9]+/).filter((token) => token.length > 2));

function similarity(left: string, right: string) {
  const a = tokens(left); const b = tokens(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap += 1;
  return overlap / Math.sqrt(a.size * b.size);
}

export function episodeSalience(text: string, memoryOperationCount: number): 1 | 2 | 3 | 4 | 5 {
  if (memoryOperationCount > 0 || /pain|injur|goal|remember|constraint/i.test(text)) return 5;
  if (/prefer|schedule|equipment|progress|failed|stuck/i.test(text)) return 4;
  if (text.trim().length > 240) return 3;
  return 2;
}

export function candidateFromMemoryOperation(input: {
  id: string;
  category: MemoryCategory;
  text: string;
  episodeId: string;
  createdAt: string;
  explicit?: boolean;
  extractionConfidence?: number;
  effectiveDate?: string | null;
}): CoachMemoryCandidateV1 {
  return {
    id: input.id,
    category: input.category,
    text: input.text.trim(),
    extractionConfidence: boundedConfidence(input.extractionConfidence ?? (input.explicit ? 0.98 : 0.65)),
    source: input.explicit ? 'explicit' : 'inferred',
    status: 'pending',
    effectiveDate: input.effectiveDate ?? null,
    evidenceEpisodeIds: [input.episodeId],
    promotedFactId: null,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

export function reconcileMemoryCandidates(input: {
  memories: CoachMemoryV1[];
  candidates: CoachMemoryCandidateV1[];
  now: string;
  makeId: () => string;
}): { memories: CoachMemoryV1[]; candidates: CoachMemoryCandidateV1[]; evidence: CoachFactEvidenceV1[] } {
  const memories = [...input.memories];
  const candidates = input.candidates.map((candidate) => ({ ...candidate, evidenceEpisodeIds: [...candidate.evidenceEpisodeIds] }));
  const evidence: CoachFactEvidenceV1[] = [];
  const groups = new Map<string, CoachMemoryCandidateV1[]>();
  for (const candidate of candidates.filter((item) => item.status === 'pending')) {
    const key = `${candidate.category}:${normalized(candidate.text)}`;
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }

  for (const group of groups.values()) {
    const exemplar = group[0];
    const existing = memories.find((memory) => memory.status === 'active' && normalized(memory.text) === normalized(exemplar.text));
    const episodeIds = [...new Set(group.flatMap((candidate) => candidate.evidenceEpisodeIds))];
    const confidence = 1 - group.reduce((remaining, candidate) => remaining * (1 - candidate.extractionConfidence), 1);
    const shouldPromote = !!existing || group.some((candidate) => candidate.source === 'explicit') || episodeIds.length >= 2 || confidence >= 0.9;
    if (!shouldPromote) continue;

    const factId = existing?.id ?? input.makeId();
    if (existing) {
      const index = memories.findIndex((memory) => memory.id === existing.id);
      memories[index] = {
        ...existing,
        confidence: Math.max(existing.confidence ?? 0.5, boundedConfidence(confidence)),
        lastConfirmedAt: input.now,
        updatedAt: input.now,
      };
    } else {
      memories.push({
        id: factId,
        category: exemplar.category,
        text: exemplar.text,
        status: 'active',
        source: exemplar.source === 'explicit' ? 'user' : 'chat',
        sourceTraceId: null,
        reviewAfter: null,
        confidence: boundedConfidence(confidence),
        validFrom: exemplar.effectiveDate ?? input.now.slice(0, 10),
        validTo: null,
        lastConfirmedAt: input.now,
        supersedesId: null,
        createdAt: input.now,
        updatedAt: input.now,
      });
    }
    for (const candidate of group) {
      candidate.status = 'promoted';
      candidate.promotedFactId = factId;
      candidate.updatedAt = input.now;
      for (const episodeId of candidate.evidenceEpisodeIds) evidence.push({ factId, episodeId, candidateId: candidate.id, createdAt: input.now });
    }
  }
  return { memories, candidates, evidence };
}

export function retrieveCoachMemory(input: {
  query: string;
  memories: CoachMemoryV1[];
  episodes: CoachMemoryEpisodeV1[];
  evidence: CoachFactEvidenceV1[];
  asOf: string;
  factLimit?: number;
  episodeLimit?: number;
}) {
  const asOfDate = input.asOf.slice(0, 10);
  const asOfMs = Date.parse(input.asOf);
  const facts = input.memories
    .filter((fact) => fact.status === 'active' && (!fact.validFrom || fact.validFrom <= asOfDate) && (!fact.validTo || asOfDate < fact.validTo))
    .map((fact) => ({ fact, score: similarity(input.query, fact.text) * (fact.confidence ?? 1) }))
    .sort((a, b) => b.score - a.score || b.fact.updatedAt.localeCompare(a.fact.updatedAt));
  const episodes = input.episodes
    .filter((episode) => !episode.archivedAt)
    .map((episode) => {
      const ageDays = Math.max(0, (asOfMs - Date.parse(episode.createdAt)) / 86_400_000);
      const recency = Math.pow(0.5, ageDays / 30);
      return { episode, score: 0.6 * similarity(input.query, episode.text) + 0.25 * recency + 0.15 * (episode.salience / 5) };
    })
    .sort((a, b) => b.score - a.score || b.episode.createdAt.localeCompare(a.episode.createdAt));
  const selectedFacts = facts.slice(0, input.factLimit ?? 12);
  const selectedEpisodes = episodes.slice(0, input.episodeLimit ?? 6);
  const selected = new Set([...selectedFacts.map(({ fact }) => fact.id), ...selectedEpisodes.map(({ episode }) => episode.id)]);
  return {
    facts: selectedFacts.map(({ fact }) => fact),
    episodes: selectedEpisodes.map(({ episode }) => episode),
    trace: [
      ...facts.map(({ fact, score }) => ({ id: fact.id, kind: 'fact' as const, score, injected: selected.has(fact.id), evidenceCount: input.evidence.filter((item) => item.factId === fact.id).length })),
      ...episodes.map(({ episode, score }) => ({ id: episode.id, kind: 'episode' as const, score, injected: selected.has(episode.id) })),
    ] satisfies MemoryRetrievalTraceEntry[],
  };
}
