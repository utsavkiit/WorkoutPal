import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Plate, weekBarSummary } from '../plans/weekBar';
import { useTheme } from '../theme';
import { Text } from './Text';

/** The training week as a barbell: each finished plan day loads a plate. */
export function WeekBar({ plates }: { plates: Plate[] }) {
  const t = useTheme();
  return <View testID="week-bar" accessible accessibilityRole="image" accessibilityLabel={weekBarSummary(plates)}>
    <View style={styles.bar}>
      <View style={[styles.shaft, { backgroundColor: t.shaft }]} />
      <View style={[styles.collar, { backgroundColor: t.shaft }]} />
      {plates.map(({ id, state }) => <View key={id} style={styles.slot}><View style={[styles.plate, state === 'done' ? { backgroundColor: t.train } : state === 'next' ? { backgroundColor: t.surface, borderWidth: 3, borderColor: t.text } : [styles.todo, { backgroundColor: t.idle }]]} /></View>)}
    </View>
    <View style={styles.labels}>{plates.map(({ id, label, state }) => <Text key={id} numberOfLines={1} style={[styles.label, { color: state === 'todo' ? t.secondary : t.text, fontWeight: state === 'next' ? '700' : '500' }]}>{label}</Text>)}</View>
  </View>;
}

const styles = StyleSheet.create({
  bar: { height: 68, flexDirection: 'row', paddingLeft: 14 },
  shaft: { position: 'absolute', left: 0, right: 0, top: 30, height: 8, borderRadius: 4 },
  collar: { position: 'absolute', left: 0, top: 17, width: 12, height: 34, borderRadius: 4 },
  slot: { flex: 1, justifyContent: 'center', paddingLeft: 12 },
  plate: { width: 30, height: 68, borderRadius: 8 },
  todo: { height: 42 },
  labels: { flexDirection: 'row', paddingLeft: 14, marginTop: 8 },
  label: { flex: 1, paddingLeft: 12, paddingRight: 4, fontSize: 14 },
});
