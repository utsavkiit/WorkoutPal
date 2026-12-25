import React from "react";
import { display } from "../src/typography";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { Text } from "../src/components/Text";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Screen } from "../src/components/ui";
import { useTheme } from "../src/theme";
import { useFeed } from "../src/feed/useFeed";
import { FeedCard } from "../src/components/FeedCard";

// The full, paginated personalized insights feed (WP-039). Home shows a bounded
// preview and links here so recent history never sits below an unbounded feed.
export default function Insights() {
  const t = useTheme();
  const router = useRouter();
  const {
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
    applyNew,
    onNotUseful,
    onUndo,
    onViewableItemsChanged,
    viewabilityConfig,
  } = useFeed(12);

  const header = (
    <View>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} onPress={() => router.back()} style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <Text testID="screen-insights-title" style={[styles.title, { color: t.text }]}>Insights</Text>
        <View style={styles.back} />
      </View>
      {newAvailable ? (
        <Pressable
          testID="new-insights-available"
          accessibilityRole="button"
          accessibilityLabel="New insights available"
          onPress={applyNew}
          style={[styles.newBanner, { backgroundColor: t.elevated, borderColor: t.accent }]}
        >
          <Ionicons name="sparkles" size={16} color={t.text} />
          <Text style={[styles.newBannerText, { color: t.text }]}>New insights available</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const empty = () => {
    if (status === "loading") {
      return (
        <View style={styles.center}>
          <ActivityIndicator color={t.accent} />
          <Text style={[styles.emptyBody, { color: t.secondary }]}>Loading insights…</Text>
        </View>
      );
    }
    if (status === "error") {
      return (
        <View style={styles.center}>
          <Text style={[styles.emptyTitle, { color: t.text }]}>Couldn't load insights</Text>
          <Text style={[styles.emptyBody, { color: t.secondary }]}>{error}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Retry loading insights" onPress={() => void reload().catch(() => {})} style={styles.retry}>
            <Text style={[styles.retryText, { color: t.text }]}>Retry</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.center}>
        <Text style={styles.emptyIcon}>✨</Text>
        <Text style={[styles.emptyTitle, { color: t.text }]}>No insights yet</Text>
        <Text style={[styles.emptyBody, { color: t.secondary }]}>New personalized discoveries will appear here.</Text>
      </View>
    );
  };

  return (
    <Screen>
      <FlatList
        testID="insights-feed"
        data={feed}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: 16 }} color={t.accent} /> : hasMore ? <View style={{ height: 24 }} /> : null}
        renderItem={({ item }) => <FeedCard card={item} onNotUseful={onNotUseful} onUndo={onUndo} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.accent} />}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 120 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  back: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  title: { ...display(24) },
  newBanner: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
  newBannerText: { fontSize: 14, fontWeight: "800" },
  center: { alignItems: "center", paddingVertical: 40, gap: 8 },
  emptyIcon: { fontSize: 32 },
  emptyTitle: { fontSize: 17, fontWeight: "800" },
  emptyBody: { fontSize: 14, textAlign: "center", lineHeight: 20 },
  retry: { paddingVertical: 8 },
  retryText: { fontSize: 15, fontWeight: "800" },
});
