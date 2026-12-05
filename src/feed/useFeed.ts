// Shared feed-reading state for the Home preview and the full insights screen
// (WP-039).
//
// Newest-first ordering, seen markers, "New insights available" (never inserting
// cards above the viewport), pull-to-refresh, and reversible "Not useful"
// feedback all live here so Home and the full feed cannot diverge. Pagination is
// opt-in: the Home preview is bounded, while the full insights screen pages.

import { useCallback, useEffect, useRef, useState } from "react";
import { ViewToken } from "react-native";
import { useApp } from "../context/AppContext";
import { FeedListItem } from "../data/feedStore";
import {
  hasFeedCardsNewerThan,
  listFeedCards,
  markFeedCardSeen,
  saveFeedNotUseful,
  undoFeedNotUseful,
} from "../data/database";

export type FeedStatus = "loading" | "ready" | "error";

export function useFeed(pageSize: number, options: { paginate?: boolean } = {}) {
  const paginate = options.paginate ?? true;
  const { revision, session, syncNow } = useApp();
  const [feed, setFeed] = useState<FeedListItem[]>([]);
  const [status, setStatus] = useState<FeedStatus>("loading");
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [newAvailable, setNewAvailable] = useState(false);
  const watermarkRef = useRef<{ publishedAt: string; id: string } | null>(null);
  const feedRef = useRef<FeedListItem[]>([]);
  const seenRef = useRef<Set<string>>(new Set());

  feedRef.current = feed;

  const loadFirstPage = useCallback(async () => {
    const result = await listFeedCards({ limit: pageSize });
    setFeed(result.items);
    setHasMore(result.hasMore);
    const top = result.items[0];
    watermarkRef.current = top ? { publishedAt: top.publishedAt, id: top.id } : null;
    setStatus("ready");
    setError("");
    // A fresh page is the new baseline: nothing above it is "new" yet.
    setNewAvailable(false);
  }, [pageSize]);

  const loadMore = useCallback(async () => {
    if (!paginate || loadingMore || !hasMore) return;
    const last = feedRef.current[feedRef.current.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const result = await listFeedCards({ limit: pageSize, before: { publishedAt: last.publishedAt, id: last.id } });
      setFeed((current) => {
        const seen = new Set(current.map((c) => c.id));
        return [...current, ...result.items.filter((c) => !seen.has(c.id))];
      });
      setHasMore(result.hasMore);
    } finally {
      setLoadingMore(false);
    }
  }, [paginate, loadingMore, hasMore, pageSize]);

  // Load once on mount. Later revisions (a logged workout, a background sync)
  // must not reset the reader's scroll position, so they only surface the
  // "New insights available" control.
  useEffect(() => {
    let alive = true;
    loadFirstPage().catch((e: unknown) => {
      if (alive) {
        setStatus("error");
        setError((e as Error).message);
      }
    });
    return () => {
      alive = false;
    };
  }, [loadFirstPage]);

  useEffect(() => {
    if (status !== "ready") return;
    let alive = true;
    hasFeedCardsNewerThan(watermarkRef.current)
      .then((newer) => {
        if (!alive) return;
        // If the feed is still empty (e.g. first sync finished after launch),
        // load it rather than showing a banner over an empty screen.
        if (newer && feedRef.current.length === 0) {
          void loadFirstPage();
          return;
        }
        setNewAvailable(newer);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [revision, status, loadFirstPage]);

  const reload = useCallback(async () => {
    await loadFirstPage();
  }, [loadFirstPage]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (session) await syncNow();
      await reload();
    } finally {
      setRefreshing(false);
    }
  }, [session, syncNow, reload]);

  const markSeen = useCallback((cardId: string) => {
    if (seenRef.current.has(cardId)) return;
    seenRef.current.add(cardId);
    markFeedCardSeen(cardId).catch(() => {});
    setFeed((current) => current.map((c) => (c.id === cardId ? { ...c, seen: true } : c)));
  }, []);

  const onViewableItemsChanged = useRef((info: { viewableItems: ViewToken[] }) => {
    for (const item of info.viewableItems) {
      const card = item.item as FeedListItem;
      if (card && !card.seen) markSeen(card.id);
    }
  }).current;

  const onNotUseful = useCallback(async (cardId: string) => {
    await saveFeedNotUseful(cardId).catch(() => {});
    setFeed((current) => current.map((c) => (c.id === cardId ? { ...c, dismissed: true } : c)));
  }, []);

  const onUndo = useCallback(async (cardId: string) => {
    await undoFeedNotUseful(cardId).catch(() => {});
    setFeed((current) => current.map((c) => (c.id === cardId ? { ...c, dismissed: false } : c)));
  }, []);

  return {
    feed,
    status,
    error,
    hasMore,
    loadingMore,
    refreshing,
    newAvailable,
    reload,
    loadMore,
    onRefresh,
    applyNew: reload,
    onNotUseful,
    onUndo,
    onViewableItemsChanged,
    viewabilityConfig: { itemVisiblePercentThreshold: 50 },
  };
}
