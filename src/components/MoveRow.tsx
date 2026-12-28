import React, { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { findMove } from '../mobility/catalog';
import { PlannedMove, doseLabel } from '../mobility/model';
import { useTheme } from '../theme';
import { MovePicture } from './MovePicture';
import { Text } from './Text';

/** A move with its picture and dose, and room for a result on the right. */
export function MoveRow({ move, right }: { move: PlannedMove; right?: ReactNode }) {
  const t = useTheme();
  return <View style={styles.row}>
    <View style={[styles.picture, { backgroundColor: t.background }]}><MovePicture moveId={move.moveId} size={54} /></View>
    <View style={{ flex: 1 }}><Text style={[styles.name, { color: t.text }]}>{findMove(move.moveId)?.name ?? move.moveId}</Text><Text style={[styles.dose, { color: t.secondary }]}>{doseLabel(move)}</Text></View>
    {right}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  picture: { width: 62, height: 62, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '600' },
  dose: { fontSize: 15, marginTop: 2 },
});
