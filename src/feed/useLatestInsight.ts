import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useApp } from "../context/AppContext";
import { listFeedCards } from "../data/database";
import { FeedListItem } from "../data/feedStore";

/**
 * The newest insight, or null when there is none or it was hidden. Re-read on
 * focus because reading or hiding a card in /insights does not bump `revision`.
 */
export function useLatestInsight(): FeedListItem | null {
  const { revision } = useApp();
  const [card, setCard] = useState<FeedListItem | null>(null);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      listFeedCards({ limit: 1 })
        .then(({ items }) => { if (alive) setCard(items.find((item) => !item.dismissed) ?? null); })
        .catch((error: unknown) => console.warn("[insight] load failed:", error));
      return () => { alive = false; };
    }, [revision]),
  );
  return card;
}
