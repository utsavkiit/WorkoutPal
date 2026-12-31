import React, { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "./Text";
import { useRouter } from "expo-router";
import { getPlanMoves, getTrainingProgress, linkSessionToPlanDay, startPlanDay } from "../data/database";
import { isPlanDaySession, PlanProgress } from "../plans/model";
import { useApp } from "../context/AppContext";
import { useTheme } from "../theme";
import { findMove } from "../mobility/catalog";
import type { PlannedMove } from "../mobility/model";
import type { RecommendedMoves } from "../training/warmUp";
import { targetLabel } from "../training/recommendation";
import { weekPlates } from "../plans/weekBar";
import { WeekBar } from "./WeekBar";
import { Card, PrimaryButton } from "./ui";

const moveNames = (moves: PlannedMove[]) => moves.map((move) => findMove(move.moveId)?.name).join(", ");

export function WeeklyPlan({ compact = false }: { compact?: boolean }) {
  const { revision, refresh, activeWorkout } = useApp();
  const t = useTheme();
  const router = useRouter();
  const [progress, setProgress] = useState<PlanProgress | null>(null);
  const [moves, setMoves] = useState<Record<string, RecommendedMoves>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    getTrainingProgress()
      .then(async (p) => {
        const around = p ? await getPlanMoves(p.plan) : {};
        if (alive) {
          setMoves(around);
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
        onPress={() => router.push("/train")}
      />
    ) : null;
  const { plan, completedDayIds, nextDayId, weeklyAttendance, unmatchedSessions } = progress;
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
  const link = async (sessionId: string, dayId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await linkSessionToPlanDay(sessionId, dayId);
      refresh();
    } catch (e) {
      Alert.alert("Workout not linked", String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };
  const chooseDay = (sessionId: string) =>
    Alert.alert("Link to a plan day", undefined, [
      ...plan.days.map((day, index) => ({
        text: `Day ${index + 1}: ${day.name}`,
        onPress: () => link(sessionId, day.id),
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 22, fontWeight: "800", color: t.text }}>
        {plan.name}
      </Text>
      <Text testID="plan-progress" style={{ color: t.secondary }}>
        {weeklyAttendance} of {plan.days.length} workouts completed this
        week
      </Text>
      {!compact && (
        <Card>
          <WeekBar plates={weekPlates(progress)} />
        </Card>
      )}
      {!nextDayId && (
        <Text
          testID="plan-complete"
          style={{ color: t.text, fontWeight: "800" }}
        >
          Weekly plan complete
        </Text>
      )}
      {days.map((day) => {
        const index = plan.days.findIndex((d) => d.id === day.id);
        const active =
          activeWorkout?.planAssignment?.dayId === day.id &&
          isPlanDaySession(
            activeWorkout?.planAssignment,
            plan,
            progress.weekStart,
          );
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
                color: status === "Up next" ? t.text : t.secondary,
              }}
            >
              {status}
            </Text>
            {moves[day.id] && (
              <Text testID={`plan-day-${index + 1}-warm-up`} style={{ color: t.secondary }}>
                Warm-up: {moveNames(moves[day.id].warmUp)}
              </Text>
            )}
            {day.exercises.map((e) => (
              <Text key={e.exerciseId} style={{ color: t.text }}>
                {e.name} · {e.setCount} sets{targetLabel(e.target)}
              </Text>
            ))}
            {moves[day.id] && (
              <Text testID={`plan-day-${index + 1}-cool-down`} style={{ color: t.secondary }}>
                Cool-down: {moveNames(moves[day.id].coolDown)}
              </Text>
            )}
            <PrimaryButton
              testID={`start-plan-day-${index + 1}`}
              kind={active || (!activeWorkout && day.id === nextDayId) ? "primary" : "secondary"}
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
      {!compact && unmatchedSessions.length > 0 && (
        <Card>
          <Text
            testID="unmatched-workouts"
            style={{ fontSize: 17, fontWeight: "800", color: t.text }}
          >
            Workouts this week not on a plan day
          </Text>
          <Text style={{ color: t.secondary }}>
            These count toward your weekly total but not a specific day. Link
            one to choose what comes next.
          </Text>
          {unmatchedSessions.map((u) => {
            const suggested = u.suggestedDayId
              ? plan.days.find((d) => d.id === u.suggestedDayId)
              : null;
            const suggestedIndex = suggested
              ? plan.days.findIndex((d) => d.id === suggested.id) + 1
              : null;
            return (
              <View key={u.sessionId} style={{ gap: 8, marginTop: 12 }}>
                <Text style={{ color: t.text, fontWeight: "700" }}>
                  {u.name}
                </Text>
                <Text style={{ color: t.secondary }}>
                  {new Date(u.endedAt).toLocaleDateString()}
                </Text>
                {suggested && suggestedIndex && (
                  <PrimaryButton
                    testID={`link-workout-day-${suggestedIndex}`}
                    title={`Link to Day ${suggestedIndex}`}
                    onPress={() => link(u.sessionId, suggested.id)}
                  />
                )}
                <PrimaryButton
                  kind="secondary"
                  testID={`choose-plan-day-${u.name}`}
                  title={
                    suggested ? "Choose another day" : "Link to a plan day"
                  }
                  onPress={() => chooseDay(u.sessionId)}
                />
              </View>
            );
          })}
        </Card>
      )}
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
