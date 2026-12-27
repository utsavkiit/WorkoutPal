import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../context/AppContext';
import { getNutritionGoals } from '../data/database';
import { formatKcal, formatMacro, localDayKey } from '../nutrition/food';
import { NutritionGoals, hasGoals } from '../nutrition/goals';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Card, PrimaryButton } from './ui';

/** The weekly review's entry point to the daily nutrition goals. */
export function NutritionGoalsCard() {
  const t = useTheme(); const router = useRouter(); const { revision } = useApp();
  const [goals, setGoals] = useState<NutritionGoals | null>(null);
  useEffect(() => {
    let alive = true;
    getNutritionGoals(localDayKey()).then(next => { if (alive) setGoals(next); }).catch((error: unknown) => console.warn('[goals] load failed:', error));
    return () => { alive = false; };
  }, [revision]);
  const set = hasGoals(goals); const micros = Object.keys(goals?.micros ?? {}).length;
  const macros = goals ? ([['Protein', goals.proteinG], ['Carbs', goals.carbsG], ['Fat', goals.fatG]] as const).flatMap(([label, value]) => (value === null ? [] : [`${label} ${formatMacro(value)} g`])) : [];
  return <Card>
    <Text style={[styles.title, { color: t.text }]}>Daily nutrition goals</Text>
    {set && goals.calories !== null && <Text testID="goals-card-calories" style={[styles.calories, { color: t.text }]}>{formatKcal(goals.calories)} kcal a day</Text>}
    <Text testID="goals-card-detail" style={[styles.body, { color: t.secondary }]}>{!set ? 'Set the calories, macros, vitamins and minerals to aim for each day. The Food tab tracks against them.'
      : [...macros, ...(micros ? [`${micros} ${micros === 1 ? 'vitamin or mineral' : 'vitamins and minerals'}`] : [])].join(' · ') || 'No macro goals yet.'}</Text>
    <View style={styles.button}><PrimaryButton testID="open-nutrition-goals" kind="secondary" title={set ? 'Change daily goals' : 'Set daily goals'} onPress={() => router.push('/coach/nutrition')} /></View>
  </Card>;
}

const styles = StyleSheet.create({
  title: { fontSize: 19, fontWeight: '800', marginBottom: 6 },
  calories: { fontSize: 17, fontWeight: '700', marginBottom: 2 },
  body: { fontSize: 14, lineHeight: 21 },
  button: { marginTop: 16 },
});
