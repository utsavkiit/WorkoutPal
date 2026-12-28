import React from 'react';
import { StyleSheet, View } from 'react-native';
import { estimatedMinutes } from '../mobility/run';
import { useMobility } from '../mobility/useMobility';
import { useStartMobility } from '../mobility/useStartMobility';
import { useTheme } from '../theme';
import { display } from '../typography';
import { MovePicture } from './MovePicture';
import { Text } from './Text';
import { Card, PrimaryButton } from './ui';

/** The next mobility session, below the next workout on Today. Nothing shows without a mobility plan or once the week is done. */
export function NextMobility() {
  const t = useTheme(); const state = useMobility(); const { start, busy } = useStartMobility();
  if (!state) return null;
  const { run, progress } = state;
  const next = progress?.plan.sessions.find((session) => session.id === progress.nextId);
  const shown = run ?? next;
  if (!shown) return null;
  const position = progress ? progress.plan.sessions.findIndex((session) => session.id === (run?.planSessionId ?? next?.id)) + 1 : 0;
  return <Card style={styles.card}>
    <View style={styles.row}><Text style={[styles.eyebrow, { color: t.secondary }]}>{run ? 'Mobility in progress' : 'Next mobility'}</Text><Text style={[styles.eyebrow, { color: t.secondary }]}>{estimatedMinutes(shown.moves)} min</Text></View>
    <Text testID="next-mobility-name" style={[styles.title, { color: t.text }]}>{shown.name}</Text>
    {position > 0 && <Text style={[styles.detail, { color: t.secondary }]}>Session {position} of {progress!.plan.sessions.length}</Text>}
    <View style={styles.pictures}>{shown.moves.slice(0, 3).map((move, index) => <View key={index} style={[styles.picture, { backgroundColor: t.background }]}><MovePicture moveId={move.moveId} size={72} /></View>)}</View>
    <PrimaryButton testID="start-next-mobility" title={run ? 'Resume mobility' : 'Start mobility'} disabled={busy} onPress={() => start(run ? run.planSessionId : next!.id)} />
  </Card>;
}
const styles = StyleSheet.create({
  card: { gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  eyebrow: { fontSize: 15, fontWeight: '600' },
  title: display(26),
  detail: { fontSize: 15 },
  pictures: { flexDirection: 'row', gap: 10, marginVertical: 4 },
  picture: { flex: 1, height: 84, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
