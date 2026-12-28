import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MoveResults } from '../../src/components/MoveResults';
import { Text } from '../../src/components/Text';
import { Card, IconButton, Loading, PrimaryButton, Screen, ScreenTitle } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { deleteMobilitySession, listMobilitySessions } from '../../src/data/database';
import { MobilitySession, minutesLabel } from '../../src/mobility/model';
import { useTheme } from '../../src/theme';

/** One saved mobility session. */
export default function MobilityRecordScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(); const router = useRouter(); const t = useTheme(); const { refresh, syncNow } = useApp();
  const [session, setSession] = useState<MobilitySession | null>(null);
  useEffect(() => {
    listMobilitySessions().then((all) => { const found = all.find((item) => item.id === id); if (found) setSession(found); else router.back(); })
      .catch((error: Error) => { Alert.alert('Session unavailable', error.message); router.back(); });
  }, [id, router]);
  if (!session) return <Loading />;
  const remove = async () => {
    try { await deleteMobilitySession(session.id); } catch (error) { Alert.alert('Not deleted', (error as Error).message); return; }
    refresh(); router.back();
    syncNow().catch((error: unknown) => console.warn('[mobility] sync failed:', error));
  };
  return <Screen><ScrollView contentContainerStyle={styles.content}>
    <IconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
    <ScreenTitle title={session.name} />
    <Text style={[styles.detail, { color: t.secondary }]}>{new Date(session.endedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · {minutesLabel(session.activeSeconds)}</Text>
    <MoveResults moves={session.moves} />
    {session.note && <Card style={{ gap: 6 }}><Text style={[styles.heading, { color: t.text }]}>Note</Text><Text style={[styles.detail, { color: t.text }]}>{session.note}</Text></Card>}
    <PrimaryButton testID="delete-mobility" kind="danger" title="Delete session" onPress={() => Alert.alert('Delete this session?', 'It will no longer count toward your week.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: remove }])} />
  </ScrollView></Screen>;
}
const styles = StyleSheet.create({ content: { padding: 16, paddingBottom: 48, gap: 12 }, detail: { fontSize: 15, lineHeight: 21 }, heading: { fontSize: 19, fontWeight: '700' } });
