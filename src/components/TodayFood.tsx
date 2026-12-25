import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { listFoodLog } from '../data/database';
import { FoodLogEntry, MEAL_LABELS, defaultMeal, formatKcal, formatMacro, localDayKey, totalMacros } from '../nutrition/food';
import { useTheme } from '../theme';
import { display } from '../typography';
import { MacroRow } from './MacroRow';
import { Text } from './Text';
import { Card, PrimaryButton } from './ui';

/** Today's food at a glance, with one tap to add the meal that fits the time of day. */
export function TodayFood() {
  const t = useTheme(); const router = useRouter(); const { revision } = useApp();
  const [entries, setEntries] = useState<FoodLogEntry[]>([]);
  useEffect(() => {
    let alive = true;
    listFoodLog(localDayKey()).then((items) => { if (alive) setEntries(items); }).catch((error: unknown) => console.warn('[today] food failed:', error));
    return () => { alive = false; };
  }, [revision]);
  const total = totalMacros(entries); const meal = defaultMeal();
  return <Card style={styles.card}>
    <Pressable testID="today-food" accessibilityRole="button" accessibilityLabel={`Open food. ${formatKcal(total.calories)} calories today`} onPress={() => router.push('/food')} style={styles.head}>
      <Text testID="today-calories" style={[styles.kcal, { color: t.text }]}>{formatKcal(total.calories)}</Text>
      <Text style={[styles.unit, { color: t.secondary }]}>kcal today</Text>
      <Ionicons name="chevron-forward" size={20} color={t.secondary} />
    </Pressable>
    {entries.length > 0 && <MacroRow protein={`${formatMacro(total.proteinG)} g`} carbs={`${formatMacro(total.carbsG)} g`} fat={`${formatMacro(total.fatG)} g`} />}
    <PrimaryButton kind="secondary" testID="today-add-food" title={meal === 'snack' ? 'Add a snack' : `Add ${MEAL_LABELS[meal].toLowerCase()}`} onPress={() => router.push({ pathname: '/food/add', params: { day: localDayKey(), meal } })} />
  </Card>;
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  kcal: display(32),
  unit: { flex: 1, fontSize: 15 },
});
