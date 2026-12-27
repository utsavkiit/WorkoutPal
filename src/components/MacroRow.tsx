import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Macros, formatMacro } from '../nutrition/food';
import { NutritionGoals } from '../nutrition/goals';
import { useTheme } from '../theme';
import { ProgressBar } from './ProgressBar';
import { Text } from './Text';

/** Protein, carbs and fat, each with its own plate colour and always labelled. A macro with a daily goal also gets a bar. */
export function MacroRow({ total, goals, idPrefix }: { total: Macros; goals?: NutritionGoals | null; idPrefix?: string }) {
  const t = useTheme();
  return <View style={styles.row}>{([['Protein', total.proteinG, goals?.proteinG, t.protein], ['Carbs', total.carbsG, goals?.carbsG, t.carbs], ['Fat', total.fatG, goals?.fatG, t.fat]] as const).map(([label, amount, goal, color]) => <View key={label} style={styles.item}>
    <View style={styles.head}>
      <View style={[styles.mark, { backgroundColor: color }]} />
      <View style={{ flexShrink: 1 }}><Text testID={idPrefix && `${idPrefix}${label.toLowerCase()}`} style={[styles.value, { color: t.text }]}>{formatMacro(amount)} g</Text><Text style={[styles.label, { color: t.secondary }]}>{label}</Text></View>
    </View>
    {goal != null && <>
      <ProgressBar testID={idPrefix && `${idPrefix}${label.toLowerCase()}-bar`} label={label} amount={amount} goal={goal} color={color} />
      <Text testID={idPrefix && `${idPrefix}${label.toLowerCase()}-goal`} style={[styles.goal, { color: t.secondary }]}>of {formatMacro(goal)} g</Text>
    </>}
  </View>)}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  item: { flex: 1, gap: 7 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  mark: { width: 8, height: 34, borderRadius: 3 },
  value: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  label: { fontSize: 14 },
  goal: { fontSize: 14, fontVariant: ['tabular-nums'] },
});
