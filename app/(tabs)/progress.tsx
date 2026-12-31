import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../../src/components/Text";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, EmptyState, ListRow, PrimaryButton, Screen, ScreenTitle } from "../../src/components/ui";
import { listCoachReviews, listHistory, listMobilitySessions } from "../../src/data/database";
import { useApp } from "../../src/context/AppContext";
import { useLatestInsight } from "../../src/feed/useLatestInsight";
import { MobilitySession, isCompletedMove, minutesLabel } from "../../src/mobility/model";
import { WorkoutSession } from "../../src/types";
import { useTheme } from "../../src/theme";
import { workoutDuration } from "../../src/utils";

const FILTERS = ["All", "Strength", "Mobility"] as const;
type Item = { id: string; kind: "Strength" | "Mobility"; name: string; endedAt: string; detail: string };
const strengthItem = (workout: WorkoutSession): Item => ({
  id: workout.id, kind: "Strength", name: workout.name, endedAt: workout.endedAt!,
  detail: `${workoutDuration(workout.startedAt, workout.endedAt)} · ${workout.exercises.reduce((n, e) => n + e.sets.length, 0)} sets · ${workout.exercises.length} exercises`,
});
const mobilityItem = (session: MobilitySession): Item => ({
  id: session.id, kind: "Mobility", name: session.name, endedAt: session.endedAt,
  detail: `Mobility · ${minutesLabel(session.activeSeconds)} · ${session.moves.filter(isCompletedMove).length} of ${session.moves.length} done`,
});

export default function ProgressScreen() {
  const t = useTheme();
  const router = useRouter();
  const { revision } = useApp();
  const [workouts, setWorkouts] = useState<WorkoutSession[]>([]);
  const [mobility, setMobility] = useState<MobilitySession[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [review, setReview] = useState<string | null>(null);
  const insight = useLatestInsight();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    const warn = (error: unknown) => console.warn("[progress] load failed:", error);
    listHistory()
      .then((next) => { if (alive) { setWorkouts(next); setState("ready"); } })
      .catch((error: unknown) => { warn(error); if (alive) setState("error"); });
    listMobilitySessions().then((next) => { if (alive) setMobility(next); }).catch(warn);
    listCoachReviews().then((next) => { if (alive) setReview(next[0]?.record.review.headline ?? null); }).catch(warn);
    return () => { alive = false; };
  }, [revision, attempt]);
  // Without mobility there is nothing to filter, so the list stays as it was.
  const shown = mobility.length ? filter : "All";
  const items = useMemo(
    () => [...workouts.map(strengthItem), ...mobility.map(mobilityItem)]
      .filter((item) => shown === "All" || item.kind === shown)
      .sort((a, b) => b.endedAt.localeCompare(a.endedAt)),
    [workouts, mobility, shown],
  );
  return (
    <Screen>
      <FlatList
        testID="progress-list"
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenTitle testID="screen-progress-title" title="Progress" />
            <Card style={styles.rows}>
              <ListRow first testID="open-coach" label="Open Coach" title="Weekly review" detail={review ?? "Reviews and routine recommendations"} onPress={() => router.push("/coach")} />
              <ListRow testID="view-all-insights" label="Open insights" title="Insights" detail={insight?.headline ?? "What your training record shows"} onPress={() => router.push("/insights")} />
              <ListRow testID="open-regimen-progress" title="Medications and supplements" detail="What you take, and when it changed" onPress={() => router.push("/regimen")} />
            </Card>
            <Text style={[styles.section, { color: t.text }]}>{mobility.length ? "Sessions" : "Workouts"}</Text>
            {mobility.length > 0 && <View style={styles.filters}>{FILTERS.map((name) => (
              <Pressable key={name} testID={`progress-${name.toLowerCase()}`} accessibilityRole="button" accessibilityState={{ selected: shown === name }} onPress={() => setFilter(name)} style={[styles.filter, { backgroundColor: shown === name ? t.accent : t.elevated }]}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: shown === name ? t.onAccent : t.text }}>{name}</Text>
              </Pressable>
            ))}</View>}
          </View>
        }
        ListEmptyComponent={
          state === "loading" ? (
            <ActivityIndicator color={t.accent} />
          ) : state === "error" ? (
            <Card style={{ gap: 12 }}>
              <Text style={{ color: t.text, fontSize: 17, fontWeight: "600" }}>Couldn't load your workouts</Text>
              <PrimaryButton kind="secondary" title="Try again" onPress={() => { setState("loading"); setAttempt((value) => value + 1); }} />
            </Card>
          ) : (
            <EmptyState
              icon="🗓️"
              title="No workouts yet"
              body="Your completed sessions will build a simple training record here."
            />
          )
        }
        renderItem={({ item }) => {
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open history ${item.name}`}
              onPress={() => router.push(item.kind === "Mobility" ? `/mobility/${item.id}` : `/history/${item.id}`)}
            >
              <Card style={styles.card}>
                <View style={[styles.dateBox, { backgroundColor: t.elevated }]}>
                  <Text style={[styles.month, { color: t.secondary }]}>
                    {new Date(item.endedAt)
                      .toLocaleDateString(undefined, { month: "short" })}
                  </Text>
                  <Text style={[styles.day, { color: t.text }]}>
                    {new Date(item.endedAt).getDate()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: t.text }]}>
                    {item.name}
                  </Text>
                  <Text style={{ color: t.secondary }}>
                    {item.detail}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={t.secondary}
                />
              </Card>
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}
const styles = StyleSheet.create({
  header: { gap: 14, marginBottom: 12 },
  rows: { paddingVertical: 0 },
  section: { fontSize: 19, fontWeight: "700", marginTop: 6 },
  filters: { flexDirection: "row", gap: 8 },
  filter: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, justifyContent: "center" },
  list: { padding: 16, paddingBottom: 40, flexGrow: 1 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 11,
  },
  dateBox: {
    width: 52,
    height: 54,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  month: { fontSize: 13, fontWeight: "600" },
  day: { fontSize: 20, fontWeight: "700" },
  name: { fontSize: 17, fontWeight: "600", marginBottom: 4 },
});
