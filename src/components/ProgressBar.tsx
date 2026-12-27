import React from 'react';
import { StyleSheet, View } from 'react-native';
import { goalProgress } from '../nutrition/goals';
import { useTheme } from '../theme';

/** How much of a daily goal is used. The bar stops at the goal; `limit` turns it red once the goal is passed. */
export function ProgressBar({ amount, goal, color, label, height = 6, limit, testID }: { amount: number; goal: number; color: string; label: string; height?: number; limit?: boolean; testID?: string }) {
  const t = useTheme(); const { fill, percent, over } = goalProgress(amount, goal);
  return <View testID={testID} accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ text: `${percent} percent of goal` }} style={[styles.track, { height, borderRadius: height / 2, backgroundColor: t.idle }]}>
    <View style={{ width: `${fill * 100}%`, height, borderRadius: height / 2, backgroundColor: over && limit ? t.danger : color }} />
  </View>;
}

const styles = StyleSheet.create({ track: { alignSelf: 'stretch', overflow: 'hidden' } });
