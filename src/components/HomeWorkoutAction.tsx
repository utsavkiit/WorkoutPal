// The single primary workout action card on Home (WP-039).
//
// Resume when a session is active; otherwise the next planned workout with
// Start; when the week's planned sessions are all complete, a calm "plan
// complete" state that still allows an extra workout; otherwise an obvious
// empty-workout Start. A secondary "Choose a workout" link stays reachable
// without scrolling past insights. An active workout is never replaced or
// duplicated, and a competing separate "Up next" panel is never rendered.

import React, { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, PrimaryButton } from "./ui";
import { useTheme } from "../theme";
import { useApp } from "../context/AppContext";
import { createWorkout, getTrainingProgress, startPlanDay } from "../data/database";
import { PlanProgress } from "../plans/model";
import { workoutDuration } from "../utils";

export function HomeWorkoutAction() {
  const t = useTheme();
  const router = useRouter();
  const { activeWorkout, refresh, revision } = useApp();
  const [progress, setProgress] = useState<PlanProgress | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getTrainingProgress()
      .then((p) => {
        if (alive) setProgress(p);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [revision]);

  const nextDay = progress?.nextDayId ? progress.plan.days.find((d) => d.id === progress.nextDayId) ?? null : null;
  const nextDayIndex = nextDay ? progress!.plan.days.findIndex((d) => d.id === nextDay.id) : -1;

  const startEmpty = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await createWorkout(null);
      refresh();
      router.push("/workout");
    } finally {
      setBusy(false);
    }
  };

  const startNext = async () => {
    if (busy || !nextDay) return;
    setBusy(true);
    try {
      await startPlanDay(nextDay.id);
      refresh();
      router.push("/workout");
    } catch (e) {
      Alert.alert("Workout not started", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (activeWorkout) {
    return (
      <Card style={styles.card}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: t.accentDark }]}>WORKOUT IN PROGRESS</Text>
            <Text style={[styles.title, { color: t.text }]}>{activeWorkout.name}</Text>
            <Text style={[styles.subtitle, { color: t.secondary }]}>
              {workoutDuration(activeWorkout.startedAt)} · {activeWorkout.exercises.length} exercises
            </Text>
          </View>
          <Pressable
            testID="resume-workout"
            accessibilityRole="button"
            accessibilityLabel="Resume workout"
            onPress={() => router.push("/workout")}
            style={[styles.resume, { backgroundColor: t.accent }]}
          >
            <Ionicons name="arrow-forward" size={24} color="#07150C" />
          </Pressable>
        </View>
      </Card>
    );
  }

  if (nextDay) {
    return (
      <View style={{ gap: 8, marginBottom: 12 }}>
        <Card style={styles.card}>
          <Text style={[styles.eyebrow, { color: t.accentDark }]}>YOUR NEXT PLANNED SESSION</Text>
          <Text style={[styles.title, { color: t.text }]}>{nextDay.name}</Text>
          <Text style={[styles.subtitle, { color: t.secondary }]}>
            Day {nextDayIndex + 1} of {progress!.plan.days.length} · {progress!.plan.name}
          </Text>
          <PrimaryButton testID="start-next-workout" title="Start" disabled={busy} onPress={startNext} />
        </Card>
        <SecondaryAction onPress={() => router.push("/saved-workouts")} label="Choose a workout" />
      </View>
    );
  }

  // A plan exists but every planned session is already fulfilled this week.
  if (progress) {
    return (
      <View style={{ gap: 8, marginBottom: 12 }}>
        <Card style={styles.card}>
          <Text style={[styles.eyebrow, { color: t.accentDark }]}>WEEKLY PLAN COMPLETE</Text>
          <Text style={[styles.title, { color: t.text }]}>All planned sessions done</Text>
          <Text style={[styles.subtitle, { color: t.secondary }]}>
            {progress.weeklyAttendance} {progress.weeklyAttendance === 1 ? "workout" : "workouts"} this week · Rest, or log an extra one.
          </Text>
          <PrimaryButton testID="start-empty-workout" title="Start an empty workout" disabled={busy} onPress={startEmpty} />
        </Card>
        <SecondaryAction onPress={() => router.push("/saved-workouts")} label="Choose a workout" />
      </View>
    );
  }

  return (
    <View style={{ gap: 8, marginBottom: 12 }}>
      <Card style={styles.card}>
        <Text style={[styles.eyebrow, { color: t.accentDark }]}>START A WORKOUT</Text>
        <Text style={[styles.title, { color: t.text }]}>Log a quick workout</Text>
        <Text style={[styles.subtitle, { color: t.secondary }]}>Track weight and reps without a plan.</Text>
        <PrimaryButton testID="start-empty-workout" title="Start an empty workout" disabled={busy} onPress={startEmpty} />
      </Card>
      <SecondaryAction onPress={() => router.push("/saved-workouts")} label="Choose a workout" />
    </View>
  );
}

function SecondaryAction({ onPress, label }: { onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress} style={styles.secondary}>
      <Text style={[styles.secondaryText, { color: t.accentDark }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={t.accentDark} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center" },
  eyebrow: { fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  title: { fontSize: 20, fontWeight: "800" },
  subtitle: { fontSize: 14 },
  resume: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  secondary: { flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-start", paddingVertical: 4 },
  secondaryText: { fontSize: 14, fontWeight: "700" },
});
