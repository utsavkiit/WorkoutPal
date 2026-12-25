import React, { useEffect, useState } from "react";
import { display } from "../src/typography";
import { Alert, FlatList, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../src/components/Text";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  createWorkout,
  archiveRoutine,
  duplicateRoutine,
  listRoutines,
} from "../src/data/database";
import { useApp } from "../src/context/AppContext";
import { Routine } from "../src/types";
import { Card, EmptyState, Screen, PrimaryButton } from "../src/components/ui";
import { useTheme } from "../src/theme";

export default function Routines() {
  const t = useTheme();
  const router = useRouter();
  const { revision, refresh } = useApp();
  const [items, setItems] = useState<Routine[]>([]);
  useEffect(() => {
    listRoutines().then(setItems);
  }, [revision]);
  const menu = (r: Routine) =>
    Alert.alert(r.name, undefined, [
      {
        text: "Start workout",
        onPress: async () => {
          await createWorkout(r.id);
          refresh();
          router.push("/workout");
        },
      },
      { text: "Edit", onPress: () => router.push(`/routine/${r.id}`) },
      {
        text: "Duplicate",
        onPress: async () => {
          await duplicateRoutine(r.id);
          refresh();
        },
      },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await archiveRoutine(r.id);
          refresh();
        },
      },
      { text: "Cancel", style: "cancel" },
    ]);
  return (
    <Screen>
      <View style={styles.header}>
        <Text
          testID="screen-routines-title"
          style={[styles.title, { color: t.text }]}
        >
          Saved workouts
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New routine"
          onPress={() => router.push("/routine/new")}
          style={[styles.add, { backgroundColor: t.accent }]}
        >
          <Ionicons name="add" size={25} color={t.onAccent} />
        </Pressable>
      </View>
      <PrimaryButton
        kind="secondary"
        title="Back to Train"
        onPress={() => router.replace("/train")}
      />
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="📋"
            title="Build your first routine"
            body="Choose exercises once, then start training in seconds."
          />
        }
        renderItem={({ item }) => (
          <Card style={styles.card}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open routine ${item.name}`}
              onPress={() => router.push(`/routine/${item.id}`)}
              onLongPress={() => menu(item)}
              style={styles.openRoutine}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: t.text }]}>
                  {item.name}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[styles.detail, { color: t.secondary }]}
                >
                  {item.exercises.length
                    ? item.exercises
                        .map((e) => `${e.exercise?.name} ×${e.setCount}`)
                        .join("  ·  ")
                    : "No exercises"}
                </Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Routine options for ${item.name}`}
              onPress={() => menu(item)}
              hitSlop={12}
              style={styles.options}
            >
              <Ionicons
                name="ellipsis-horizontal"
                size={22}
                color={t.secondary}
              />
            </Pressable>
          </Card>
        )}
      />
    </Screen>
  );
}
const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: { ...display(32) },
  add: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  list: { paddingHorizontal: 20, paddingBottom: 110, flexGrow: 1 },
  card: {
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  openRoutine: { flex: 1, flexDirection: "row", alignItems: "center" },
  options: { padding: 8, marginRight: -8 },
  name: { fontSize: 18, fontWeight: "800", marginBottom: 6 },
  detail: { lineHeight: 20 },
});
