import React, { useEffect, useState } from "react";
import { Alert, ScrollView } from "react-native";
import { Text } from "../../src/components/Text";
import { useRouter } from "expo-router";
import { Card, ListRow, PrimaryButton, Screen, ScreenTitle } from "../../src/components/ui";
import { WeeklyPlan } from "../../src/components/WeeklyPlan";
import { useApp } from "../../src/context/AppContext";
import { useTheme } from "../../src/theme";
import { listTrainingPlans } from "../../src/data/database";
import { TrainingPlan, selectPlan } from "../../src/plans/model";
import { requestWeeklyPlan } from "../../src/services/weeklyPlan";

export default function TrainScreen() {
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
        contentContainerStyle={{ padding: 16, paddingBottom: 60, gap: 14 }}
      >
        <ScreenTitle testID="screen-train-title" title="Train" />
        <WeeklyPlan />
        {!current && (
          <Card>
            <Text style={{ color: t.text, fontSize: 19, fontWeight: "700" }}>
              Your week, in order
            </Text>
            <Text style={{ color: t.secondary, marginTop: 8 }}>
              Plan your training days once, then do them in order whenever you can
              train. No calendar dates needed.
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
          kind={current ? "secondary" : "primary"}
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
        <Card style={{ paddingVertical: 0 }}>
          <ListRow first title="Saved workouts" onPress={() => router.push("/saved-workouts")} />
          <ListRow title="Recommendation history" onPress={() => router.push("/coach/plan-history")} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
