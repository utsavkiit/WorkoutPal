import React, { useCallback, useState } from "react";
import { display } from "../src/typography";
import { Alert, ScrollView, View } from "react-native";
import { Text, TextInput } from "../src/components/Text";
import { useRouter, useFocusEffect } from "expo-router";
import { Card, PrimaryButton, Screen } from "../src/components/ui";
import { listRoutines, createManualPlan } from "../src/data/database";
import { Routine } from "../src/types";
import { useApp } from "../src/context/AppContext";
import { useTheme } from "../src/theme";
export default function PlanBuilder() {
  const t = useTheme();
  const router = useRouter();
  const { refresh } = useApp();
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [name, setName] = useState("My weekly plan");
  const [busy, setBusy] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      listRoutines()
        .then((rows) => {
          if (active) setRoutines(rows);
        })
        .catch((e) => Alert.alert("Saved workouts unavailable", e.message));
      return () => {
        active = false;
      };
    }, []),
  );
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await createManualPlan(name, ids);
      refresh();
      router.replace("/train");
    } catch (e) {
      Alert.alert("Plan not saved", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <ScrollView
        testID="plan-builder-scroll"
        contentContainerStyle={{ padding: 20, paddingBottom: 90, gap: 14 }}
      >
        <Text style={{ ...display(28), color: t.text }}>
          Build your plan
        </Text>
        <TextInput
          testID="plan-name"
          accessibilityLabel="Plan name"
          value={name}
          onChangeText={setName}
          maxLength={100}
          style={{
            minHeight: 52,
            borderWidth: 1,
            borderColor: t.border,
            borderRadius: 12,
            padding: 12,
            color: t.text,
          }}
        />
        <Text style={{ color: t.secondary }}>
          Add workouts in the order you want to train. Replacements begin next
          week.
        </Text>
        {ids.map((id, index) => (
          <Card key={`${id}-${index}`} style={{ gap: 8 }}>
            <Text style={{ color: t.text }}>
              Day {index + 1} — {routines.find((r) => r.id === id)?.name}
            </Text>
            <View style={{ gap: 6 }}>
              {index > 0 && (
                <PrimaryButton
                  kind="secondary"
                  title={`Move Day ${index + 1} earlier`}
                  onPress={() =>
                    setIds((v) => {
                      const copy = [...v];
                      [copy[index - 1], copy[index]] = [
                        copy[index],
                        copy[index - 1],
                      ];
                      return copy;
                    })
                  }
                />
              )}
              <PrimaryButton
                kind="secondary"
                title={`Remove Day ${index + 1}`}
                onPress={() => setIds((v) => v.filter((_, i) => i !== index))}
              />
            </View>
          </Card>
        ))}
        {routines
          .filter((r) => r.exercises.length > 0)
          .map((r, index) => (
            <PrimaryButton
              key={r.id}
              testID={`add-plan-workout-${index}`}
              kind="secondary"
              disabled={ids.length >= 7}
              title={`Add ${r.name}`}
              onPress={() => setIds((v) => [...v, r.id])}
            />
          ))}
        {!routines.length && (
          <PrimaryButton
            title="Create a saved workout"
            onPress={() => router.push("/routine/new")}
          />
        )}
        <PrimaryButton
          testID="save-weekly-plan"
          title="Save plan"
          disabled={busy || !ids.length || !name.trim()}
          onPress={save}
        />
        <PrimaryButton
          kind="secondary"
          title="Cancel"
          onPress={() => router.back()}
        />
      </ScrollView>
    </Screen>
  );
}
