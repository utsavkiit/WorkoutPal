import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MobilityMoveRecord, isCompletedMove } from '../mobility/model';
import { useTheme } from '../theme';
import { MoveRow } from './MoveRow';
import { Text } from './Text';
import { Card } from './ui';

/** What was done in a session, move by move. */
export function MoveResults({ moves }: { moves: MobilityMoveRecord[] }) {
  const t = useTheme();
  return <Card style={styles.card}>{moves.map((move, index) => <MoveRow key={index} move={move} right={isCompletedMove(move)
    ? <Ionicons name="checkmark-circle" size={30} color={t.train} accessibilityLabel={`${move.name} completed`} />
    : <Text style={[styles.partial, { color: t.secondary }]}>{move.completed.length ? `${move.completedSets} of ${move.sets} sets` : 'Skipped'}</Text>} />)}</Card>;
}
const styles = StyleSheet.create({ card: { gap: 14 }, partial: { fontSize: 15, fontWeight: '600' } });
