import React from 'react';
import { StyleSheet, View } from 'react-native';
import { formatKcal } from '../nutrition/food';
import { useTheme } from '../theme';
import { ProgressBar } from './ProgressBar';
import { Text } from './Text';

/** The day's calories against the goal, with what is left or how far over it is. */
export function CalorieGoal({ calories, goal, idPrefix }: { calories: number; goal: number; idPrefix: string }) {
  const t = useTheme(); const left = Math.round(goal) - Math.round(calories);
  return <View style={styles.wrap}>
    <ProgressBar testID={`${idPrefix}-calorie-bar`} label="Calories" amount={calories} goal={goal} color={t.text} height={10} limit />
    <View style={styles.row}>
      <Text testID={`${idPrefix}-calorie-goal`} style={[styles.text, { color: t.secondary }]}>Goal {formatKcal(goal)} kcal</Text>
      <Text testID={`${idPrefix}-calorie-left`} style={[styles.text, { color: left < 0 ? t.danger : t.text, fontWeight: '700' }]}>{left < 0 ? `${-left} over` : `${left} left`}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  text: { fontSize: 15, fontVariant: ['tabular-nums'] },
});
