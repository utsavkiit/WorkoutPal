// Local persistence for the personalized fitness feed (WP-039).
//
// Cards are a read-only mirror of Supabase (an external agent publishes them;
// the app only pulls). Seen/read state and "Not useful" feedback are written
// locally first and synced owner-scoped. All writes reuse the caller's
// serialized transaction where appropriate.

import type { SQLiteDatabase } from "expo-sqlite";
import { FeedCardWireV1 } from "../feed/contract";
import { FitnessFeedCard, feedCardFromWire, parseFeedCardPayload } from "../feed/model";
import { now } from "../utils";

export const feedSchema = `
CREATE TABLE IF NOT EXISTS fitness_feed_cards (
  id TEXT PRIMARY KEY,
  owner_id TEXT,
  insight_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS feed_cards_owner_insight ON fitness_feed_cards(owner_id, insight_key) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS feed_cards_newest ON fitness_feed_cards(archived_at, published_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS fitness_feed_seen (
  card_id TEXT PRIMARY KEY REFERENCES fitness_feed_cards(id) ON DELETE CASCADE,
  seen_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fitness_feed_feedback (
  card_id TEXT PRIMARY KEY REFERENCES fitness_feed_cards(id) ON DELETE CASCADE,
  owner_id TEXT,
  usefulness TEXT NOT NULL CHECK (usefulness IN ('not_useful')),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

type DB = Pick<SQLiteDatabase, "runAsync" | "getAllAsync" | "getFirstAsync">;

export interface RemoteFeedCardRow {
  id: string;
  owner_id: string | null;
  payload: unknown;
  created_at?: string;
  published_at: string;
  archived_at?: string | null;
}

export interface FeedCardFeedbackV1 {
  feedbackVersion: 1;
  cardId: string;
  usefulness: "not_useful";
  createdAt: string;
  updatedAt: string;
}

export interface FeedListItem extends FitnessFeedCard {
  seen: boolean;
  dismissed: boolean;
}

type CardRow = {
  id: string;
  owner_id: string | null;
  payload: string;
  created_at: string;
  published_at: string;
  archived_at: string | null;
  seen: number;
  dismissed: number;
};

function cardFromRow(row: CardRow): FeedListItem {
  const validation = parseFeedCardPayload(JSON.parse(row.payload));
  if (!validation.ok) {
    // A locally stored card that no longer validates is skipped rather than
    // crashing the feed; it was validated on the way in.
    throw new Error(`Stored feed card is invalid: ${validation.errors.join(" ")}`);
  }
  const card = feedCardFromWire(validation.value, {
    id: row.id,
    ownerId: row.owner_id,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    archivedAt: row.archived_at,
  });
  return { ...card, seen: !!row.seen, dismissed: !!row.dismissed };
}

export async function mergeFeedCard(db: DB, row: RemoteFeedCardRow): Promise<boolean> {
  const validation = parseFeedCardPayload(row.payload);
  if (!validation.ok) {
    console.warn(`[feed] quarantined invalid feed card ${row.id}:`, validation.errors.join(" "));
    return false;
  }
  const wire = validation.value;
  await db.runAsync(
    `INSERT INTO fitness_feed_cards (id, owner_id, insight_key, payload, created_at, published_at, archived_at)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       owner_id=excluded.owner_id, insight_key=excluded.insight_key, payload=excluded.payload,
       created_at=excluded.created_at, published_at=excluded.published_at, archived_at=excluded.archived_at`,
    row.id,
    row.owner_id,
    wire.insight_key,
    JSON.stringify(wire),
    row.created_at ?? row.published_at,
    row.published_at,
    row.archived_at ?? null,
  );
  return true;
}

export async function listFeedCards(
  db: DB,
  opts: { limit?: number; before?: { publishedAt: string; id: string }; includeArchived?: boolean; includeDismissed?: boolean } = {},
): Promise<{ items: FeedListItem[]; hasMore: boolean }> {
  const limit = opts.limit ?? 20;
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (!opts.includeArchived) clauses.push("c.archived_at IS NULL");
  if (!opts.includeDismissed) clauses.push("f.card_id IS NULL");
  if (opts.before) {
    clauses.push("(c.published_at < ? OR (c.published_at = ? AND c.id < ?))");
    params.push(opts.before.publishedAt, opts.before.publishedAt, opts.before.id);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = await db.getAllAsync<CardRow>(
    `SELECT c.id, c.owner_id, c.payload, c.created_at, c.published_at, c.archived_at,
            CASE WHEN s.card_id IS NULL THEN 0 ELSE 1 END AS seen,
            CASE WHEN f.card_id IS NULL THEN 0 ELSE 1 END AS dismissed
     FROM fitness_feed_cards c
     LEFT JOIN fitness_feed_seen s ON s.card_id = c.id
     LEFT JOIN fitness_feed_feedback f ON f.card_id = c.id
     ${where}
     ORDER BY c.published_at DESC, c.id DESC
     LIMIT ?`,
    ...params,
    limit + 1,
  );
  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const items: FeedListItem[] = [];
  for (const row of slice) {
    try {
      items.push(cardFromRow(row));
    } catch (error) {
      console.warn("[feed] skipped invalid stored card:", error);
    }
  }
  return { items, hasMore };
}

export async function countUnseenFeedCards(db: DB): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM fitness_feed_cards c
     WHERE c.archived_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM fitness_feed_seen s WHERE s.card_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM fitness_feed_feedback f WHERE f.card_id = c.id)`,
  );
  return row?.count ?? 0;
}

// True when a card that sorts above the current feed's top exists. Used to show
// the accessible "New insights available" control without inserting cards above
// the viewport the user is reading.
export async function hasFeedCardsNewerThan(
  db: DB,
  watermark: { publishedAt: string; id: string } | null,
): Promise<boolean> {
  if (!watermark?.publishedAt) {
    const any = await db.getFirstAsync<{ id: string }>(
      "SELECT c.id FROM fitness_feed_cards c WHERE c.archived_at IS NULL LIMIT 1",
    );
    return !!any;
  }
  const row = await db.getFirstAsync<{ id: string }>(
    `SELECT c.id FROM fitness_feed_cards c
     WHERE c.archived_at IS NULL
       AND (c.published_at > ? OR (c.published_at = ? AND c.id > ?))
     LIMIT 1`,
    watermark.publishedAt,
    watermark.publishedAt,
    watermark.id,
  );
  return !!row;
}

export async function markFeedCardSeen(db: DB, cardId: string): Promise<void> {
  await db.runAsync("INSERT OR IGNORE INTO fitness_feed_seen (card_id, seen_at) VALUES (?,?)", cardId, now());
}

function feedbackFromRow(row: { card_id: string; owner_id: string | null; payload: string; created_at: string; updated_at: string }): FeedCardFeedbackV1 {
  const payload = JSON.parse(row.payload) as FeedCardFeedbackV1;
  return { feedbackVersion: 1, cardId: row.card_id, usefulness: "not_useful", createdAt: row.created_at, updatedAt: row.updated_at };
}

export async function listFeedFeedback(db: DB): Promise<FeedCardFeedbackV1[]> {
  const rows = await db.getAllAsync<{ card_id: string; owner_id: string | null; payload: string; created_at: string; updated_at: string }>(
    "SELECT card_id, owner_id, payload, created_at, updated_at FROM fitness_feed_feedback ORDER BY updated_at DESC",
  );
  return rows.map(feedbackFromRow);
}

export async function saveFeedNotUseful(db: DB, cardId: string): Promise<FeedCardFeedbackV1> {
  const timestamp = now();
  const feedback: FeedCardFeedbackV1 = { feedbackVersion: 1, cardId, usefulness: "not_useful", createdAt: timestamp, updatedAt: timestamp };
  await db.runAsync(
    "INSERT INTO fitness_feed_feedback (card_id, owner_id, usefulness, payload, created_at, updated_at) VALUES (?,NULL,?,?,?,?) ON CONFLICT(card_id) DO UPDATE SET usefulness='not_useful', payload=excluded.payload, updated_at=excluded.updated_at",
    cardId,
    "not_useful",
    JSON.stringify(feedback),
    timestamp,
    timestamp,
  );
  return feedback;
}

export async function undoFeedNotUseful(db: DB, cardId: string): Promise<void> {
  await db.runAsync("DELETE FROM fitness_feed_feedback WHERE card_id=?", cardId);
}

export async function hasFeedFeedback(db: DB, cardId: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ card_id: string }>("SELECT card_id FROM fitness_feed_feedback WHERE card_id=?", cardId);
  return !!row;
}
