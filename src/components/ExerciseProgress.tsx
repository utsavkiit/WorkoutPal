import React from "react";
import { StyleSheet, View } from "react-native";
import { ExerciseSession, progressPoints } from "../training/recommendation";
import { useTheme } from "../theme";
import { ExerciseType, WeightUnit } from "../types";
import { Text } from "./Text";

const BAR_HEIGHT = 84;

/** One column per recent workout: the heaviest set, or the most reps without weight. */
export function ExerciseProgress({ name, type, history, unit }: { name: string; type: ExerciseType; history: ExerciseSession[]; unit: WeightUnit }) {
  const t = useTheme();
  const points = progressPoints(type, history, unit);
  const measure = type === "weighted" ? unit : "reps";
  if (!points.length)
    return (
      <Text testID={`progress-empty-${name}`} style={{ color: t.secondary, marginBottom: 14 }}>
        No finished workouts with this exercise yet. Your progress shows here after the first one.
      </Text>
    );
  const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const top = Math.max(...points.map((point) => point.value));
  const change = Math.round((points[points.length - 1].value - points[0].value) * 100) / 100;
  const title = `${type === "weighted" ? "Heaviest set" : "Most reps in a set"}, ${points.length === 1 ? "last workout" : `last ${points.length} workouts`}`;
  const trend =
    points.length < 2 ? "" : change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)} ${measure}`;
  return (
    <View
      testID={`progress-chart-${name}`}
      accessible
      accessibilityLabel={`${title}: ${points.map((point) => `${day(point.endedAt)} ${point.value} ${measure}`).join(", ")}. ${trend}`}
      style={styles.wrap}
    >
      <View style={styles.head}>
        <Text style={[styles.title, { color: t.secondary }]}>{`${title} (${measure})`}</Text>
        <Text style={[styles.trend, { color: t.text }]}>{trend}</Text>
      </View>
      <View style={styles.columns}>
        {points.map((point) => (
          <View key={point.sessionId} style={styles.column}>
            <Text style={[styles.value, { color: t.text }]}>{point.value}</Text>
            <View style={[styles.bar, { height: Math.max(4, (point.value / top) * BAR_HEIGHT), backgroundColor: t.train }]} />
            <View style={[styles.baseline, { backgroundColor: t.border }]} />
            <Text numberOfLines={1} style={[styles.date, { color: t.secondary }]}>{day(point.endedAt)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 16, gap: 10 },
  head: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  title: { flex: 1, fontSize: 13, fontWeight: "500" },
  trend: { fontSize: 13, fontWeight: "700" },
  columns: { flexDirection: "row", alignItems: "flex-end" },
  column: { flex: 1, alignItems: "center" },
  value: { fontSize: 13, fontWeight: "700", marginBottom: 4 },
  bar: { width: 22, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  baseline: { alignSelf: "stretch", height: 1 },
  date: { fontSize: 11, marginTop: 4 },
});
