import React, { useEffect, useState } from "react";
import { Alert, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { getTrainingProgress, startPlanDay } from "../data/database";
import { PlanProgress } from "../plans/model";
import { useApp } from "../context/AppContext";
import { useTheme } from "../theme";
import { Card, PrimaryButton } from "./ui";

export function WeeklyPlan({ compact = false }: { compact?: boolean }) {
  const { revision, refresh, activeWorkout } = useApp();
  const t = useTheme();
  const router = useRouter();
  const [progress, setProgress] = useState<PlanProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    getTrainingProgress()
      .then((p) => {
        if (alive) {
          setProgress(p);
          setError("");
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [revision]);
  if (error)
    return (
      <Text accessibilityRole="alert" style={{ color: t.danger }}>
        {error}
      </Text>
    );
  if (!progress)
    return compact ? (
      <PrimaryButton
        kind="secondary"
        title="Create your weekly plan"
        onPress={() => router.push("/routines")}
      />
    ) : null;
  const { plan, completedDayIds, nextDayId } = progress;
  const days = compact
    ? plan.days.filter((d) => d.id === nextDayId)
    : plan.days;
  const start = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await startPlanDay(id);
      refresh();
      router.push("/workout");
    } catch (e) {
      Alert.alert("Workout not started", String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 22, fontWeight: "800", color: t.text }}>
        {plan.name}
      </Text>
      <Text testID="plan-progress" style={{ color: t.secondary }}>
        {completedDayIds.length} of {plan.days.length} workouts completed this
        week
      </Text>
      {!nextDayId && (
        <Text
          testID="plan-complete"
          style={{ color: t.accentDark, fontWeight: "800" }}
        >
          Weekly plan complete
        </Text>
      )}
      {days.map((day) => {
        const index = plan.days.findIndex((d) => d.id === day.id);
        const active =
          activeWorkout?.planAssignment?.planId === plan.id &&
          activeWorkout.planAssignment.dayId === day.id &&
          activeWorkout.planAssignment.weekStart === progress.weekStart;
        const status = active
          ? "In progress"
          : completedDayIds.includes(day.id)
            ? "Completed"
            : day.id === nextDayId
              ? "Up next"
              : "Not started";
        return (
          <Card key={day.id} style={{ gap: 10 }}>
            <Text
              testID={`plan-day-${index + 1}`}
              style={{ fontSize: 19, fontWeight: "800", color: t.text }}
            >
              Day {index + 1} — {day.name}
            </Text>
            <Text
              style={{
                color: status === "Up next" ? t.accentDark : t.secondary,
              }}
            >
              {status}
            </Text>
            {day.exercises.map((e) => (
              <Text key={e.exerciseId} style={{ color: t.text }}>
                {e.name} · {e.setCount} sets
              </Text>
            ))}
            <PrimaryButton
              testID={`start-plan-day-${index + 1}`}
              disabled={busy}
              title={
                activeWorkout
                  ? "Resume workout"
                  : completedDayIds.includes(day.id)
                    ? "Repeat workout"
                    : `Start Day ${index + 1}`
              }
              onPress={() =>
                activeWorkout ? router.push("/workout") : start(day.id)
              }
            />
          </Card>
        );
      })}
      {!compact && plan.sourceRunId && (
        <PrimaryButton
          kind="secondary"
          title="Why this plan?"
          onPress={() => router.push(`/coach/plan/${plan.sourceRunId}`)}
        />
      )}
    </View>
  );
}
