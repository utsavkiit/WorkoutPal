// App-side model for personalized fitness feed cards (WP-039).
//
// The wire contract (snake_case) lives in ./contract. Supabase binds storage
// identity; this module maps a validated wire card + storage columns into the
// camelCase `FitnessFeedCard` the app renders, and centralizes ordering,
// deduplication, render-shape selection, and category metadata.

import {
  FEED_CATEGORIES,
  FeedCardWireV1,
  FeedEvidence,
  FeedEvidenceValue,
  FeedMetric,
  FeedVisualization,
  FeedValidation,
  validateFeedCardWire,
} from "./contract";

export interface FitnessFeedCard {
  schemaVersion: number;
  id: string;
  ownerId: string | null;
  category: string;
  headline: string;
  summary: string;
  metric: FeedMetric | null;
  visualization: FeedVisualization | null;
  evidence: FeedEvidence;
  sources: string[];
  insightKey: string;
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
  publishedAt: string;
  archivedAt: string | null;
}

export interface FeedCardStorage {
  id: string;
  ownerId: string | null;
  createdAt: string;
  publishedAt: string;
  archivedAt: string | null;
}

export type FeedCardShape =
  | "bar_chart"
  | "line_chart"
  | "comparison"
  | "stacked_bar"
  | "progress"
  | "metric"
  | "text";

export function parseFeedCardPayload(payload: unknown): FeedValidation<FeedCardWireV1> {
  return validateFeedCardWire(payload);
}

export function feedCardFromWire(wire: FeedCardWireV1, storage: FeedCardStorage): FitnessFeedCard {
  return {
    schemaVersion: wire.schema_version,
    id: storage.id,
    ownerId: storage.ownerId,
    category: wire.category,
    headline: wire.headline,
    summary: wire.summary,
    metric: wire.metric,
    visualization: wire.visualization,
    evidence: wire.evidence,
    sources: wire.sources,
    insightKey: wire.insight_key,
    periodStart: wire.period_start,
    periodEnd: wire.period_end,
    createdAt: storage.createdAt,
    publishedAt: storage.publishedAt,
    archivedAt: storage.archivedAt,
  };
}

// Evidence arrays are stored intact and rendered as a compact comma-joined
// list. Null entries are omitted from display but remain in persistence.
export function formatEvidenceValue(value: FeedEvidenceValue): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => (item === null ? "" : String(item)))
      .filter((item) => item !== "")
      .join(", ");
  }
  return value === null ? "" : String(value);
}

// Rendering depends on the visualization type, never the category. Unknown
// visualization types degrade to metric or text so the card still renders.
export function feedCardShape(card: FitnessFeedCard): FeedCardShape {
  const v = card.visualization;
  if (v) {
    switch (v.type) {
      case "bar_chart":
      case "line_chart":
      case "comparison":
      case "stacked_bar":
      case "progress":
        return v.type;
      default:
        return card.metric ? "metric" : "text";
    }
  }
  return card.metric ? "metric" : "text";
}

// Deterministic newest-first ordering: published_at desc, tie-broken by id desc.
export function compareFeedCardsDesc(a: FitnessFeedCard, b: FitnessFeedCard): number {
  const byDate = (b.publishedAt || "").localeCompare(a.publishedAt || "");
  if (byDate !== 0) return byDate;
  return (b.id || "").localeCompare(a.id || "");
}

// Deduplicate by id (authoritative) and, secondarily, by (ownerId, insightKey)
// so an idempotent re-publication never yields a duplicate row.
export function dedupeFeedCards(cards: FitnessFeedCard[]): FitnessFeedCard[] {
  const byId = new Map<string, FitnessFeedCard>();
  const byInsight = new Map<string, FitnessFeedCard>();
  for (const card of cards) {
    if (byId.has(card.id)) continue;
    const insight = `${card.ownerId ?? "local"}:${card.insightKey}`;
    if (byInsight.has(insight)) continue;
    byId.set(card.id, card);
    byInsight.set(insight, card);
  }
  return [...byId.values()].sort(compareFeedCardsDesc);
}

export interface CategoryMeta {
  label: string;
  icon: string; // Ionicons name
}

const CATEGORY_META: Record<string, CategoryMeta> = {
  strength_progress: { label: "Strength progress", icon: "trending-up" },
  hidden_patterns: { label: "Hidden pattern", icon: "search" },
  recovery: { label: "Recovery", icon: "moon" },
  correlations: { label: "Correlation", icon: "git-compare" },
  milestones: { label: "Milestone", icon: "trophy" },
  training_balance: { label: "Training balance", icon: "scale" },
  cardio: { label: "Cardio", icon: "heart" },
  interesting_facts: { label: "Worth knowing", icon: "bulb" },
};

// Unknown categories degrade gracefully to a generic label/icon.
export function categoryMeta(category: string): CategoryMeta {
  return CATEGORY_META[category] ?? { label: "Insight", icon: "sparkles" };
}

export function isKnownCategory(category: string): boolean {
  return (FEED_CATEGORIES as readonly string[]).includes(category);
}
