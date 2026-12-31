import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Text } from '../../src/components/Text';
import { Card, IconButton, ListRow, Loading, PrimaryButton, Screen, ScreenTitle } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { listRegimen } from '../../src/data/database';
import { localDayKey } from '../../src/nutrition/food';
import { REGIMEN_KINDS, RegimenVersion, formatRegimen, regimenHistory, regimenOn } from '../../src/regimen/regimen';
import { useTheme } from '../../src/theme';

const SECTIONS = { supplement: 'Supplements', medication: 'Medications' } as const;

/** What the user takes now. Tap an item to change or stop it; nothing is ticked off per day. */
export default function RegimenScreen() {
  const t = useTheme(); const router = useRouter(); const { revision } = useApp();
  const [versions, setVersions] = useState<RegimenVersion[] | null>(null); const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    listRegimen().then(next => { if (alive) { setVersions(next); setError(null); } }).catch((e: unknown) => { if (alive) { setVersions([]); setError(e instanceof Error ? e.message : String(e)); } });
    return () => { alive = false; };
  }, [revision]);
  if (!versions) return <Loading />;
  const items = regimenOn(versions, localDayKey()); const current = items.filter(item => item.active);
  // An item removed on the day it was added was a mistake, not something once taken.
  const stopped = items.filter(item => !item.active && regimenHistory(versions, item.itemId).some(version => version.active));
  const row = (item: RegimenVersion, index: number, detail: string) => <ListRow key={item.itemId} first={index === 0} testID={`regimen-${item.name}`} label={`Edit ${item.name}`} title={item.name} detail={detail} onPress={() => router.push(`/regimen/${item.itemId}`)} />;
  return <Screen>
    <ScrollView testID="regimen-list" contentContainerStyle={styles.content}>
      <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/food'))} />
      <ScreenTitle testID="screen-regimen-title" title="What you take" />
      <Text style={[styles.note, { color: t.secondary }]}>Everything here is assumed taken as set. Change an item only when your routine changes.</Text>
      {error && <Text accessibilityRole="alert" style={[styles.note, { color: t.danger }]}>{error}</Text>}
      {!current.length && !error && <Card><Text testID="regimen-empty" style={[styles.note, { color: t.secondary }]}>Nothing added yet. Add each medication or supplement once, with its dose and how often you take it.</Text></Card>}
      {REGIMEN_KINDS.map(kind => { const own = current.filter(item => item.kind === kind); return own.length > 0 && <React.Fragment key={kind}>
        <Text style={[styles.section, { color: t.text }]}>{SECTIONS[kind]}</Text>
        <Card style={styles.rows}>{own.map((item, index) => row(item, index, formatRegimen(item)))}</Card>
      </React.Fragment>; })}
      <PrimaryButton testID="add-regimen" title="Add medication or supplement" onPress={() => router.push('/regimen/new')} />
      {stopped.length > 0 && <>
        <Text style={[styles.section, { color: t.text }]}>Stopped</Text>
        <Card style={styles.rows}>{stopped.map((item, index) => row(item, index, `Stopped ${item.validFrom}`))}</Card>
      </>}
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 60, gap: 12 },
  note: { fontSize: 15, lineHeight: 21 },
  section: { fontSize: 19, fontWeight: '700', marginTop: 8 },
  rows: { paddingVertical: 0 },
});
