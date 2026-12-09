import test from "node:test";
import assert from "node:assert/strict";
import { feedCardFromWire, feedCardShape, compareFeedCardsDesc, dedupeFeedCards, categoryMeta, formatEvidenceValue } from "./model";
import { FeedCardWireV1 } from "./contract";
import { FEED_FIXTURE_WIRES, feedFixtureCards } from "./fixtures";

function card(wire: FeedCardWireV1, id: string, publishedAt: string): ReturnType<typeof feedCardFromWire> {
  return feedCardFromWire(wire, { id, ownerId: "u1", createdAt: publishedAt, publishedAt, archivedAt: null });
}

test("feedCardShape maps the seven render shapes independent of category", () => {
  const wire = FEED_FIXTURE_WIRES[0];
  assert.equal(feedCardShape(card(wire, "1", "2026-12-01T00:00:00Z")), "bar_chart");
  assert.equal(feedCardShape(card({ ...wire, visualization: { type: "line_chart", series: wire.visualization!.series }, category: "recovery" }, "2", "2026-12-01T00:00:00Z")), "line_chart");
  assert.equal(feedCardShape(card({ ...wire, visualization: { type: "comparison", items: [{ label: "a", value: 1 }, { label: "b", value: 2 }] } }, "3", "2026-12-01T00:00:00Z")), "comparison");
  assert.equal(feedCardShape(card({ ...wire, visualization: { type: "stacked_bar", bars: [{ label: "w", segments: [{ label: "a", value: 1 }, { label: "b", value: 2 }] }] } }, "4", "2026-12-01T00:00:00Z")), "stacked_bar");
  assert.equal(feedCardShape(card({ ...wire, visualization: { type: "progress", value: 1, target: 2 } }, "5", "2026-12-01T00:00:00Z")), "progress");
  assert.equal(feedCardShape(card({ ...wire, visualization: null }, "6", "2026-12-01T00:00:00Z")), "metric");
  assert.equal(feedCardShape(card({ ...wire, metric: null, visualization: null }, "7", "2026-12-01T00:00:00Z")), "text");
});

test("unknown visualization type degrades to metric or text", () => {
  const wire = FEED_FIXTURE_WIRES[0];
  const unknown = { ...wire, visualization: { type: "pie_chart" } as never };
  assert.equal(feedCardShape(card(unknown, "1", "2026-12-01T00:00:00Z")), "metric");
  assert.equal(feedCardShape(card({ ...unknown, metric: null }, "2", "2026-12-01T00:00:00Z")), "text");
});

test("ordering is newest first with deterministic id tie-break", () => {
  const a = card(FEED_FIXTURE_WIRES[0], "1", "2026-12-01T00:00:00Z");
  const b = card(FEED_FIXTURE_WIRES[0], "2", "2026-12-02T00:00:00Z");
  const c = card(FEED_FIXTURE_WIRES[0], "3", "2026-12-02T00:00:00Z");
  assert.equal(compareFeedCardsDesc(b, a) < 0, true);
  // same date: higher id sorts first (desc)
  assert.equal(compareFeedCardsDesc(c, b) < 0, true);
});

test("dedupeFeedCards removes duplicate ids and insight_keys", () => {
  const cards = feedFixtureCards("2026-12-04T12:00:00.000Z");
  const dupId = { ...cards[0] };
  const dupInsight = { ...cards[1], id: "different-id" };
  const result = dedupeFeedCards([...cards, dupId, dupInsight]);
  assert.equal(result.length, cards.length);
  // newest first preserved
  for (let i = 1; i < result.length; i++) assert.equal(compareFeedCardsDesc(result[i - 1], result[i]) <= 0, true);
});

test("formatEvidenceValue renders scalar arrays as a compact comma-joined list", () => {
  assert.equal(formatEvidenceValue(["a", "b", "c"]), "a, b, c");
  assert.equal(formatEvidenceValue(["2026-11-16", "2026-11-17"]), "2026-11-16, 2026-11-17");
  assert.equal(formatEvidenceValue([1, 2.5, true, null]), "1, 2.5, true");
  assert.equal(formatEvidenceValue([]), "");
  assert.equal(formatEvidenceValue(42), "42");
  assert.equal(formatEvidenceValue("Back Squat"), "Back Squat");
  assert.equal(formatEvidenceValue(null), "");
});

test("categoryMeta maps known categories and degrades unknown ones", () => {
  assert.equal(categoryMeta("strength_progress").label, "Strength progress");
  assert.equal(categoryMeta("recovery").icon, "moon");
  const unknown = categoryMeta("totally_unknown");
  assert.equal(unknown.label, "Insight");
  assert.ok(unknown.icon);
});

test("feedFixtureCards covers the required representative categories", () => {
  const categories = new Set(feedFixtureCards().map((c) => c.category));
  for (const expected of ["strength_progress", "training_balance", "recovery", "milestones", "correlations"]) {
    assert.ok(categories.has(expected), `missing fixture category ${expected}`);
  }
});
