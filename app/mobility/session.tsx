import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { MovePicture } from '../../src/components/MovePicture';
import { MoveResults } from '../../src/components/MoveResults';
import { Text, TextInput } from '../../src/components/Text';
import { Card, FullScreen, Loading, PrimaryButton } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { discardMobilityRun, finishMobilityRun, getMobilityRun, saveMobilityRun } from '../../src/data/database';
import { findMove } from '../../src/mobility/catalog';
import { minutesLabel } from '../../src/mobility/model';
import { MobilityRun, PREPARE_SECONDS, advance, finishEarly, isFinished, moveRecords, stepsOf } from '../../src/mobility/run';
import { useTheme } from '../../src/theme';
import { display } from '../../src/typography';
import { secondsToClock } from '../../src/utils';

export default function MobilitySessionScreen() {
  const router = useRouter(); const { refresh, syncNow } = useApp();
  const [run, setRun] = useState<MobilityRun | null>(null);
  const leave = useCallback(() => { refresh(); router.back(); }, [refresh, router]);
  useEffect(() => {
    getMobilityRun().then((saved) => saved ? setRun(saved) : router.back()).catch((error: Error) => { Alert.alert('Mobility unavailable', error.message); router.back(); });
  }, [router]);
  const update = (next: MobilityRun) => {
    setRun(next);
    saveMobilityRun(next).catch((error: unknown) => console.warn('[mobility] progress not saved:', error));
  };
  const discard = async () => {
    try { await discardMobilityRun(); leave(); } catch (error) { Alert.alert('Not discarded', (error as Error).message); }
  };
  const save = async (note: string) => {
    try { await finishMobilityRun(run!, note); } catch (error) { Alert.alert('Session not saved', (error as Error).message); return; }
    leave();
    syncNow().catch((error: unknown) => console.warn('[mobility] sync failed:', error));
  };
  if (!run) return <Loading />;
  return isFinished(run) ? <Summary run={run} onSave={save} onDiscard={discard} /> : <Player run={run} onChange={update} onLeave={leave} onDiscard={discard} />;
}

const confirmDiscard = (onDiscard: () => void) => Alert.alert('Discard this session?', 'Nothing from it will be saved.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: onDiscard }]);

function Player({ run, onChange, onLeave, onDiscard }: { run: MobilityRun; onChange: (run: MobilityRun) => void; onLeave: () => void; onDiscard: () => void }) {
  useKeepAwake();
  const t = useTheme();
  const steps = stepsOf(run.moves); const step = steps[run.index]; const next = steps[run.index + 1];
  const planned = run.moves[step.move]; const move = findMove(planned.moveId); const hold = planned.seconds;
  const [phase, setPhase] = useState<'prepare' | 'hold'>('prepare');
  const [remaining, setRemaining] = useState(PREPARE_SECONDS * 1000);
  const [paused, setPaused] = useState(false);
  const active = useRef(run.activeSeconds); const last = useRef(Date.now());
  // Counts real time, capped so a session left open in the background does not grow by hours.
  const spent = useCallback(() => {
    const at = Date.now(); const elapsed = at - last.current;
    last.current = at; active.current += Math.min(elapsed, 60_000) / 1000;
    return elapsed;
  }, []);
  const moveOn = (outcome: 'completed' | 'skipped') => {
    spent();
    if (outcome === 'completed') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setPhase('prepare'); setRemaining(PREPARE_SECONDS * 1000); setPaused(false);
    onChange(advance(run, outcome, active.current, new Date().toISOString()));
  };
  const tick = useRef(() => {});
  tick.current = () => {
    const elapsed = spent();
    if (hold == null || paused) return;
    if (remaining > elapsed) { setRemaining(remaining - elapsed); return; }
    if (phase === 'hold') { moveOn('completed'); return; }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    setPhase('hold'); setRemaining(hold * 1000);
  };
  useEffect(() => { const timer = setInterval(() => tick.current(), 200); return () => clearInterval(timer); }, []);
  const close = () => {
    setPaused(true);
    Alert.alert('Leave this session?', undefined, [
      { text: 'Continue later', onPress: onLeave },
      ...(run.completed.length ? [{ text: 'Finish now', onPress: () => { spent(); onChange(finishEarly(run, active.current, new Date().toISOString())); } }] : []),
      { text: 'Discard', style: 'destructive' as const, onPress: onDiscard },
      { text: 'Cancel', style: 'cancel' as const, onPress: () => setPaused(false) },
    ]);
  };
  const side = step.side ? `${step.side === 'left' ? 'Left' : 'Right'} side · ` : '';
  const upcoming = !next ? 'Last one' : next.move !== step.move ? `Next: ${findMove(run.moves[next.move].moveId)?.name}` : next.side && next.side !== step.side ? `Next: ${next.side} side` : `Next: set ${next.set}`;
  const total = phase === 'hold' ? (hold ?? 0) * 1000 : PREPARE_SECONDS * 1000;
  return <FullScreen>
    <View style={styles.top}>
      <Pressable testID="close-mobility" accessibilityRole="button" accessibilityLabel="Leave session" hitSlop={8} onPress={close} style={styles.close}><Ionicons name="close" size={30} color={t.text} /></Pressable>
      <Text style={[styles.count, { color: t.text }]}>{step.move + 1} of {run.moves.length}</Text><View style={styles.close} />
    </View>
    <ScrollView contentContainerStyle={styles.player}>
      <Text testID="mobility-move" accessibilityRole="header" style={[styles.title, { color: t.text }]}>{move?.name}</Text>
      <Text testID="mobility-step" style={[styles.detail, { color: t.secondary }]}>{side}Set {step.set} of {planned.sets}</Text>
      <Card style={styles.hero}><MovePicture moveId={planned.moveId} size={230} /></Card>
      <View style={styles.key}><View style={[styles.swatch, { backgroundColor: t.train }]} /><Text style={[styles.detail, { color: t.secondary }]}>Where you should feel it</Text></View>
      {hold == null
        ? <Text testID="mobility-reps" style={[styles.clock, { color: t.text }]}>{planned.reps} reps</Text>
        : <>
          <Text testID="mobility-clock" style={[styles.clock, { color: phase === 'hold' ? t.text : t.secondary }]}>{secondsToClock(Math.ceil(remaining / 1000))}</Text>
          <View style={[styles.track, { backgroundColor: t.idle }]}><View style={[styles.fill, { backgroundColor: t.train, width: phase === 'hold' ? `${Math.min(100, (1 - remaining / total) * 100)}%` : 0 }]} /></View>
        </>}
      <Text style={[styles.cue, { color: t.text }]}>{move?.cue} Ease off if it hurts.</Text>
      <Text style={[styles.detail, { color: t.secondary }]}>{hold != null && phase === 'prepare' ? `Get ready to hold for ${hold} seconds` : upcoming}</Text>
    </ScrollView>
    <View style={styles.actions}>
      <View style={styles.action}>{hold == null
        ? <PrimaryButton testID="mobility-done" title="Done" onPress={() => moveOn('completed')} />
        : <PrimaryButton testID="mobility-pause" title={paused ? 'Continue' : 'Pause'} onPress={() => setPaused(!paused)} />}</View>
      <View style={styles.action}><PrimaryButton testID="mobility-skip" kind="secondary" title="Skip" onPress={() => moveOn('skipped')} /></View>
    </View>
  </FullScreen>;
}

function Summary({ run, onSave, onDiscard }: { run: MobilityRun; onSave: (note: string) => Promise<void>; onDiscard: () => void }) {
  const t = useTheme(); const [note, setNote] = useState(''); const [saving, setSaving] = useState(false);
  const save = async () => { setSaving(true); await onSave(note); setSaving(false); };
  return <FullScreen><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView testID="mobility-summary" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.summary}>
      <View style={styles.center}>
        <Text accessibilityRole="header" style={[styles.title, { color: t.text }]}>{run.name}</Text>
        <Text style={[styles.detail, { color: t.secondary }]}>{new Date(run.startedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} · {minutesLabel(run.activeSeconds)}</Text>
      </View>
      <MoveResults moves={moveRecords(run)} />
      <Card style={{ gap: 10 }}>
        <Text style={[styles.noteTitle, { color: t.text }]}>Anything to note?</Text>
        <TextInput testID="mobility-note" accessibilityLabel="Session note" value={note} onChangeText={setNote} maxLength={500} multiline placeholder="Optional, e.g. left ankle felt tight" placeholderTextColor={t.secondary} style={[styles.note, { color: t.text, backgroundColor: t.input }]} />
      </Card>
      {!run.completed.length && <Text style={[styles.detail, styles.centerText, { color: t.secondary }]}>Nothing was finished, so there is nothing to save.</Text>}
      <PrimaryButton testID="save-mobility" title={saving ? 'Saving…' : 'Save session'} disabled={saving || !run.completed.length} onPress={save} />
      <PrimaryButton testID="discard-mobility" kind="secondary" title="Discard" disabled={saving} onPress={() => run.completed.length ? confirmDiscard(onDiscard) : onDiscard()} />
    </ScrollView>
  </KeyboardAvoidingView></FullScreen>;
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 17, fontWeight: '700' },
  player: { paddingHorizontal: 16, paddingBottom: 16, alignItems: 'center', gap: 4 },
  title: { ...display(26), textAlign: 'center' },
  detail: { fontSize: 15, lineHeight: 21 },
  centerText: { textAlign: 'center' },
  hero: { alignSelf: 'stretch', alignItems: 'center', marginTop: 12, marginBottom: 6 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 22, height: 10, borderRadius: 5 },
  clock: { ...display(56), marginTop: 10 },
  track: { alignSelf: 'stretch', height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 6 },
  fill: { height: 8, borderRadius: 4 },
  cue: { fontSize: 17, lineHeight: 25, textAlign: 'center', marginVertical: 6 },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 34 },
  action: { flex: 1 },
  summary: { padding: 16, paddingTop: 28, paddingBottom: 48, gap: 14 },
  center: { alignItems: 'center', gap: 4 },
  noteTitle: { fontSize: 19, fontWeight: '700' },
  note: { minHeight: 84, borderRadius: 12, padding: 14, fontSize: 16, textAlignVertical: 'top' },
});
