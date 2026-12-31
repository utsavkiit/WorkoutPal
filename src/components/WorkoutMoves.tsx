import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { setWorkoutMove } from '../data/database';
import { findMove } from '../mobility/catalog';
import { doseLabel } from '../mobility/model';
import { useTheme } from '../theme';
import { MoveSection, TickedMove } from '../training/warmUp';
import { MovePicture } from './MovePicture';
import { Text } from './Text';
import { Card } from './ui';

const TITLES: Record<MoveSection, string> = { warmUp: 'Warm-up', coolDown: 'Cool-down' };

/** Warm-up or cool-down while logging. Tap a row to tick it, or its picture to see how to do it. Folds away once every move is ticked. */
export function WorkoutMovesCard({ sessionId, section, moves, planned }: { sessionId: string; section: MoveSection; moves: TickedMove[]; planned: boolean }) {
  const t = useTheme();
  const [shown, setShown] = useState(moves);
  const [open, setOpen] = useState<boolean | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  useEffect(() => setShown(moves), [moves]);
  if (!shown.length) return null;
  const done = shown.filter((move) => move.completedAt).length;
  const expanded = open ?? done < shown.length;
  const mark = (moveId: string, completedAt: string | null) => setShown((list) => list.map((move) => move.moveId === moveId ? { ...move, completedAt } : move));
  const toggle = async (move: TickedMove) => {
    const completedAt = move.completedAt ? null : new Date().toISOString();
    mark(move.moveId, completedAt);
    try { await setWorkoutMove(sessionId, section, move, !!completedAt); }
    catch (error) { mark(move.moveId, move.completedAt); Alert.alert('Not saved', (error as Error).message); }
  };
  return <Card style={styles.card}>
    <Pressable testID={`${section}-toggle`} accessibilityRole="button" accessibilityLabel={`${TITLES[section]}, ${done} of ${shown.length} done`} accessibilityState={{ expanded }} onPress={() => setOpen(!expanded)} style={styles.header}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: t.text }]}>{TITLES[section]}</Text>
        <Text style={{ color: t.secondary }}>{planned ? 'From your plan' : "Matched to today's exercises"}</Text>
      </View>
      <Text testID={`${section}-count`} style={[styles.count, { color: t.secondary }]}>{done} of {shown.length}</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={t.secondary} />
    </Pressable>
    {expanded && shown.map((move) => {
      const known = findMove(move.moveId); const name = known?.name ?? move.moveId; const explained = detail === move.moveId;
      return <View key={move.moveId}>
        <View style={styles.row}>
          <Pressable testID={`${section}-how-${move.moveId}`} accessibilityRole="button" accessibilityLabel={`How to do ${name}`} accessibilityState={{ expanded: explained }} onPress={() => setDetail(explained ? null : move.moveId)} style={[styles.picture, { backgroundColor: t.background }]}><MovePicture moveId={move.moveId} size={54} /></Pressable>
          <Pressable testID={`${section}-${move.moveId}`} accessibilityRole="checkbox" accessibilityLabel={`${name}, ${doseLabel(move)}`} accessibilityState={{ checked: !!move.completedAt }} onPress={() => toggle(move)} style={styles.tick}>
            <View style={{ flex: 1, opacity: move.completedAt ? 0.58 : 1 }}><Text style={[styles.name, { color: t.text }]}>{name}</Text><Text style={[styles.dose, { color: t.secondary }]}>{doseLabel(move)}</Text></View>
            <View style={[styles.check, { backgroundColor: move.completedAt ? t.train : t.elevated }]}><Ionicons name="checkmark" size={22} color={move.completedAt ? t.onTrain : t.secondary} /></View>
          </Pressable>
        </View>
        {explained && <View style={[styles.how, { backgroundColor: t.background }]}>
          <MovePicture moveId={move.moveId} size={190} />
          <Text style={[styles.cue, { color: t.text }]}>{known?.cue} Ease off if it hurts.</Text>
          <View style={styles.key}><View style={[styles.swatch, { backgroundColor: t.train }]} /><Text style={{ color: t.secondary }}>Where you should feel it</Text></View>
        </View>}
      </View>;
    })}
  </Card>;
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 3 },
  count: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  picture: { width: 62, height: 62, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  tick: { flex: 1, minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 16, fontWeight: '600' },
  dose: { fontSize: 15, marginTop: 2 },
  check: { width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  how: { alignItems: 'center', borderRadius: 14, padding: 14, marginTop: 8, gap: 8 },
  cue: { fontSize: 16, lineHeight: 23, textAlign: 'center' },
  key: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 22, height: 10, borderRadius: 5 },
});
