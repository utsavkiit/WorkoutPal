import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, Screen } from "../../src/components/ui";
import { useApp } from "../../src/context/AppContext";
import { useTheme } from "../../src/theme";
import { getTrainingProgress, listRecentHistory } from "../../src/data/database";
import { WorkoutSession } from "../../src/types";
import { workoutDuration } from "../../src/utils";
import { useFeed } from "../../src/feed/useFeed";
import { isFirstUseHome } from "../../src/feed/home";
import { HomeWorkoutAction } from "../../src/components/HomeWorkoutAction";
import { HomeWeeklyStrip } from "../../src/components/HomeWeeklyStrip";
import { FeedCard } from "../../src/components/FeedCard";

// The Home feed is a bounded preview so "Recent workouts" and History stay
// reachable without scrolling through an indefinitely growing feed. The full,
// paginated feed lives on the pushed /insights screen.
const HOME_PREVIEW = 3;

export default function HomeScreen() {
  const t = useTheme();
  const router = useRouter();
  const { revision, session } = useApp();
  const { feed, status, error, hasMore, refreshing, newAvailable, reload, onRefresh, applyNew, onNotUseful, onUndo, onViewableItemsChanged, viewabilityConfig } =
    useFeed(HOME_PREVIEW, { paginate: false });
  const [recent, setRecent] = useState<WorkoutSession[]>([]);
  const [recentFailed, setRecentFailed] = useState(false);
  const [recentAttempt, setRecentAttempt] = useState(0);
  const [hasPlan, setHasPlan] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    setRecentFailed(false);
    listRecentHistory(3)
      .then((history) => {
        if (alive) setRecent(history);
      })
      .catch((error: unknown) => {
        console.warn("[home] recent workouts failed:", error);
        if (alive) setRecentFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [revision, recentAttempt]);

  useEffect(() => {
    let alive = true;
    getTrainingProgress()
      .then((progress) => {
        if (alive) setHasPlan(!!progress);
      })
      .catch((error: unknown) => {
        console.warn("[home] plan lookup failed:", error);
        if (alive) setHasPlan(null);
      });
    return () => {
      alive = false;
    };
  }, [revision]);

  // One concise onboarding panel (plus the primary Start action) for a brand-new
  // user, instead of stacking several empty cards.
  const firstUse = isFirstUseHome({ feedCount: feed.length, recentCount: recent.length, hasPlan });

  const retry = useCallback(() => {
    void reload().catch(() => {});
  }, [reload]);

  const header = useMemo(
    () => (
      <View>
        <View style={styles.heading}>
          <View>
            <Text style={[styles.eyebrow, { color: t.accentDark }]}>WORKOUTPAL</Text>
            <Text testID="screen-home-title" style={[styles.title, { color: t.text }]}>Home</Text>
          </View>
          <View style={[styles.logo, { backgroundColor: t.accent }]}>
            <Ionicons name="barbell" size={23} color="#07150C" />
          </View>
        </View>

        <HomeWorkoutAction />
        {firstUse ? null : (
          <>
            <HomeWeeklyStrip />

            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: t.text }]}>Your insights</Text>
            </View>
            {newAvailable ? (
              <Pressable
                testID="new-insights-available"
                accessibilityRole="button"
                accessibilityLabel="New insights available"
                onPress={applyNew}
                style={[styles.newBanner, { backgroundColor: t.elevated, borderColor: t.accent }]}
              >
                <Ionicons name="sparkles" size={16} color={t.accentDark} />
                <Text style={[styles.newBannerText, { color: t.accentDark }]}>New insights available</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
    ),
    [t, firstUse, newAvailable, applyNew],
  );

  const empty = useMemo(() => {
    if (firstUse) {
      return (
        <Card style={styles.onboarding}>
          <Text style={[styles.emptyTitle, { color: t.text }]}>Welcome to WorkoutPal</Text>
          <Text style={[styles.emptyBody, { color: t.secondary }]}>
            Start your first workout above. Your weekly progress and personalized insights will appear here as you train.
          </Text>
        </Card>
      );
    }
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
          <Pressable accessibilityRole="button" accessibilityLabel="Retry loading insights" onPress={retry} style={styles.retry}>
            <Text style={[styles.retryText, { color: t.accentDark }]}>Retry</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.center}>
        <Text style={styles.emptyIcon}>✨</Text>
        <Text style={[styles.emptyTitle, { color: t.text }]}>
          {session ? "Your insights will appear here" : "Sign in to see personalized insights"}
        </Text>
        <Text style={[styles.emptyBody, { color: t.secondary }]}>
          {session ? "Personalized, evidence-backed discoveries about your training." : "Your workout tracking still works fully offline."}
        </Text>
      </View>
    );
  }, [status, error, session, retry, t, firstUse]);

  const footer = useMemo(
    () => {
      if (firstUse) return null;
      return (
      <View style={{ marginTop: 8 }}>
        {hasMore ? (
          <Pressable
            testID="view-all-insights"
            accessibilityRole="button"
            accessibilityLabel="View all insights"
            onPress={() => router.push("/insights")}
            style={[styles.viewAll, { borderColor: t.border, backgroundColor: t.elevated }]}
          >
            <Ionicons name="sparkles-outline" size={16} color={t.accentDark} />
            <Text style={[styles.viewAllText, { color: t.accentDark }]}>View all insights</Text>
            <Ionicons name="chevron-forward" size={16} color={t.accentDark} />
          </Pressable>
        ) : null}

        <View style={styles.sectionHead}>
          <Text style={[styles.sectionTitle, { color: t.text }]}>Recent workouts</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Open History" onPress={() => router.push("/history")}>
            <Text style={{ color: t.accentDark, fontWeight: "700" }}>View all</Text>
          </Pressable>
        </View>
        {recent.length ? (
          recent.map((item) => (
            <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Open ${item.name}`} onPress={() => router.push(`/history/${item.id}`)}>
              <View style={[styles.history, { borderBottomColor: t.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.historyName, { color: t.text }]}>{item.name}</Text>
                  <Text style={{ color: t.secondary }}>
                    {new Date(item.endedAt!).toLocaleDateString()} · {workoutDuration(item.startedAt, item.endedAt)}
                  </Text>
                </View>
                <Text style={[styles.setCount, { color: t.text }]}>{item.exercises.reduce((n, e) => n + e.sets.length, 0)} sets</Text>
              </View>
            </Pressable>
          ))
        ) : recentFailed ? (
          <View style={{ gap: 4 }}>
            <Text style={{ color: t.secondary }}>Couldn't load recent workouts.</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Retry recent workouts" onPress={() => setRecentAttempt((value) => value + 1)}>
              <Text style={{ color: t.accentDark, fontWeight: "700" }}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={{ color: t.secondary }}>Completed workouts will appear here.</Text>
        )}
      </View>
      );
    },
    [recent, recentFailed, router, hasMore, t, firstUse],
  );

  return (
    <Screen>
      <FlatList
        testID="home-feed"
        data={feed}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        renderItem={({ item }) => <FeedCard card={item} onNotUseful={onNotUseful} onUndo={onUndo} />}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.accent} />}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 120 },
  heading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  eyebrow: { fontSize: 12, fontWeight: "900", letterSpacing: 1.5 },
  title: { fontSize: 30, fontWeight: "900", letterSpacing: -0.8, marginTop: 4 },
  logo: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18, marginBottom: 10 },
  sectionTitle: { fontSize: 20, fontWeight: "800" },
  newBanner: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 10 },
  newBannerText: { fontSize: 14, fontWeight: "800" },
  viewAll: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 4 },
  viewAllText: { flex: 1, fontSize: 14, fontWeight: "800" },
  center: { alignItems: "center", paddingVertical: 28, gap: 8 },
  onboarding: { marginBottom: 12, gap: 8 },
  emptyIcon: { fontSize: 32 },
  emptyTitle: { fontSize: 17, fontWeight: "800" },
  emptyBody: { fontSize: 14, textAlign: "center", lineHeight: 20, color: "#888" },
  retry: { paddingVertical: 8 },
  retryText: { fontSize: 15, fontWeight: "800" },
  history: { paddingVertical: 15, borderBottomWidth: 1, flexDirection: "row", justifyContent: "space-between" },
  historyName: { fontSize: 16, fontWeight: "700", marginBottom: 4 },
  setCount: { fontWeight: "700" },
});
