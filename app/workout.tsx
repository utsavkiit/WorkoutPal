import React, { useEffect, useState } from "react";
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../src/components/Text";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ExercisePicker } from "../src/components/ExercisePicker";
import { ExerciseProgress } from "../src/components/ExerciseProgress";
import { Stepper } from "../src/components/Stepper";
import { WorkoutMovesCard } from "../src/components/WorkoutMoves";
import { Card, EmptyState, FullScreen, PrimaryButton } from "../src/components/ui";
import {
  addExerciseToWorkout,
  addSet,
  discardWorkout,
  finishWorkout,
  getActiveWorkout,
  getWorkoutMoves,
  getWorkoutTargets,
  listExerciseHistory,
  moveWorkoutExercise,
  removeSet,
  removeWorkoutExercise,
  setSetCompletion,
  updateSet,
} from "../src/data/database";
import { useApp } from "../src/context/AppContext";
import { useTheme } from "../src/theme";
import type { SetTarget } from "../src/plans/model";
import { WorkoutExercise, WorkoutSet } from "../src/types";
import {
  secondsToClock,
  validReps,
  validWeight,
  workoutDuration,
} from "../src/utils";
import {
  ExerciseSession,
  rangeLabel,
  setDefaults,
  SetRecommendation,
  stepReps,
  stepWeight,
} from "../src/training/recommendation";
import { canCompleteSet, previousLabel } from "../src/domain";

const NO_HISTORY: ExerciseSession[] = [];

function SetRow({
  set,
  type,
  recommended,
  onChanged,
  onComplete,
}: {
  set: WorkoutSet;
  recommended: SetRecommendation;
  type: "weighted" | "bodyweight";
  onChanged: () => void;
  onComplete: () => void;
}) {
  const t = useTheme();
  // Recommended values only fill the boxes. Nothing is saved until the user
  // changes a value or completes the set.
  const startWeight = (set.weight ?? recommended.weight)?.toString() ?? "";
  const startReps = (set.reps ?? recommended.reps).toString();
  const [weight, setWeight] = useState(startWeight);
  const [reps, setReps] = useState(startReps);
  const [completedAt, setCompletedAt] = useState(set.completedAt);
  const [saving, setSaving] = useState(false);
  useEffect(() => setWeight(startWeight), [startWeight]);
  useEffect(() => setReps(startReps), [startReps]);
  useEffect(() => setCompletedAt(set.completedAt), [set.completedAt]);
  const saveWeight = (value: string) =>
    updateSet(set.id, "weight", value === "" ? null : Number(value));
  const saveReps = (value: string) =>
    updateSet(set.id, "reps", value === "" ? null : Number(value));
  const finish = async () => {
    if (saving) return;
    const wasCompletedAt = completedAt;
    const completing = !wasCompletedAt;
    const repValue = reps === "" ? null : Number(reps);
    const weightValue = weight === "" ? null : Number(weight);
    if (completing && !canCompleteSet(type, weightValue, repValue))
      return Alert.alert(
        type === "weighted"
          ? "Enter weight and reps first"
          : "Enter reps first",
      );
    setCompletedAt(completing ? new Date().toISOString() : null);
    setSaving(true);
    try {
      await setSetCompletion(
        set.id,
        completing
          ? { completed: true, weight: weightValue, reps: repValue! }
          : { completed: false },
      );
      if (completing) onComplete();
      onChanged();
    } catch (error) {
      setCompletedAt(wasCompletedAt);
      Alert.alert(
        "Set not saved",
        error instanceof Error ? error.message : String(error),
      );
      onChanged();
    } finally {
      setSaving(false);
    }
  };
  const previous = previousLabel(set.previous);
  return (
    <View style={[styles.set, completedAt && { opacity: 0.58 }]}>
      <View style={styles.setHeader}>
        <Text style={[styles.setNumber, { color: t.text }]}>
          Set {set.setNumber}
        </Text>
        <Text numberOfLines={1} style={[styles.previous, { color: t.secondary }]}>
          {set.previous ? `Last time ${previous}` : "First time"}
        </Text>
        {!completedAt && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove set"
            hitSlop={12}
            onPress={async () => {
              await removeSet(set.id);
              onChanged();
            }}
          >
            <Ionicons name="close" size={18} color={t.secondary} />
          </Pressable>
        )}
      </View>
      <View style={styles.setRow}>
        {type === "weighted" && (
          <Stepper
            label={`Set ${set.setNumber} weight`}
            lessLabel={`Set ${set.setNumber} less weight`}
            moreLabel={`Set ${set.setNumber} more weight`}
            value={weight}
            hint={
              recommended.weightRange
                ? rangeLabel(recommended.weightRange, set.unit)
                : `Start light (${set.unit})`
            }
            disabled={Boolean(completedAt)}
            keyboardType="decimal-pad"
            onChangeText={(v) => validWeight(v) && setWeight(v)}
            onBlur={() => saveWeight(weight)}
            onStep={(direction) => {
              const next = stepWeight(weight, set.unit, direction);
              setWeight(next);
              saveWeight(next);
            }}
          />
        )}
        <Stepper
          label={`Set ${set.setNumber} reps`}
          lessLabel={`Set ${set.setNumber} fewer reps`}
          moreLabel={`Set ${set.setNumber} more reps`}
          value={reps}
          hint={rangeLabel(recommended.repsRange, "reps")}
          disabled={Boolean(completedAt)}
          keyboardType="number-pad"
          onChangeText={(v) => validReps(v) && setReps(v)}
          onBlur={() => saveReps(reps)}
          onStep={(direction) => {
            const next = stepReps(reps, direction);
            setReps(next);
            saveReps(next);
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            completedAt ? "Mark set incomplete" : "Complete set"
          }
          accessibilityState={{ disabled: saving, selected: Boolean(completedAt) }}
          disabled={saving}
          onPress={finish}
          style={[
            styles.check,
            { backgroundColor: completedAt ? t.train : t.elevated },
          ]}
        >
          <Ionicons
            name="checkmark"
            size={22}
            color={completedAt ? t.onTrain : t.secondary}
          />
        </Pressable>
      </View>
    </View>
  );
}

function ExerciseCard({
  exercise,
  history,
  target,
  index,
  total,
  onChanged,
  onComplete,
}: {
  exercise: WorkoutExercise;
  history: ExerciseSession[];
  target?: SetTarget;
  index: number;
  total: number;
  onChanged: () => void;
  onComplete: () => void;
}) {
  const t = useTheme();
  const { preferences } = useApp();
  const [showProgress, setShowProgress] = useState(false);
  const recommended = setDefaults(exercise.exerciseType, history, exercise.sets, target);
  const weighted = exercise.exerciseType === "weighted";
  const source = !target
    ? history.length ? " · From your last workouts" : ""
    : weighted && !target.weight ? " · Coach's reps" : " · Coach's plan";
  const remove = () =>
    Alert.alert(
      `Remove ${exercise.exerciseName}?`,
      "Any sets logged for this exercise will be deleted.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            await removeWorkoutExercise(exercise.id);
            onChanged();
          },
        },
      ],
    );
  return (
    <Card style={styles.exerciseCard}>
      <View style={styles.exerciseHeader}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.exerciseName, { color: t.text }]}>
            {exercise.exerciseName}
          </Text>
          <Text style={{ color: t.secondary }}>
            {weighted ? "Weighted" : "Bodyweight"}{source}
          </Text>
        </View>
        <View style={styles.exerciseActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Move ${exercise.exerciseName} up`}
            disabled={index === 0}
            onPress={async () => {
              await moveWorkoutExercise(exercise.id, -1);
              onChanged();
            }}
          >
            <Ionicons
              name="arrow-up"
              size={20}
              color={index === 0 ? t.border : t.secondary}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Move ${exercise.exerciseName} down`}
            disabled={index === total - 1}
            onPress={async () => {
              await moveWorkoutExercise(exercise.id, 1);
              onChanged();
            }}
          >
            <Ionicons
              name="arrow-down"
              size={20}
              color={index === total - 1 ? t.border : t.secondary}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${exercise.exerciseName}`}
            onPress={remove}
          >
            <Ionicons name="trash-outline" size={20} color={t.danger} />
          </Pressable>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Progress for ${exercise.exerciseName}`}
        accessibilityState={{ expanded: showProgress }}
        onPress={() => setShowProgress((open) => !open)}
        style={styles.progressLink}
      >
        <Ionicons name="stats-chart" size={16} color={t.text} />
        <Text style={{ color: t.text, fontWeight: "700" }}>Progress</Text>
        <Ionicons
          name={showProgress ? "chevron-up" : "chevron-down"}
          size={16}
          color={t.secondary}
        />
      </Pressable>
      {showProgress && (
        <ExerciseProgress
          name={exercise.exerciseName}
          type={exercise.exerciseType}
          history={history}
          unit={exercise.sets[0]?.unit ?? preferences.unit}
        />
      )}
      {exercise.sets.map((set, setIndex) => (
        <SetRow
          key={set.id}
          set={set}
          type={exercise.exerciseType}
          recommended={recommended[setIndex]}
          onChanged={onChanged}
          onComplete={onComplete}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add set to ${exercise.exerciseName}`}
        onPress={async () => {
          await addSet(exercise.id);
          onChanged();
        }}
        style={[styles.addSet, { backgroundColor: t.elevated }]}
      >
        <Ionicons name="add" size={18} color={t.text} />
        <Text style={{ color: t.text, fontWeight: "800" }}>Add set</Text>
      </Pressable>
    </Card>
  );
}

function TimerBanner() {
  const t = useTheme();
  const { timerEnd, cancelTimer } = useApp();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!timerEnd) return;
    const id = setInterval(() => tick((v) => v + 1), 500);
    return () => clearInterval(id);
  }, [timerEnd]);
  if (!timerEnd) return null;
  const remaining = Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000));
  return (
    <View testID="rest-timer" style={[styles.timer, { backgroundColor: t.accent }]}>
      <Ionicons name="timer-outline" size={21} color={t.onAccent} />
      <Text style={[styles.timerText, { color: t.onAccent }]}>
        {remaining ? `Rest ${secondsToClock(remaining)}` : "Rest complete"}
      </Text>
      <Pressable onPress={cancelTimer}>
        <Text style={[styles.timerSkip, { color: t.onAccent }]}>{remaining ? "Skip" : "Dismiss"}</Text>
      </Pressable>
    </View>
  );
}

export default function ActiveWorkout() {
  const t = useTheme();
  const router = useRouter();
  const { refresh, startTimer, cancelTimer } = useApp();
  const [workout, setWorkout] =
    useState<Awaited<ReturnType<typeof getActiveWorkout>>>(null);
  const [picker, setPicker] = useState(false);
  const [stamp, setStamp] = useState(0);
  const [history, setHistory] = useState<Record<string, ExerciseSession[]>>({});
  const [moves, setMoves] = useState<Awaited<ReturnType<typeof getWorkoutMoves>> | null>(null);
  const [targets, setTargets] = useState<Record<string, SetTarget>>({});
  useEffect(() => {
    let alive = true;
    (async () => {
      const next = await getActiveWorkout();
      // Recommendations are a help, never a reason not to log.
      const past = await listExerciseHistory(
        next?.exercises.map((e) => e.exerciseId) ?? [],
      ).catch((error: unknown) => {
        console.warn("[workout] exercise history failed:", error);
        return {};
      });
      const planned = await getWorkoutTargets(next?.planAssignment).catch(
        (error: unknown) => {
          console.warn("[workout] plan targets failed:", error);
          return {};
        },
      );
      const around = next && await getWorkoutMoves(next.id).catch(
        (error: unknown) => {
          console.warn("[workout] warm-up and cool-down failed:", error);
          return null;
        },
      );
      if (!alive) return;
      setMoves(around);
      setHistory(past);
      setTargets(planned);
      setWorkout(next);
    })();
    return () => {
      alive = false;
    };
  }, [stamp]);
  const changed = () => {
    setStamp((v) => v + 1);
    refresh();
  };
  if (!workout)
    return (
      <FullScreen>
        <EmptyState
          icon="✓"
          title="No active workout"
          body="Start one from Today."
        />
        <View style={{ padding: 20 }}>
          <PrimaryButton title="Done" onPress={() => router.replace("/")} />
        </View>
      </FullScreen>
    );
  const finish = async () => {
    try {
      await finishWorkout(workout.id);
      await cancelTimer();
      changed();
      router.replace("/progress");
    } catch (e) {
      Alert.alert("Not finished", e instanceof Error ? e.message : String(e));
    }
  };
  const discard = () =>
    Alert.alert(
      "Discard workout?",
      "This active workout and its sets will be permanently removed.",
      [
        { text: "Keep workout", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: async () => {
            await discardWorkout(workout.id);
            await cancelTimer();
            changed();
            router.replace("/");
          },
        },
      ],
    );
  return (
    <FullScreen>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.top}>
          <Pressable
            accessibilityLabel="Close workout"
            onPress={() => router.back()}
            style={styles.headerAction}
          >
            <Ionicons name="chevron-down" size={28} color={t.text} />
          </Pressable>
          <View style={styles.workoutTitle}>
            <Text
              testID="active-workout-name"
              numberOfLines={1}
              style={[styles.workoutName, { color: t.text }]}
            >
              {workout.name}
            </Text>
            <Text style={{ color: t.secondary }}>
              {workoutDuration(workout.startedAt)}
            </Text>
          </View>
          <Pressable
            testID="finish-workout"
            accessibilityRole="button"
            accessibilityLabel="Finish workout"
            onPress={finish}
            style={styles.headerAction}
          >
            <Text style={[styles.finish, { color: t.text }]}>Finish</Text>
          </Pressable>
        </View>
        <TimerBanner />
        <FlatList
          data={workout.exercises}
          keyExtractor={(e) => e.id}
          testID="workout-scroll"
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            moves && (
              <WorkoutMovesCard
                sessionId={workout.id}
                section="warmUp"
                moves={moves.warmUp}
                planned={moves.planned.warmUp}
              />
            )
          }
          ListEmptyComponent={
            <EmptyState
              icon="＋"
              title="Add your first exercise"
              body="Build this workout as you go."
            />
          }
          renderItem={({ item, index }) => (
            <ExerciseCard
              exercise={item}
              history={history[item.exerciseId] ?? NO_HISTORY}
              target={targets[item.exerciseId]}
              index={index}
              total={workout.exercises.length}
              onChanged={changed}
              onComplete={startTimer}
            />
          )}
          ListFooterComponent={
            <View style={{ gap: 12 }}>
              <PrimaryButton
                testID="add-workout-exercise"
                title="Add exercise"
                kind="secondary"
                onPress={() => setPicker(true)}
              />
              {moves && (
                <WorkoutMovesCard
                  sessionId={workout.id}
                  section="coolDown"
                  moves={moves.coolDown}
                  planned={moves.planned.coolDown}
                />
              )}
              <PrimaryButton
                testID="finish-workout-footer"
                title="Finish workout"
                onPress={finish}
              />
              <PrimaryButton
                testID="discard-workout"
                title="Discard workout"
                kind="danger"
                onPress={discard}
              />
            </View>
          }
        />
        <ExercisePicker
          visible={picker}
          onClose={() => setPicker(false)}
          onSelect={async (exercise) => {
            await addExerciseToWorkout(workout.id, exercise.id);
            setPicker(false);
            changed();
          }}
        />
      </KeyboardAvoidingView>
    </FullScreen>
  );
}
const styles = StyleSheet.create({
  top: {
    height: 62,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
  },
  headerAction: {
    width: 72,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  workoutTitle: { flex: 1, minWidth: 0, alignItems: "center" },
  workoutName: { fontSize: 17, fontWeight: "800", maxWidth: "100%" },
  finish: { fontSize: 16, fontWeight: "900" },
  content: { padding: 14, paddingBottom: 50, gap: 12 },
  exerciseCard: { padding: 14 },
  exerciseHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  exerciseName: { fontSize: 18, fontWeight: "800", marginBottom: 3 },
  exerciseActions: { flexDirection: "row", gap: 16 },
  progressLink: {
    alignSelf: "flex-start",
    minHeight: 44,
    marginBottom: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  set: { marginBottom: 14, gap: 6 },
  setHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  setNumber: { fontSize: 14, fontWeight: "700" },
  previous: { flex: 1, fontSize: 13 },
  setRow: { flexDirection: "row", gap: 8 },
  check: {
    width: 46,
    height: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  addSet: {
    height: 42,
    borderRadius: 11,
    marginTop: 8,
    flexDirection: "row",
    gap: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  timer: {
    marginHorizontal: 14,
    borderRadius: 13,
    height: 48,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  timerText: { fontSize: 16, fontWeight: "900", flex: 1 },
  timerSkip: { fontWeight: "800" },
});
