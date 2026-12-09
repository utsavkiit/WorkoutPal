import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  feedSchema,
  listFeedCards,
  mergeFeedCard,
  markFeedCardSeen,
  countUnseenFeedCards,
  hasFeedCardsNewerThan,
  saveFeedNotUseful,
  undoFeedNotUseful,
  hasFeedFeedback,
  RemoteFeedCardRow,
} from "./feedStore";
import { FEED_FIXTURE_WIRES } from "../feed/fixtures";
import { PUBLISHED_FEED_PAYLOADS } from "../feed/publishedPayloads";

function adapter(db: DatabaseSync) {
  return {
    runAsync: async (sql: string, ...params: any[]) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, ...params: any[]) => db.prepare(sql).all(...params),
  };
}

function remoteRow(wireIndex: number, id: string, publishedAt: string, ownerId = "u1", archivedAt: string | null = null): RemoteFeedCardRow {
  return { id, owner_id: ownerId, payload: FEED_FIXTURE_WIRES[wireIndex], created_at: publishedAt, published_at: publishedAt, archived_at: archivedAt };
}

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(feedSchema);
  return { db, raw: db, a: adapter(db) };
}

test("mergeFeedCard stores a valid card idempotently", async () => {
  const { db, a } = setup();
  try {
    assert.equal(await mergeFeedCard(a, remoteRow(0, "c1", "2026-12-01T00:00:00Z")), true);
    assert.equal(await mergeFeedCard(a, remoteRow(0, "c1", "2026-12-01T00:00:00Z")), true);
    const { items } = await listFeedCards(a, {});
    assert.equal(items.length, 1);
  } finally {
    db.close();
  }
});

test("mergeFeedCard quarantines an invalid payload", async () => {
  const { db, a } = setup();
  try {
    const row = remoteRow(0, "c1", "2026-12-01T00:00:00Z");
    row.payload = { schema_version: 99 };
    assert.equal(await mergeFeedCard(a, row), false);
    assert.equal((await listFeedCards(a, {})).items.length, 0);
  } finally {
    db.close();
  }
});

test("merges every captured published card, including four with array evidence", async () => {
  const { db, a } = setup();
  try {
    for (const [index, fixture] of PUBLISHED_FEED_PAYLOADS.entries()) {
      const publishedAt = `2026-12-0${index + 1}T12:00:00.000Z`;
      const merged = await mergeFeedCard(a, {
        id: fixture.id,
        owner_id: "u1",
        payload: fixture.payload,
        created_at: publishedAt,
        published_at: publishedAt,
        archived_at: null,
      });
      assert.equal(merged, true, `${fixture.id} should merge`);
    }
    const { items, hasMore } = await listFeedCards(a, { limit: 10 });
    assert.equal(hasMore, false);
    assert.equal(items.length, PUBLISHED_FEED_PAYLOADS.length);
    const arrayEvidence = items.filter((card) => Object.values(card.evidence).some(Array.isArray));
    assert.equal(arrayEvidence.length, 4);
    const steps = items.find((card) => card.id === "898d5908-122c-4c2c-97c4-c377959b32ce");
    assert.equal((steps?.evidence.lifting_dates as unknown[]).length, 13);
    const bench = items.find((card) => card.id === "bb323188-69d9-4c44-a905-794ed9ec1e61");
    assert.deepEqual(bench?.evidence.session_ids, [
      "8f78840d-322d-46d8-806a-f490aee4623f",
      "08e01373-aca7-4b32-838b-af80942ca060",
    ]);
  } finally {
    db.close();
  }
});

test("listFeedCards orders newest first, paginates, and filters archived/dismissed", async () => {
  const { db, a } = setup();
  try {
    await mergeFeedCard(a, remoteRow(0, "c1", "2026-12-01T00:00:00Z"));
    await mergeFeedCard(a, remoteRow(1, "c2", "2026-12-03T00:00:00Z"));
    await mergeFeedCard(a, remoteRow(2, "c3", "2026-12-02T00:00:00Z"));
    await mergeFeedCard(a, remoteRow(3, "c4", "2026-12-04T00:00:00Z", "u1", "2026-12-05T00:00:00Z")); // archived

    const first = await listFeedCards(a, { limit: 2 });
    assert.deepEqual(first.items.map((c) => c.id), ["c2", "c3"]);
    assert.equal(first.hasMore, true);

    const second = await listFeedCards(a, { limit: 2, before: { publishedAt: first.items[1].publishedAt, id: first.items[1].id } });
    assert.deepEqual(second.items.map((c) => c.id), ["c1"]);
    assert.equal(second.hasMore, false);

    // archived card excluded by default but included when requested.
    assert.equal((await listFeedCards(a, { limit: 10 })).items.some((c) => c.id === "c4"), false);
    assert.equal((await listFeedCards(a, { limit: 10, includeArchived: true })).items.some((c) => c.id === "c4"), true);

    // dismissed cards are excluded by default.
    await saveFeedNotUseful(a, "c2");
    assert.equal((await listFeedCards(a, { limit: 10 })).items.some((c) => c.id === "c2"), false);
    assert.equal((await listFeedCards(a, { limit: 10, includeDismissed: true })).items.some((c) => c.id === "c2"), true);
  } finally {
    db.close();
  }
});

test("seen state drives the unseen count and per-card new marker", async () => {
  const { db, a } = setup();
  try {
    await mergeFeedCard(a, remoteRow(0, "c1", "2026-12-01T00:00:00Z"));
    await mergeFeedCard(a, remoteRow(1, "c2", "2026-12-03T00:00:00Z"));
    assert.equal(await countUnseenFeedCards(a), 2);
    const before = await listFeedCards(a, {});
    assert.equal(before.items.every((c) => !c.seen), true);

    await markFeedCardSeen(a, "c2");
    assert.equal(await countUnseenFeedCards(a), 1);
    const after = await listFeedCards(a, {});
    assert.equal(after.items.find((c) => c.id === "c2")!.seen, true);
    assert.equal(after.items.find((c) => c.id === "c1")!.seen, false);
  } finally {
    db.close();
  }
});

test("hasFeedCardsNewerThan detects only cards above the watermark", async () => {
  const { db, a } = setup();
  try {
    await mergeFeedCard(a, remoteRow(0, "c1", "2026-12-01T00:00:00Z"));
    await mergeFeedCard(a, remoteRow(1, "c2", "2026-12-03T00:00:00Z"));
    const top = (await listFeedCards(a, { limit: 1 })).items[0];
    assert.equal(await hasFeedCardsNewerThan(a, { publishedAt: top.publishedAt, id: top.id }), false);
    // No watermark (fresh, empty feed) reports any available card so the app can load it.
    assert.equal(await hasFeedCardsNewerThan(a, null), true);

    await mergeFeedCard(a, remoteRow(2, "c3", "2026-12-05T00:00:00Z"));
    assert.equal(await hasFeedCardsNewerThan(a, { publishedAt: top.publishedAt, id: top.id }), true);

    // Same publication time: the higher id sorts first and counts as newer.
    assert.equal(await hasFeedCardsNewerThan(a, { publishedAt: "2026-12-05T00:00:00Z", id: "c0" }), true);
    assert.equal(await hasFeedCardsNewerThan(a, { publishedAt: "2026-12-05T00:00:00Z", id: "c3" }), false);

    // Archived cards never prompt the banner.
    db.prepare("UPDATE fitness_feed_cards SET archived_at='2026-12-06T00:00:00Z' WHERE id='c3'").run();
    assert.equal(await hasFeedCardsNewerThan(a, { publishedAt: top.publishedAt, id: top.id }), false);
  } finally {
    db.close();
  }
});

test("Not useful feedback is acknowledged, reversible, and persisted", async () => {
  const { db, a } = setup();
  try {
    await mergeFeedCard(a, remoteRow(0, "c1", "2026-12-01T00:00:00Z"));
    const feedback = await saveFeedNotUseful(a, "c1");
    assert.equal(feedback.usefulness, "not_useful");
    assert.equal(await hasFeedFeedback(a, "c1"), true);

    await undoFeedNotUseful(a, "c1");
    assert.equal(await hasFeedFeedback(a, "c1"), false);
    assert.equal((await listFeedCards(a, {})).items.some((c) => c.id === "c1"), true);
  } finally {
    db.close();
  }
});
