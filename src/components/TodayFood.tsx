import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { getNutritionGoals, listFoodLog, listRegimen } from '../data/database';
import { FoodLogEntry, MEAL_LABELS, ZERO_MACROS, defaultMeal, formatKcal, localDayKey, totalMacros } from '../nutrition/food';
import { NutritionGoals } from '../nutrition/goals';
import { supplementMacros } from '../regimen/regimen';
import { useTheme } from '../theme';
import { display } from '../typography';
import { CalorieGoal } from './CalorieGoal';
import { MacroRow } from './MacroRow';
import { Text } from './Text';
import { Card, PrimaryButton } from './ui';

/** Today's food at a glance, with one tap to add the meal that fits the time of day. */
export function TodayFood() {
  const t = useTheme(); const router = useRouter(); const { revision } = useApp();
  const [entries, setEntries] = useState<FoodLogEntry[]>([]);
  const [goals, setGoals] = useState<NutritionGoals | null>(null);
  const [supplements, setSupplements] = useState(ZERO_MACROS);
  useEffect(() => {
    let alive = true;
    Promise.all([listFoodLog(localDayKey()), getNutritionGoals(localDayKey()), listRegimen()]).then(([items, next, regimen]) => { if (alive) { setEntries(items); setGoals(next); setSupplements(supplementMacros(regimen, localDayKey())); } }).catch((error: unknown) => console.warn('[today] food failed:', error));
    return () => { alive = false; };
  }, [revision]);
  const total = totalMacros([...entries, supplements]); const meal = defaultMeal();
  return <Card style={styles.card}>
    <Pressable testID="today-food" accessibilityRole="button" accessibilityLabel={`Open food. ${formatKcal(total.calories)} calories today`} onPress={() => router.push('/food')} style={styles.head}>
      <Text testID="today-calories" style={[styles.kcal, { color: t.text }]}>{formatKcal(total.calories)}</Text>
      <Text style={[styles.unit, { color: t.secondary }]}>kcal today</Text>
      <Ionicons name="chevron-forward" size={20} color={t.secondary} />
    </Pressable>
    {goals?.calories != null && <CalorieGoal idPrefix="today" calories={total.calories} goal={goals.calories} />}
    {(entries.length > 0 || Object.values(supplements).some(amount => amount > 0)) && <MacroRow total={total} goals={goals} />}
    <PrimaryButton kind="secondary" testID="today-add-food" title={meal === 'snack' ? 'Add a snack' : `Add ${MEAL_LABELS[meal].toLowerCase()}`} onPress={() => router.push({ pathname: '/food/add', params: { day: localDayKey(), meal } })} />
  </Card>;
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  kcal: display(32),
  unit: { flex: 1, fontSize: 15 },
});
