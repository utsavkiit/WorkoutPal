import React, { useEffect, useRef, useState } from 'react';
import { display } from '../../src/typography';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CalorieGoal } from '../../src/components/CalorieGoal';
import { ConfidenceIcon } from '../../src/components/ConfidenceIcon';
import { MacroRow } from '../../src/components/MacroRow';
import { Micronutrients } from '../../src/components/Micronutrients';
import { Text } from '../../src/components/Text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, ListRow, PrimaryButton, Screen, ScreenTitle } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { deleteFoodEntry, getNutritionGoals, listFoodLog, listRegimen, rateFoodEntry, undoDeleteFoodEntry } from '../../src/data/database';
import { CONFIDENCES, CONFIDENCE_LABELS, Confidence, FoodLogEntry, MEALS, MEAL_LABELS, Meal, dayLabel, defaultMeal, formatKcal, formatMacro, formatQuantity, localDayKey, shiftDay, totalMacros } from '../../src/nutrition/food';
import { NutritionGoals } from '../../src/nutrition/goals';
import { totalMicros } from '../../src/nutrition/micros';
import { RegimenVersion, regimenOn, supplementMicros } from '../../src/regimen/regimen';
import { useTheme } from '../../src/theme';

export default function FoodScreen() {
  const t = useTheme(); const router = useRouter(); const { revision, refresh, syncNow } = useApp();
  const [day, setDay] = useState(localDayKey());
  const [entries, setEntries] = useState<FoodLogEntry[]>([]);
  const [goals, setGoals] = useState<NutritionGoals | null>(null);
  const [regimen, setRegimen] = useState<RegimenVersion[]>([]);
  const [undo, setUndo] = useState<FoodLogEntry | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const today = localDayKey();

  useEffect(() => {
    let cancelled = false;
    Promise.all([listFoodLog(day), getNutritionGoals(day), listRegimen()]).then(([items, next, versions]) => { if (!cancelled) { setEntries(items); setGoals(next); setRegimen(versions); } }).catch(console.warn);
    return () => { cancelled = true; };
  }, [day, revision]);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const remove = async (entry: FoodLogEntry) => {
    await deleteFoodEntry(entry.id); refresh(); void syncNow().catch(console.warn); setUndo(entry);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
  };
  const restore = async () => { if (!undo) return; const id = undo.id; setUndo(null); await undoDeleteFoodEntry(id); refresh(); void syncNow().catch(console.warn); };
  const rate = async (entry: FoodLogEntry, level: Confidence) => { await rateFoodEntry(entry.id, level); refresh(); void syncNow().catch(console.warn); };
  const chooseConfidence = (entry: FoodLogEntry) => Alert.alert('How sure are you of the calories?', entry.foodName, [...CONFIDENCES.map(level => ({ text: CONFIDENCE_LABELS[level], onPress: () => { void rate(entry, level).catch(console.warn); } })), { text: 'Cancel', style: 'cancel' as const }]);
  const add = (meal: Meal) => router.push({ pathname: '/food/add', params: { day, meal } });

  const total = totalMacros(entries);
  // Supplements are assumed taken, but not on days that have not come yet.
  const micros = totalMicros(entries, day <= today ? supplementMicros(regimen, day) : {});
  const taking = regimenOn(regimen, day).filter(item => item.active);
  return <Screen>
    <ScrollView testID="food-scroll" contentContainerStyle={styles.content}>
      <ScreenTitle testID="screen-food-title" title="Food" />
      <View style={styles.dayRow}>
        <Pressable testID="food-prev-day" accessibilityRole="button" accessibilityLabel="Previous day" onPress={() => setDay(shiftDay(day, -1))} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="chevron-back" size={24} color={t.text} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={day === today ? 'Today' : 'Jump to today'} onPress={() => setDay(today)} style={styles.dayLabelButton}><Text testID="food-day-label" style={[styles.dayLabel, { color: t.text }]}>{dayLabel(day, today)}</Text></Pressable>
        <Pressable testID="food-next-day" accessibilityRole="button" accessibilityLabel="Next day" onPress={() => setDay(shiftDay(day, 1))} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="chevron-forward" size={24} color={t.text} /></Pressable>
      </View>
      <Card>
        <Text testID="food-total-calories" style={[styles.kcal, { color: t.text }]}>{formatKcal(total.calories)}<Text style={[styles.kcalUnit, { color: t.secondary }]}> kcal</Text></Text>
        {goals?.calories != null && <View style={styles.goal}><CalorieGoal idPrefix="food" calories={total.calories} goal={goals.calories} /></View>}
        <View style={styles.macros}><MacroRow idPrefix="food-total-" total={total} goals={goals} /></View>
      </Card>
      {(entries.length > 0 || micros.length > 0) && <Micronutrients idPrefix="food-micros" totals={micros} entries={entries} goals={goals?.micros} />}
      <Card style={styles.regimen}><ListRow first testID="open-regimen" title="Medications and supplements" detail={taking.length ? taking.map(item => item.name).join(', ') : 'Add what you take. No daily logging.'} onPress={() => router.push('/regimen')} /></Card>
      <PrimaryButton testID="add-food" title="Add food" onPress={() => add(defaultMeal())} />
      {MEALS.map(meal => {
        const items = entries.filter(e => e.meal === meal); const sub = totalMacros(items);
        return <View key={meal} style={styles.meal}>
          <View style={styles.mealHeader}>
            <View style={{ flex: 1 }}><Text style={[styles.mealTitle, { color: t.text }]}>{MEAL_LABELS[meal]}</Text><Text style={[styles.mealSub, { color: t.secondary }]}>{items.length ? `${formatKcal(sub.calories)} kcal` : 'Nothing logged'}</Text></View>
            <Pressable testID={`add-food-${meal}`} accessibilityRole="button" accessibilityLabel={`Add food to ${MEAL_LABELS[meal]}`} onPress={() => add(meal)} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="add" size={26} color={t.text} /></Pressable>
          </View>
          {items.map(entry => <Card key={entry.id} style={styles.entry}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.entryName, { color: t.text }]} numberOfLines={2}>{entry.foodName}</Text>
              <Text style={[styles.entrySub, { color: t.secondary }]} numberOfLines={2}>{formatQuantity(entry.quantity)} × {entry.servingLabel}</Text>
              <Text style={[styles.entrySub, { color: t.secondary }]}>P {formatMacro(entry.proteinG)} · C {formatMacro(entry.carbsG)} · F {formatMacro(entry.fatG)}</Text>
              <Pressable testID={`entry-confidence-${entry.confidence ?? 'unrated'}`} accessibilityRole="button" accessibilityLabel={entry.confidence ? `${CONFIDENCE_LABELS[entry.confidence]} confidence in ${entry.foodName}` : `Rate confidence in ${entry.foodName}`} accessibilityHint="Changes the confidence level" onPress={() => chooseConfidence(entry)} hitSlop={{ top: 6, bottom: 12, left: 12, right: 12 }} style={styles.confidence}>
                <ConfidenceIcon level={entry.confidence} color={t.text} /><Text style={[styles.confidenceText, { color: entry.confidence ? t.text : t.secondary }]}>{entry.confidence ? `${CONFIDENCE_LABELS[entry.confidence]} confidence` : 'Rate confidence'}</Text>
              </Pressable>
            </View>
            <Text style={[styles.entryKcal, { color: t.text }]}>{formatKcal(entry.calories)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${entry.foodName}`} onPress={() => remove(entry)} hitSlop={6} style={styles.trash}><Ionicons name="trash-outline" size={22} color={t.danger} /></Pressable>
          </Card>)}
        </View>;
      })}
    </ScrollView>
    {undo && <View style={[styles.toast, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>Removed {undo.foodName}</Text>
      <Pressable testID="undo-delete-food" accessibilityRole="button" accessibilityLabel="Undo remove" onPress={restore} style={styles.undo}><Text style={{ color: t.text, fontWeight: '800' }}>Undo</Text></Pressable>
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 140, gap: 14 },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayButton: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dayLabelButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { fontSize: 19, fontWeight: '800' },
  kcal: { ...display(44), marginTop: 4 },
  kcalUnit: { fontSize: 18, fontWeight: '700' },
  goal: { marginTop: 10 },
  macros: { marginTop: 14 },
  regimen: { paddingVertical: 0 },
  meal: { gap: 8, marginTop: 6 },
  mealHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mealTitle: { fontSize: 20, fontWeight: '800' },
  mealSub: { fontSize: 13, marginTop: 2 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  entryName: { fontSize: 16, fontWeight: '700' },
  entrySub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  confidence: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 26, marginTop: 4 },
  confidenceText: { fontSize: 13, fontWeight: '700' },
  entryKcal: { fontSize: 18, fontWeight: '800' },
  trash: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 16, borderWidth: 1, borderRadius: 14, paddingLeft: 16, flexDirection: 'row', alignItems: 'center' },
  undo: { minWidth: 72, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
