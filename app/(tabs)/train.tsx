import React, { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "../../src/components/Text";
import { useRouter } from "expo-router";
import { Card, ListRow, PrimaryButton, Screen, ScreenTitle } from "../../src/components/ui";
import { MobilityPlan } from "../../src/components/MobilityPlan";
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
  const [section, setSection] = useState<"Strength" | "Mobility">("Strength");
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
        <View style={[styles.sections, { backgroundColor: t.elevated }]}>
          {(["Strength", "Mobility"] as const).map((name) => (
            <Pressable
              key={name}
              testID={`train-${name.toLowerCase()}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: section === name }}
              onPress={() => setSection(name)}
              style={[styles.section, section === name && { backgroundColor: t.surface }]}
            >
              <Text style={[styles.sectionText, { color: section === name ? t.text : t.secondary }]}>{name}</Text>
            </Pressable>
          ))}
        </View>
        {section === "Mobility" ? <MobilityPlan /> : <>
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
        </>}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sections: { flexDirection: "row", borderRadius: 14, padding: 4 },
  section: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  sectionText: { fontSize: 16, fontWeight: "600" },
});
