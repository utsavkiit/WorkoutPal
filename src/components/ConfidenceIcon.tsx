import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Confidence } from '../nutrition/food';

const FILLED: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

/** Signal bars: three filled is high, one is low, none is not rated. Shape carries the meaning, so it needs no colour. */
export function ConfidenceIcon({ level, color }: { level: Confidence | null; color: string }) {
  const filled = level ? FILLED[level] : 0;
  return <View style={styles.bars} accessible={false}>
    {[6, 10, 14].map((height, index) => <View key={height} style={[styles.bar, { height, backgroundColor: color, opacity: index < filled ? 1 : 0.25 }]} />)}
  </View>;
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 14 },
  bar: { width: 4, borderRadius: 1 },
});
