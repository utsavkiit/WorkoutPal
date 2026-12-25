import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, PrimaryButton, Screen } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { deleteFoodEntry, listFoodLog, undoDeleteFoodEntry } from '../../src/data/database';
import { FoodLogEntry, MEALS, MEAL_LABELS, Meal, dayLabel, formatKcal, formatMacro, formatQuantity, localDayKey, shiftDay, totalMacros } from '../../src/nutrition/food';
import { useTheme } from '../../src/theme';

const defaultMeal = (hour = new Date().getHours()): Meal => (hour < 11 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 21 ? 'dinner' : 'snack');

export default function FoodScreen() {
  const t = useTheme(); const router = useRouter(); const { revision, refresh } = useApp();
  const [day, setDay] = useState(localDayKey());
  const [entries, setEntries] = useState<FoodLogEntry[]>([]);
  const [undo, setUndo] = useState<FoodLogEntry | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const today = localDayKey();

  useEffect(() => {
    let cancelled = false;
    listFoodLog(day).then(items => { if (!cancelled) setEntries(items); }).catch(console.warn);
    return () => { cancelled = true; };
  }, [day, revision]);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const remove = async (entry: FoodLogEntry) => {
    await deleteFoodEntry(entry.id); refresh(); setUndo(entry);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
  };
  const restore = async () => { if (!undo) return; const id = undo.id; setUndo(null); await undoDeleteFoodEntry(id); refresh(); };
  const add = (meal: Meal) => router.push({ pathname: '/food/add', params: { day, meal } });

  const total = totalMacros(entries);
  return <Screen>
    <ScrollView testID="food-scroll" contentContainerStyle={styles.content}>
      <Text testID="screen-food-title" style={[styles.title, { color: t.text }]}>Food</Text>
      <View style={styles.dayRow}>
        <Pressable testID="food-prev-day" accessibilityRole="button" accessibilityLabel="Previous day" onPress={() => setDay(shiftDay(day, -1))} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="chevron-back" size={24} color={t.text} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={day === today ? 'Today' : 'Jump to today'} onPress={() => setDay(today)} style={styles.dayLabelButton}><Text testID="food-day-label" style={[styles.dayLabel, { color: t.text }]}>{dayLabel(day, today)}</Text></Pressable>
        <Pressable testID="food-next-day" accessibilityRole="button" accessibilityLabel="Next day" onPress={() => setDay(shiftDay(day, 1))} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="chevron-forward" size={24} color={t.text} /></Pressable>
      </View>
      <Card>
        <Text style={[styles.eyebrow, { color: t.secondary }]}>CALORIES</Text>
        <Text testID="food-total-calories" style={[styles.kcal, { color: t.text }]}>{formatKcal(total.calories)}<Text style={[styles.kcalUnit, { color: t.secondary }]}> kcal</Text></Text>
        <View style={styles.macros}>
          {([['Protein', total.proteinG], ['Carbs', total.carbsG], ['Fat', total.fatG]] as const).map(([label, value]) => <View key={label} style={[styles.macro, { backgroundColor: t.elevated }]}><Text style={[styles.macroValue, { color: t.text }]} testID={`food-total-${label.toLowerCase()}`}>{formatMacro(value)} g</Text><Text style={[styles.macroLabel, { color: t.secondary }]}>{label}</Text></View>)}
        </View>
      </Card>
      <PrimaryButton testID="add-food" title="Add food" onPress={() => add(defaultMeal())} />
      {MEALS.map(meal => {
        const items = entries.filter(e => e.meal === meal); const sub = totalMacros(items);
        return <View key={meal} style={styles.meal}>
          <View style={styles.mealHeader}>
            <View style={{ flex: 1 }}><Text style={[styles.mealTitle, { color: t.text }]}>{MEAL_LABELS[meal]}</Text><Text style={[styles.mealSub, { color: t.secondary }]}>{items.length ? `${formatKcal(sub.calories)} kcal` : 'Nothing logged'}</Text></View>
            <Pressable testID={`add-food-${meal}`} accessibilityRole="button" accessibilityLabel={`Add food to ${MEAL_LABELS[meal]}`} onPress={() => add(meal)} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="add" size={26} color={t.accentDark} /></Pressable>
          </View>
          {items.map(entry => <Card key={entry.id} style={styles.entry}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.entryName, { color: t.text }]} numberOfLines={2}>{entry.foodName}</Text>
              <Text style={[styles.entrySub, { color: t.secondary }]} numberOfLines={2}>{formatQuantity(entry.quantity)} × {entry.servingLabel}</Text>
              <Text style={[styles.entrySub, { color: t.secondary }]}>P {formatMacro(entry.proteinG)} · C {formatMacro(entry.carbsG)} · F {formatMacro(entry.fatG)}</Text>
            </View>
            <Text style={[styles.entryKcal, { color: t.text }]}>{formatKcal(entry.calories)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${entry.foodName}`} onPress={() => remove(entry)} hitSlop={6} style={styles.trash}><Ionicons name="trash-outline" size={22} color={t.danger} /></Pressable>
          </Card>)}
        </View>;
      })}
    </ScrollView>
    {undo && <View style={[styles.toast, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>Removed {undo.foodName}</Text>
      <Pressable testID="undo-delete-food" accessibilityRole="button" accessibilityLabel="Undo remove" onPress={restore} style={styles.undo}><Text style={{ color: t.accentDark, fontWeight: '800' }}>Undo</Text></Pressable>
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 140, gap: 14 },
  title: { fontSize: 32, fontWeight: '900' },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayButton: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dayLabelButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { fontSize: 19, fontWeight: '800' },
  eyebrow: { fontSize: 12, fontWeight: '900', letterSpacing: 1.4 },
  kcal: { fontSize: 44, fontWeight: '900', marginTop: 4 },
  kcalUnit: { fontSize: 18, fontWeight: '700' },
  macros: { flexDirection: 'row', gap: 10, marginTop: 14 },
  macro: { flex: 1, borderRadius: 12, padding: 12 },
  macroValue: { fontSize: 18, fontWeight: '800' },
  macroLabel: { fontSize: 12, marginTop: 2 },
  meal: { gap: 8, marginTop: 6 },
  mealHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mealTitle: { fontSize: 20, fontWeight: '800' },
  mealSub: { fontSize: 13, marginTop: 2 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  entryName: { fontSize: 16, fontWeight: '700' },
  entrySub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  entryKcal: { fontSize: 18, fontWeight: '800' },
  trash: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 16, borderWidth: 1, borderRadius: 14, paddingLeft: 16, flexDirection: 'row', alignItems: 'center' },
  undo: { minWidth: 72, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
