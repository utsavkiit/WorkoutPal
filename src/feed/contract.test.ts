import test from "node:test";
import assert from "node:assert/strict";
import { FeedCardWireV1, validateFeedCardWire } from "./contract";
import { PUBLISHED_FEED_PAYLOADS } from "./publishedPayloads";

function validCard(overrides: Partial<FeedCardWireV1> = {}): FeedCardWireV1 {
  return {
    schema_version: 1,
    category: "strength_progress",
    headline: "Your back squat is getting heavier",
    summary: "You increased your logged squat weight from 25 to 45 lb.",
    metric: { label: "Increase", value: 80, unit: "%", prefix: "+", trend: "up" },
    visualization: {
      type: "bar_chart",
      title: "Back squat progression",
      unit: "lb",
      series: [{ label: "Working weight", points: [{ label: "Nov 26", value: 25 }, { label: "Dec 1", value: 45 }] }],
    },
    evidence: { exercise: "Back Squat", previous_weight: 25, current_weight: 45, unit: "lb" },
    sources: ["workout_pal"],
    insight_key: "back_squat_2026-11-26_2026-12-01",
    period_start: "2026-11-26",
    period_end: "2026-12-01",
    ...overrides,
  };
}

test("accepts a fully specified v1 card", () => {
  const result = validateFeedCardWire(validCard());
  assert.equal(result.ok, true);
});

test("rejects an unsupported schema_version", () => {
  const result = validateFeedCardWire(validCard({ schema_version: 2 as 1 }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /schema_version/);
});

test("rejects missing required fields", () => {
  const { headline: _h, ...rest } = validCard();
  const result = validateFeedCardWire(rest);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /headline/);
});

test("rejects markup in text fields", () => {
  const result = validateFeedCardWire(validCard({ headline: "<b>hi</b>" }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /markup/);
});

test("rejects an insight_key with spaces", () => {
  const result = validateFeedCardWire(validCard({ insight_key: "bad key" }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /insight_key/);
});

test("rejects a period_end before period_start", () => {
  const result = validateFeedCardWire(validCard({ period_start: "2026-12-10", period_end: "2026-12-01" }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /period/);
});

test("accepts all seven render shapes via their source fields", () => {
  // metric-only
  assert.equal(validateFeedCardWire(validCard({ visualization: null })).ok, true);
  // text-only
  assert.equal(validateFeedCardWire(validCard({ metric: null, visualization: null })).ok, true);
  // bar_chart
  assert.equal(validateFeedCardWire(validCard()).ok, true);
  // line_chart
  assert.equal(validateFeedCardWire(validCard({ visualization: { type: "line_chart", series: [{ label: "HR", points: [{ label: "a", value: 60 }, { label: "b", value: 58 }] }] } })).ok, true);
  // comparison
  assert.equal(validateFeedCardWire(validCard({ visualization: { type: "comparison", items: [{ label: "A", value: 1 }, { label: "B", value: 2 }] } })).ok, true);
  // stacked_bar
  assert.equal(validateFeedCardWire(validCard({ visualization: { type: "stacked_bar", bars: [{ label: "W1", segments: [{ label: "Push", value: 3 }, { label: "Pull", value: 2 }] }] } })).ok, true);
  // progress
  assert.equal(validateFeedCardWire(validCard({ visualization: { type: "progress", value: 50, target: 100 } })).ok, true);
});

test("rejects malformed metric values", () => {
  const result = validateFeedCardWire(validCard({ metric: { label: "x", value: Number.NaN, unit: "" } }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /metric\.value/);
});

test("degrades unknown visualization types instead of rejecting the card", () => {
  const result = validateFeedCardWire(validCard({ visualization: { type: "pie_chart" } as never }));
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.value.visualization, null);
});

test("allows unknown categories (forward-compatible)", () => {
  const result = validateFeedCardWire(validCard({ category: "some_future_category" }));
  assert.equal(result.ok, true);
});

test("rejects non-scalar evidence values", () => {
  const result = validateFeedCardWire(validCard({ evidence: { nested: { a: 1 } as never } }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /evidence/);
});

test("accepts and preserves bounded scalar evidence arrays", () => {
  const result = validateFeedCardWire(
    validCard({
      evidence: {
        session_ids: ["de7f0192-00da-4fa2-bf87-7e673a4fc14c", "b7bec097-7462-479b-9c56-289ed30cb1da"],
        lifting_dates: ["2026-11-16", "2026-11-17"],
        mixed: [80, true, null, "lb"],
        scalar: 3,
      },
    }),
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.value.evidence.session_ids, ["de7f0192-00da-4fa2-bf87-7e673a4fc14c", "b7bec097-7462-479b-9c56-289ed30cb1da"]);
    assert.deepEqual(result.value.evidence.lifting_dates, ["2026-11-16", "2026-11-17"]);
    assert.deepEqual(result.value.evidence.mixed, [80, true, null, "lb"]);
  }
});

test("every captured published card validates, including the four array-evidence cards", () => {
  assert.equal(PUBLISHED_FEED_PAYLOADS.length, 7);
  const arrayEvidenceCards: string[] = [];
  for (const card of PUBLISHED_FEED_PAYLOADS) {
    const result = validateFeedCardWire(card.payload);
    assert.equal(result.ok, true, `${card.id}: ${result.ok ? "" : result.errors.join(" ")}`);
    if (result.ok && Object.values(result.value.evidence).some(Array.isArray)) arrayEvidenceCards.push(card.id);
  }
  assert.deepEqual(arrayEvidenceCards.sort(), [
    "00124aee-cfaa-4006-b468-62224c9bb0c8",
    "898d5908-122c-4c2c-97c4-c377959b32ce",
    "bb323188-69d9-4c44-a905-794ed9ec1e61",
    "dc2a0c94-a050-464b-b27f-6fff24be120a",
  ]);
});

test("rejects oversized, nested, or markup-bearing evidence arrays", () => {
  const oversized = Array.from({ length: 21 }, (_, i) => `id-${i}`);
  const longItem = ["x".repeat(121)];
  const markup = ["<script>alert(1)</script>"];
  const nested = [[1, 2]];
  for (const evidence of [oversized, longItem, markup, nested]) {
    const result = validateFeedCardWire(validCard({ evidence: { provenance: evidence as never } }));
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(evidence).slice(0, 60)}`);
    if (!result.ok) assert.match(result.errors.join(" "), /evidence\.provenance/);
  }
});

test("rejects empty or oversized sources", () => {
  assert.equal(validateFeedCardWire(validCard({ sources: [] })).ok, false);
  const many = Array.from({ length: 9 }, (_, i) => `s${i}`);
  assert.equal(validateFeedCardWire(validCard({ sources: many })).ok, false);
});

test("rejects unknown top-level fields", () => {
  const result = validateFeedCardWire({ ...validCard(), code: "alert(1)" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /Unsupported field/);
});
