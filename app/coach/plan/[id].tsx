import { requestWeeklyPlan } from "../../../src/services/weeklyPlan";
import { display } from "../../../src/typography";
import React, { useEffect, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { Text } from "../../../src/components/Text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Screen, Card, PrimaryButton } from "../../../src/components/ui";
import {
  listPlanRuns,
  listPlanDecisions,
  decidePlanRun,
  listTrainingPlans,
} from "../../../src/data/database";
import { PlanRun } from "../../../src/plans/coaching";
import { PlanDecision, TrainingPlan } from "../../../src/plans/model";
import { useApp } from "../../../src/context/AppContext";
import { useTheme } from "../../../src/theme";
import { targetLabel } from "../../../src/training/recommendation";
export default function PlanRecommendation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const t = useTheme();
  const { revision, refresh } = useApp();
  const [run, setRun] = useState<PlanRun | null>(null);
  const [decision, setDecision] = useState<PlanDecision>();
  const [plan, setPlan] = useState<TrainingPlan>();
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    Promise.all([listPlanRuns(), listPlanDecisions(), listTrainingPlans()])
      .then(([r, d, p]) => {
        setRun(r.find((v) => v.id === id) ?? null);
        const chosen = d.find((v) => v.id === id);
        setDecision(chosen);
        setPlan(p.find((v) => v.id === chosen?.planId));
        setLoaded(true);
      })
      .catch((e) => Alert.alert("Recommendation unavailable", e.message));
  }, [id, revision]);
  const decide = async (accept: boolean) => {
    setBusy(true);
    try {
      await decidePlanRun(id, accept);
      refresh();
    } catch (e) {
      Alert.alert("Plan not changed", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!run)
    return (
      <Screen>
        <Text style={{ padding: 20, color: t.text }}>
          {loaded
            ? "Recommendation unavailable. Sync and try again."
            : "Loading recommendation…"}
        </Text>
      </Screen>
    );
  const context = run.input.context;
  return (
    <Screen>
      <ScrollView
        testID="plan-recommendation-scroll"
        contentContainerStyle={{ padding: 20, paddingBottom: 90, gap: 14 }}
      >
        <Text style={{ ...display(28), color: t.text }}>
          Recommended weekly plan
        </Text>
        <Text style={{ color: t.secondary }}>
          {new Date(run.createdAt).toLocaleString()} ·{" "}
          {decision?.status ?? run.status}
        </Text>
        {(run.status === "failed" ||
          (run.status === "processing" &&
            Date.now() - Date.parse(run.createdAt) >= 15 * 60_000)) && (
          <PrimaryButton
            disabled={busy}
            title="Retry generation"
            onPress={async () => {
              setBusy(true);
              try {
                const retry = await requestWeeklyPlan(run.id);
                refresh();
                router.replace(`/coach/plan/${retry.id}`);
              } catch (e) {
                Alert.alert("Retry failed", (e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
        )}
        {run.error && (
          <Text accessibilityRole="alert" style={{ color: t.danger }}>
            {run.error}
          </Text>
        )}
        {run.status === "processing" && (
          <Text style={{ color: t.secondary }}>
            Generation has not finished. Sync to check for a result. Your active
            plan is unchanged.
          </Text>
        )}
        {run.proposal && (
          <>
            <Text style={{ fontSize: 22, fontWeight: "800", color: t.text }}>
              {run.proposal.name}
            </Text>
            <Text style={{ color: t.text, lineHeight: 22 }}>
              {run.proposal.rationale}
            </Text>
            {run.proposal.days.map((day, index) => (
              <Card key={day.id} style={{ gap: 8 }}>
                <Text
                  style={{ fontSize: 19, fontWeight: "800", color: t.text }}
                >
                  Day {index + 1} — {day.name}
                </Text>
                {day.exercises.map((e) => (
                  <Text key={e.exerciseId} style={{ color: t.text }}>
                    {e.name} · {e.setCount} sets{targetLabel(e.target)}
                  </Text>
                ))}
                <Text style={{ color: t.secondary }}>{day.rationale}</Text>
                {day.evidenceWorkoutIds.map((evidenceId) => {
                  const workout = context.evidenceWorkouts.find(
                    (w) => w.id === evidenceId,
                  );
                  return (
                    <Text key={evidenceId} style={{ color: t.secondary }}>
                      Evidence: {workout?.name} ·{" "}
                      {workout
                        ? new Date(workout.endedAt).toLocaleDateString()
                        : evidenceId}
                    </Text>
                  );
                })}
              </Card>
            ))}
            {run.proposal.limitations.map((l, i) => (
              <Text key={i} style={{ color: t.secondary }}>
                {l}
              </Text>
            ))}
          </>
        )}
        {run.input.currentPlan && (
          <Card style={{ gap: 8 }}>
            <Text style={{ color: t.text, fontWeight: "800" }}>
              Previous plan: {run.input.currentPlan.name}
            </Text>
            {run.input.currentPlan.days.map((d, i) => (
              <Text key={d.id} style={{ color: t.secondary }}>
                Day {i + 1} — {d.name}:{" "}
                {d.exercises.map((e) => `${e.name} × ${e.setCount}`).join(", ")}
              </Text>
            ))}
          </Card>
        )}
        <Card style={{ gap: 8 }}>
          <Text style={{ color: t.text, fontWeight: "800" }}>
            Information used
          </Text>
          <Text style={{ color: t.text }}>
            {context.profile.constraints.availableDaysPerWeek} workouts per week
            · {context.profile.constraints.sessionMinutes} minutes per workout
          </Text>
          <Text style={{ color: t.secondary }}>
            Goals:{" "}
            {context.profile.goals
              .filter((g) => g.status === "active")
              .map((g) => g.focus.type.replaceAll("_", " "))
              .join(", ")}
          </Text>
          <Text style={{ color: t.secondary }}>
            Equipment:{" "}
            {context.profile.constraints.equipment.join(", ") ||
              "Not specified"}
          </Text>
          <Text style={{ color: t.secondary }}>
            {context.evidenceWorkouts.length} supplied workouts ·{" "}
            {context.recentCheckIns.length} check-ins ·{" "}
            {context.memories?.length ?? 0} memories
          </Text>
          <Text style={{ color: t.secondary }}>
            Analyzed period: {context.metrics.period.startDate}–
            {context.metrics.period.endDate}.{" "}
            {context.truncation.workoutsOmitted} workouts omitted from the
            bounded context.
          </Text>
          {context.evidenceWorkouts.map((w) => (
            <Text key={w.id} style={{ color: t.secondary }}>
              {w.name} · {new Date(w.endedAt).toLocaleDateString()} ·{" "}
              {w.exercises.reduce((n, e) => n + e.sets.length, 0)} completed
              sets
            </Text>
          ))}
        </Card>
        <Card style={{ gap: 8 }}>
          <Text style={{ color: t.text, fontWeight: "800" }}>
            Generation record
          </Text>
          <Text style={{ color: t.secondary }}>
            {run.provider} · {run.returnedModel ?? run.requestedModel}
          </Text>
          <Text style={{ color: t.secondary }}>
            {run.modelVersionUnavailableReason ??
              "Provider model identifier captured."}
          </Text>
          <Text style={{ color: t.secondary }}>
            Prompt {run.promptVersion} · input and output preserved
          </Text>
          {run.replayOf && (
            <Text style={{ color: t.secondary }}>
              Replay only. This result cannot change your plan.
            </Text>
          )}
        </Card>
        {!decision && run.status === "succeeded" && !run.replayOf && (
          <View style={{ gap: 10 }}>
            <Text style={{ color: t.secondary }}>
              {run.input.currentPlan
                ? "Accepting schedules this plan for next week."
                : "Start this sequence when you can. A full new week starts Monday."}
            </Text>
            <PrimaryButton
              testID="accept-weekly-plan"
              disabled={busy}
              title="Accept weekly plan"
              onPress={() => decide(true)}
            />
            <PrimaryButton
              kind="secondary"
              disabled={busy}
              title="Decline"
              onPress={() => decide(false)}
            />
          </View>
        )}
        {decision?.status === "accepted" && (
          <>
            <Text style={{ color: t.secondary }}>
              Saved{plan ? ` · effective week ${plan.effectiveWeek}` : ""}
            </Text>
            <PrimaryButton
              title="Open Plan"
              onPress={() => router.push("/train")}
            />
          </>
        )}
        <PrimaryButton
          kind="secondary"
          title="Back"
          onPress={() => router.back()}
        />
      </ScrollView>
    </Screen>
  );
}
