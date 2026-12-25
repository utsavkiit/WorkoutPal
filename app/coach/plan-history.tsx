import React, { useEffect, useState } from "react";
import { display } from "../../src/typography";
import { Alert, ScrollView } from "react-native";
import { Text } from "../../src/components/Text";
import { useRouter } from "expo-router";
import { Screen, Card, PrimaryButton } from "../../src/components/ui";
import { listPlanRuns, listPlanDecisions } from "../../src/data/database";
import { PlanRun } from "../../src/plans/coaching";
import { PlanDecision } from "../../src/plans/model";
import { useApp } from "../../src/context/AppContext";
import { useTheme } from "../../src/theme";
export default function PlanHistory() {
  const t = useTheme();
  const router = useRouter();
  const { revision } = useApp();
  const [runs, setRuns] = useState<PlanRun[]>([]);
  const [decisions, setDecisions] = useState<PlanDecision[]>([]);
  useEffect(() => {
    Promise.all([listPlanRuns(), listPlanDecisions()])
      .then(([r, d]) => {
        setRuns(r);
        setDecisions(d);
      })
      .catch((e) => Alert.alert("History unavailable", e.message));
  }, [revision]);
  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 90, gap: 14 }}
      >
        <Text style={{ ...display(28), color: t.text }}>
          Plan recommendations
        </Text>
        {!runs.length && (
          <Text style={{ color: t.secondary }}>
            Your recommendations and their explanations will appear here.
          </Text>
        )}
        {runs.map((run) => (
          <Card key={run.id} style={{ gap: 8 }}>
            <Text style={{ color: t.text, fontWeight: "800" }}>
              {run.proposal?.name ?? "Plan generation"}
            </Text>
            <Text style={{ color: t.secondary }}>
              {new Date(run.createdAt).toLocaleString()} ·{" "}
              {decisions.find((d) => d.id === run.id)?.status ?? run.status}
              {run.replayOf ? " · Replay" : ""}
            </Text>
            <PrimaryButton
              kind="secondary"
              title="View recommendation"
              onPress={() => router.push(`/coach/plan/${run.id}`)}
            />
          </Card>
        ))}
        <PrimaryButton
          kind="secondary"
          title="Back"
          onPress={() => router.back()}
        />
      </ScrollView>
    </Screen>
  );
}
