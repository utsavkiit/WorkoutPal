// Compact "This week" strip for the Home screen (WP-039). It consumes the
// canonical weekly-progress helper, links into Plan, and reports actual
// activity honestly without inventing a target.

import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Card } from "./ui";
import { useTheme } from "../theme";
import { useApp } from "../context/AppContext";
import { getTrainingProgress, listHistory } from "../data/database";
import { countWeekWorkouts, WeeklyProgressLabel, weeklyProgressLabel } from "../feed/weekly";

export function HomeWeeklyStrip() {
  const t = useTheme();
  const router = useRouter();
  const { revision } = useApp();
  const [label, setLabel] = useState<WeeklyProgressLabel | null>(null);
  const [planName, setPlanName] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    (async () => {
      const progress = await getTrainingProgress();
      if (!alive) return;
      if (progress) {
        setPlanName(progress.plan.name);
        setLabel(
          weeklyProgressLabel({
            weeklyAttendance: progress.weeklyAttendance,
            completedDayIds: progress.completedDayIds,
            totalDays: progress.plan.days.length,
            nextDayId: progress.nextDayId,
          }),
        );
      } else {
        setPlanName(null);
        const history = await listHistory();
        if (!alive) return;
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const count = countWeekWorkouts(history, new Date(), timezone);
        setLabel({
          headline: count === 0 ? "No workouts yet this week" : `${count} ${count === 1 ? "workout" : "workouts"} completed this week`,
        });
      }
    })().catch((error: unknown) => {
      console.warn("[home] weekly progress failed:", error);
      if (alive) setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [revision, attempt]);

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>This week</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Open Plan" hitSlop={8} onPress={() => router.push("/routines")}>
          <Text style={[styles.link, { color: t.accentDark }]}>Plan</Text>
        </Pressable>
      </View>
      {label ? (
        <>
          {planName ? (
            <Text testID="home-weekly-plan-name" style={[styles.planName, { color: t.secondary }]}>{planName}</Text>
          ) : null}
          <Text testID="home-weekly-progress" style={[styles.progress, { color: t.text }]}>{label.headline}</Text>
          {label.detail ? <Text style={[styles.detail, { color: t.secondary }]}>{label.detail}</Text> : null}
          {label.complete ? <Text style={[styles.complete, { color: t.accentDark }]}>Weekly plan complete — rest or train anyway</Text> : null}
        </>
      ) : failed ? (
        <View>
          <Text style={[styles.detail, { color: t.secondary }]}>Couldn't load this week's progress.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Retry weekly progress" hitSlop={8} onPress={() => setAttempt((value) => value + 1)}>
            <Text style={[styles.link, { color: t.accentDark }]}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={[styles.detail, { color: t.secondary }]}>Loading…</Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 12 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 17, fontWeight: "800" },
  link: { fontSize: 14, fontWeight: "700" },
  planName: { fontSize: 13, marginTop: 2 },
  progress: { fontSize: 15, fontWeight: "600", marginTop: 4 },
  detail: { fontSize: 13, marginTop: 2 },
  complete: { fontSize: 13, fontWeight: "700", marginTop: 4 },
});
