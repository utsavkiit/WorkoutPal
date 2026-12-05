import React, { useEffect, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Screen, PrimaryButton, Card } from "../../src/components/ui";
import { WeeklyPlan } from "../../src/components/WeeklyPlan";
import { useApp } from "../../src/context/AppContext";
import { useTheme } from "../../src/theme";
import { listTrainingPlans } from "../../src/data/database";
import { TrainingPlan, selectPlan } from "../../src/plans/model";
import { requestWeeklyPlan } from "../../src/services/weeklyPlan";

export default function PlanScreen() {
  const t = useTheme();
  const router = useRouter();
  const { revision, refresh } = useApp();
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listTrainingPlans()
      .then(setPlans)
      .catch((e) => Alert.alert("Plan unavailable", e.message));
  }, [revision]);
  const current = selectPlan(plans);
  const upcoming = plans
    .filter((p) => p.effectiveWeek > (current?.effectiveWeek ?? ""))
    .filter((p) => p.id !== current?.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const generate = async () => {
    setBusy(true);
    try {
      const run = await requestWeeklyPlan();
      refresh();
      router.push(`/coach/plan/${run.id}`);
    } catch (e) {
      Alert.alert("Plan not ready", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <ScrollView
        testID="weekly-plan-scroll"
        contentContainerStyle={{ padding: 20, paddingBottom: 120, gap: 16 }}
      >
        <Text
          testID="screen-plan-title"
          style={{ fontSize: 32, fontWeight: "900", color: t.text }}
        >
          Plan
        </Text>
        <Text style={{ color: t.secondary }}>
          Follow your workout days whenever you can train. Your next workout
          follows your completed days.
        </Text>
        <WeeklyPlan />
        {!current && (
          <Card>
            <Text style={{ color: t.text, fontSize: 20, fontWeight: "800" }}>
              Your week, in order
            </Text>
            <Text style={{ color: t.secondary, marginTop: 8 }}>
              Ask Coach for a plan or choose saved workouts. No calendar dates
              required.
            </Text>
          </Card>
        )}
        {upcoming && current && (
          <Card>
            <Text style={{ color: t.text, fontWeight: "800" }}>
              Next week: {upcoming.name}
            </Text>
            <Text style={{ color: t.secondary }}>
              Your current week stays unchanged.
            </Text>
          </Card>
        )}
        <PrimaryButton
          testID="request-weekly-plan"
          disabled={busy}
          title={
            busy
              ? "Coach is preparing your plan…"
              : "Ask Coach for a weekly plan"
          }
          onPress={generate}
        />
        <PrimaryButton
          testID="build-weekly-plan"
          kind="secondary"
          title="Build from saved workouts"
          onPress={() => router.push("/plan-builder")}
        />
        <PrimaryButton
          kind="secondary"
          title="Saved workouts"
          onPress={() => router.push("/saved-workouts")}
        />
        <PrimaryButton
          kind="secondary"
          title="Recommendation history"
          onPress={() => router.push("/coach/plan-history")}
        />
      </ScrollView>
    </Screen>
  );
}
