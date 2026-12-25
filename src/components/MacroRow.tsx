import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme';
import { Text } from './Text';

/** Protein, carbs and fat, each with its own plate colour and always labelled. */
export function MacroRow({ protein, carbs, fat, idPrefix }: { protein: string; carbs: string; fat: string; idPrefix?: string }) {
  const t = useTheme();
  return <View style={styles.row}>{([['Protein', protein, t.protein], ['Carbs', carbs, t.carbs], ['Fat', fat, t.fat]] as const).map(([label, value, color]) => <View key={label} style={styles.item}>
    <View style={[styles.mark, { backgroundColor: color }]} />
    <View style={{ flexShrink: 1 }}><Text testID={idPrefix && `${idPrefix}${label.toLowerCase()}`} style={[styles.value, { color: t.text }]}>{value}</Text><Text style={[styles.label, { color: t.secondary }]}>{label}</Text></View>
  </View>)}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  item: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  mark: { width: 8, height: 34, borderRadius: 3 },
  value: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  label: { fontSize: 14 },
});
