// Versioned card contract for the personalized fitness news feed (WP-039).
//
// An external agent produces the *wire* shape (`FeedCardWireV1`, snake_case,
// matching the Supabase columns and the illustrative payload). Supabase binds
// storage identity (`id`, `owner_id`, `created_at`, `published_at`,
// `archived_at`). The app validates the wire shape, then maps it to the
// camelCase `FitnessFeedCard` model for rendering.
//
// Validation is strict: exact key whitelists, enum checks, string-length caps,
// finite-number checks, bounded scalar arrays, and a `<`/`>` guard mean an agent
// can never smuggle executable code, HTML, or UI markup. Unknown `category`
// values remain valid (rendering degrades gracefully); unknown
// `visualization.type` values degrade to metric/text rendering; unsupported
// `schema_version` values are rejected.

export const FEED_CARD_SCHEMA_VERSION = 1 as const;

export const FEED_CATEGORIES = [
  "strength_progress",
  "hidden_patterns",
  "recovery",
  "correlations",
  "milestones",
  "training_balance",
  "cardio",
  "interesting_facts",
] as const;

export type FeedTrend = "up" | "down" | "flat";

export interface FeedMetric {
  label: string;
  value: number;
  unit: string;
  prefix?: string;
  trend?: FeedTrend;
}

export interface FeedPoint {
  label: string;
  value: number;
}

export interface FeedSeries {
  label: string;
  points: FeedPoint[];
}

export type FeedVisualization =
  | { type: "bar_chart"; title?: string; unit?: string; series: FeedSeries[] }
  | { type: "line_chart"; title?: string; unit?: string; series: FeedSeries[] }
  | { type: "comparison"; title?: string; unit?: string; items: { label: string; value: number }[] }
  | { type: "stacked_bar"; title?: string; unit?: string; bars: { label: string; segments: { label: string; value: number }[] }[] }
  | { type: "progress"; title?: string; value: number; target: number; unit?: string };

export interface FeedCardWireV1 {
  schema_version: typeof FEED_CARD_SCHEMA_VERSION;
  category: string;
  headline: string;
  summary: string;
  metric: FeedMetric | null;
  visualization: FeedVisualization | null;
  evidence: FeedEvidence;
  sources: string[];
  insight_key: string;
  period_start: string | null;
  period_end: string | null;
}

export type FeedEvidenceScalar = string | number | boolean | null;
// Evidence values are deliberately scalar or a flat array of scalars. The
// publisher needs arrays for provenance lists (session ids, lifting dates), but
// nested objects/arrays are never accepted.
export type FeedEvidenceValue = FeedEvidenceScalar | FeedEvidenceScalar[];
export type FeedEvidence = Record<string, FeedEvidenceValue>;

export type FeedValidation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const KEY_RE = /^[a-z0-9_]+$/;
const INSIGHT_KEY_RE = /^[A-Za-z0-9._:-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function noMarkup(value: string): boolean {
  return !value.includes("<") && !value.includes(">") && !value.includes("\u0000");
}

function validShortString(value: unknown, max: number, label: string, errors: string[], allowEmpty = false) {
  if (typeof value !== "string") {
    errors.push(`${label} must be a string.`);
    return false;
  }
  if (!allowEmpty && !value.trim()) {
    errors.push(`${label} must be non-empty.`);
    return false;
  }
  if (value.length > max) {
    errors.push(`${label} must be at most ${max} characters.`);
    return false;
  }
  if (!noMarkup(value)) {
    errors.push(`${label} must not contain markup.`);
    return false;
  }
  return true;
}

function validateDate(value: unknown, label: string, errors: string[]): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    errors.push(`${label} must be a YYYY-MM-DD date or null.`);
    return null;
  }
  return value;
}

function validateMetric(value: unknown, errors: string[]): FeedMetric | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) {
    errors.push("metric must be an object or null.");
    return null;
  }
  const allowed = ["label", "value", "unit", "prefix", "trend"];
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(`metric has unsupported field "${key}".`);
  const label = value.label;
  if (typeof label !== "string" || !label.trim() || label.length > 80 || !noMarkup(label)) errors.push("metric.label must be 1–80 characters without markup.");
  if (!isFiniteNumber(value.value)) errors.push("metric.value must be a finite number.");
  const unit = value.unit ?? "";
  if (typeof unit !== "string" || unit.length > 12 || !noMarkup(unit)) errors.push("metric.unit must be a string of at most 12 characters.");
  const prefix = value.prefix;
  if (prefix !== undefined && (typeof prefix !== "string" || prefix.length > 4 || !noMarkup(prefix))) errors.push("metric.prefix must be a string of at most 4 characters.");
  const trend = value.trend;
  if (trend !== undefined && trend !== null && !["up", "down", "flat"].includes(trend as string)) errors.push("metric.trend must be up, down, or flat.");
  return {
    label: typeof label === "string" ? label : "",
    value: isFiniteNumber(value.value) ? value.value : 0,
    unit: typeof unit === "string" ? unit : "",
    prefix: typeof prefix === "string" && prefix ? prefix : undefined,
    trend: typeof trend === "string" ? (trend as FeedTrend) : undefined,
  };
}

function validateSeriesPoints(series: unknown, errors: string[], path: string): FeedSeries[] {
  if (!Array.isArray(series) || series.length < 1 || series.length > 4) {
    errors.push(`${path} must have 1–4 series.`);
    return [];
  }
  let totalPoints = 0;
  const result: FeedSeries[] = [];
  for (const item of series) {
    if (!isRecord(item)) {
      errors.push(`${path} series must be objects.`);
      continue;
    }
    const label = item.label;
    if (typeof label !== "string" || !label.trim() || label.length > 60 || !noMarkup(label)) errors.push(`${path} series.label must be 1–60 characters.`);
    const points = item.points;
    if (!Array.isArray(points) || points.length < 1 || points.length > 12) {
      errors.push(`${path} series.points must have 1–12 points.`);
      continue;
    }
    const outPoints: FeedPoint[] = [];
    for (const point of points) {
      if (!isRecord(point)) {
        errors.push(`${path} points must be objects.`);
        continue;
      }
      if (typeof point.label !== "string" || !point.label.trim() || point.label.length > 60 || !noMarkup(point.label)) errors.push(`${path} point.label must be 1–60 characters.`);
      if (!isFiniteNumber(point.value)) errors.push(`${path} point.value must be a finite number.`);
      outPoints.push({ label: typeof point.label === "string" ? point.label : "", value: isFiniteNumber(point.value) ? point.value : 0 });
    }
    totalPoints += outPoints.length;
    result.push({ label: typeof label === "string" ? label : "", points: outPoints });
  }
  if (totalPoints > 24) errors.push(`${path} may not exceed 24 total points.`);
  return result;
}

function validateVisualization(value: unknown, errors: string[]): FeedVisualization | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) {
    errors.push("visualization must be an object or null.");
    return null;
  }
  const type = value.type;
  if (typeof type !== "string" || !type) {
    errors.push("visualization.type is required.");
    return null;
  }
  const title = value.title;
  if (title !== undefined && (typeof title !== "string" || title.length > 80 || !noMarkup(title))) errors.push("visualization.title must be at most 80 characters.");
  const unit = value.unit;
  if (unit !== undefined && (typeof unit !== "string" || unit.length > 12 || !noMarkup(unit))) errors.push("visualization.unit must be at most 12 characters.");

  if (type === "bar_chart" || type === "line_chart") {
    const series = validateSeriesPoints(value.series, errors, "visualization");
    return { type, title: typeof title === "string" && title ? title : undefined, unit: typeof unit === "string" && unit ? unit : undefined, series } as FeedVisualization;
  }
  if (type === "comparison") {
    const items = value.items;
    if (!Array.isArray(items) || items.length < 2 || items.length > 8) {
      errors.push("visualization.items must have 2–8 items.");
      return { type, title: undefined, unit: undefined, items: [] } as FeedVisualization;
    }
    const out: { label: string; value: number }[] = [];
    for (const item of items) {
      if (!isRecord(item)) {
        errors.push("visualization.items must be objects.");
        continue;
      }
      if (typeof item.label !== "string" || !item.label.trim() || item.label.length > 60 || !noMarkup(item.label)) errors.push("visualization item.label must be 1–60 characters.");
      if (!isFiniteNumber(item.value)) errors.push("visualization item.value must be a finite number.");
      out.push({ label: typeof item.label === "string" ? item.label : "", value: isFiniteNumber(item.value) ? item.value : 0 });
    }
    return { type, title: typeof title === "string" && title ? title : undefined, unit: typeof unit === "string" && unit ? unit : undefined, items: out } as FeedVisualization;
  }
  if (type === "stacked_bar") {
    const bars = value.bars;
    if (!Array.isArray(bars) || bars.length < 1 || bars.length > 6) {
      errors.push("visualization.bars must have 1–6 bars.");
      return { type, title: undefined, unit: undefined, bars: [] } as FeedVisualization;
    }
    const out: { label: string; segments: { label: string; value: number }[] }[] = [];
    for (const bar of bars) {
      if (!isRecord(bar)) {
        errors.push("visualization.bars must be objects.");
        continue;
      }
      if (typeof bar.label !== "string" || !bar.label.trim() || bar.label.length > 60 || !noMarkup(bar.label)) errors.push("visualization bar.label must be 1–60 characters.");
      const segments = bar.segments;
      if (!Array.isArray(segments) || segments.length < 2 || segments.length > 6) {
        errors.push("visualization bar.segments must have 2–6 segments.");
        continue;
      }
      const segOut: { label: string; value: number }[] = [];
      for (const segment of segments) {
        if (!isRecord(segment)) {
          errors.push("visualization segments must be objects.");
          continue;
        }
        if (typeof segment.label !== "string" || !segment.label.trim() || segment.label.length > 60 || !noMarkup(segment.label)) errors.push("visualization segment.label must be 1–60 characters.");
        if (!isFiniteNumber(segment.value)) errors.push("visualization segment.value must be a finite number.");
        segOut.push({ label: typeof segment.label === "string" ? segment.label : "", value: isFiniteNumber(segment.value) ? segment.value : 0 });
      }
      out.push({ label: typeof bar.label === "string" ? bar.label : "", segments: segOut });
    }
    return { type, title: typeof title === "string" && title ? title : undefined, unit: typeof unit === "string" && unit ? unit : undefined, bars: out } as FeedVisualization;
  }
  if (type === "progress") {
    const val = value.value;
    const target = value.target;
    if (!isFiniteNumber(val) || val < 0) errors.push("visualization.value must be a non-negative finite number.");
    if (!isFiniteNumber(target) || target <= 0) errors.push("visualization.target must be a positive finite number.");
    return {
      type,
      title: typeof title === "string" && title ? title : undefined,
      value: isFiniteNumber(val) ? val : 0,
      target: isFiniteNumber(target) ? target : 1,
      unit: typeof unit === "string" && unit ? unit : undefined,
    } as FeedVisualization;
  }
  // An unknown visualization type is forward-compatible: drop the chart and let
  // the card degrade to its metric/text shape instead of rejecting the card.
  return null;
}
function validateEvidenceScalar(
  item: unknown,
  maxChars: number,
  label: string,
  errors: string[],
): item is FeedEvidenceScalar {
  if (typeof item === "string") {
    if (item.length > maxChars || !noMarkup(item)) {
      errors.push(`${label} must be at most ${maxChars} characters without markup.`);
      return false;
    }
    return true;
  }
  if (typeof item === "boolean" || item === null) return true;
  if (isFiniteNumber(item)) return true;
  errors.push(`${label} must be a string, number, boolean, or null.`);
  return false;
}

const MAX_EVIDENCE_ARRAY_ITEMS = 20;
const MAX_EVIDENCE_ARRAY_ITEM_CHARS = 120;

function validateEvidence(value: unknown, errors: string[]): FeedEvidence {
  if (value === null || value === undefined) return {};
  if (!isRecord(value)) {
    errors.push("evidence must be an object or null.");
    return {};
  }
  const keys = Object.keys(value);
  if (keys.length > 12) errors.push("evidence may have at most 12 fields.");
  const out: FeedEvidence = {};
  for (const key of keys) {
    if (!KEY_RE.test(key) || key.length > 60) {
      errors.push(`evidence key "${key}" is invalid.`);
      continue;
    }
    const item = value[key];
    if (typeof item === "string") {
      if (item.length > 500 || !noMarkup(item)) errors.push(`evidence.${key} must be at most 500 characters without markup.`);
      else out[key] = item;
    } else if (typeof item === "boolean" || item === null) out[key] = item;
    else if (isFiniteNumber(item)) out[key] = item;
    else if (Array.isArray(item)) {
      if (item.length > MAX_EVIDENCE_ARRAY_ITEMS) {
        errors.push(`evidence.${key} may have at most ${MAX_EVIDENCE_ARRAY_ITEMS} items.`);
        continue;
      }
      const items: FeedEvidenceScalar[] = [];
      let valid = true;
      for (let index = 0; index < item.length; index += 1) {
        const entry = item[index];
        if (!validateEvidenceScalar(entry, MAX_EVIDENCE_ARRAY_ITEM_CHARS, `evidence.${key}[${index}]`, errors)) {
          valid = false;
        } else {
          items.push(entry);
        }
      }
      if (valid) out[key] = items;
    } else {
      errors.push(`evidence.${key} must be a string, number, boolean, null, or a flat array of those values.`);
    }
  }
  return out;
}

export function validateFeedCardWire(value: unknown): FeedValidation<FeedCardWireV1> {
  const errors: string[] = [];
  if (!isRecord(value)) return { ok: false, errors: ["Card must be an object."] };

  const allowed = ["schema_version", "category", "headline", "summary", "metric", "visualization", "evidence", "sources", "insight_key", "period_start", "period_end"];
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(`Unsupported field "${key}".`);

  const schemaVersion = value.schema_version;
  if (schemaVersion !== FEED_CARD_SCHEMA_VERSION) errors.push(`schema_version must be ${FEED_CARD_SCHEMA_VERSION}.`);

  const category = value.category;
  if (typeof category !== "string" || !category.trim() || category.length > 40 || !noMarkup(category)) errors.push("category must be 1–40 characters without markup.");

  const headline = value.headline;
  if (typeof headline !== "string" || !headline.trim() || headline.length > 140 || !noMarkup(headline)) errors.push("headline must be 1–140 characters without markup.");

  const summary = value.summary;
  if (typeof summary !== "string" || !summary.trim() || summary.length > 500 || !noMarkup(summary)) errors.push("summary must be 1–500 characters without markup.");

  const insightKey = value.insight_key;
  if (typeof insightKey !== "string" || !INSIGHT_KEY_RE.test(insightKey) || insightKey.length > 120) errors.push("insight_key must be 1–120 characters matching [A-Za-z0-9._:-].");

  const sources = value.sources;
  if (!Array.isArray(sources) || sources.length < 1 || sources.length > 8) {
    errors.push("sources must have 1–8 entries.");
  } else {
    for (const source of sources) {
      if (typeof source !== "string" || !source.trim() || source.length > 40 || !noMarkup(source)) errors.push("each source must be a non-empty string of at most 40 characters.");
    }
  }

  const periodStart = validateDate(value.period_start, "period_start", errors);
  const periodEnd = validateDate(value.period_end, "period_end", errors);
  if (periodStart && periodEnd && periodStart > periodEnd) errors.push("period_end must not precede period_start.");

  const metric = validateMetric(value.metric, errors);
  const visualization = validateVisualization(value.visualization, errors);
  const evidence = validateEvidence(value.evidence, errors);

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      schema_version: FEED_CARD_SCHEMA_VERSION,
      category: category as string,
      headline: headline as string,
      summary: summary as string,
      metric,
      visualization,
      evidence,
      sources: (sources as string[]).filter((s) => typeof s === "string"),
      insight_key: insightKey as string,
      period_start: periodStart,
      period_end: periodEnd,
    },
  };
}
