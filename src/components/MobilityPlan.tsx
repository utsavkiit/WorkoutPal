import React from 'react';
import { StyleSheet, View } from 'react-native';
import { estimatedMinutes } from '../mobility/run';
import { useMobility } from '../mobility/useMobility';
import { useStartMobility } from '../mobility/useStartMobility';
import { useTheme } from '../theme';
import { MovePicture } from './MovePicture';
import { MoveRow } from './MoveRow';
import { Text } from './Text';
import { Card, PrimaryButton } from './ui';

/** The week's mobility sessions in order, beside the strength plan on Train. */
export function MobilityPlan() {
  const t = useTheme(); const state = useMobility(); const { start, busy } = useStartMobility();
  if (!state) return null;
  const { progress, run } = state;
  return <View style={styles.list}>
    {run && !progress?.plan.sessions.some((session) => session.id === run.planSessionId) && <PrimaryButton title="Resume mobility" disabled={busy} onPress={() => start(run.planSessionId)} />}
    {!progress ? <Card style={styles.card}>
      <Text testID="mobility-empty" style={[styles.title, { color: t.text }]}>No mobility plan yet</Text>
      <Text style={[styles.detail, { color: t.secondary }]}>Your weekly mobility plan shows here once it is saved to your account and this phone has synced.</Text>
    </Card> : <>
      <View>
        <Text style={[styles.plan, { color: t.text }]}>{progress.plan.name}</Text>
        <Text testID="mobility-progress" style={[styles.detail, { color: t.secondary }]}>{progress.completedIds.length} of {progress.plan.sessions.length} sessions completed this week</Text>
      </View>
      {!!progress.plan.rationale.trim() && <Text style={[styles.detail, { color: t.secondary }]}>{progress.plan.rationale}</Text>}
      {progress.plan.sessions.map((session, index) => {
        const active = run?.planSessionId === session.id; const done = progress.completedIds.includes(session.id); const next = session.id === progress.nextId;
        return <Card key={session.id} style={styles.card}>
          <View style={styles.heading}><Text testID={`mobility-session-${index + 1}`} style={[styles.title, { color: t.text }]}>{index + 1}: {session.name}</Text><Text style={[styles.minutes, { color: t.secondary }]}>{estimatedMinutes(session.moves)} min</Text></View>
          <Text style={[styles.detail, { color: next || active ? t.text : t.secondary }]}>{active ? 'In progress' : done ? 'Completed' : next ? 'Up next' : 'Not started'}</Text>
          {done && !active
            ? <View style={styles.strip}>{session.moves.map((move, position) => <View key={position} style={[styles.picture, { backgroundColor: t.background }]}><MovePicture moveId={move.moveId} size={54} /></View>)}</View>
            : session.moves.map((move, position) => <MoveRow key={position} move={move} />)}
          {(!run || active) && <PrimaryButton testID={`start-mobility-${index + 1}`} kind={active || next ? 'primary' : 'secondary'} disabled={busy} title={active ? 'Resume mobility' : done ? 'Repeat session' : `Start session ${index + 1}`} onPress={() => start(session.id)} />}
        </Card>;
      })}
    </>}
  </View>;
}
const styles = StyleSheet.create({
  list: { gap: 12 }, card: { gap: 10 },
  plan: { fontSize: 22, fontWeight: '800' },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  title: { fontSize: 19, fontWeight: '700', flexShrink: 1 },
  minutes: { fontSize: 15, fontWeight: '600' },
  detail: { fontSize: 15, lineHeight: 21 },
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  picture: { width: 62, height: 62, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
