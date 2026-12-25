import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { distributionBars, MuscleDetail } from '../../muscles/model';
import { useTheme } from '../../theme';

const n1 = (n: number) => String(Math.round(n * 10) / 10);

export function MuscleDetailSheet({ detail, onClose, periodLabel }: { detail: MuscleDetail | null; onClose: () => void; periodLabel: string }) {
  const t = useTheme();
  const bars = detail ? distributionBars(detail.daily) : [];
  const max = Math.max(1, ...bars.map(b => b.sets));
  return (
    <Modal visible={!!detail} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {detail ? (
        <View testID="muscle-detail" style={[styles.sheet, { backgroundColor: t.background }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" style={[styles.title, { color: t.text }]}>{detail.label}</Text>
              <Text style={{ color: t.secondary }}>{periodLabel}</Text>
            </View>
            <Pressable testID="muscle-detail-close" accessibilityRole="button" accessibilityLabel="Close muscle details" onPress={onClose} hitSlop={12} style={styles.close}><Text style={{ color: t.accentDark, fontWeight: '800', fontSize: 17 }}>Done</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.grid}>
              <Stat label="Direct sets" value={n1(detail.direct)} /><Stat label="Indirect sets" value={n1(detail.indirect)} />
              <Stat label="Days trained" value={String(detail.frequencyDays)} /><Stat label="Average RIR" value={detail.avgRir === null ? 'Insufficient data' : n1(detail.avgRir)} small={detail.avgRir === null} />
            </View>
            {detail.avgRir !== null ? <Text style={[styles.meta, { color: t.secondary }]}>{detail.rirText}</Text> : null}

            <Text style={[styles.h2, { color: t.text }]}>Previous period</Text>
            {detail.comparison.length ? detail.comparison.map(c => <Text key={c.metric} style={[styles.line, { color: t.text }]}>{c.metric}: {c.text}</Text>) : <Text style={{ color: t.secondary }}>No comparison available.</Text>}

            <Text style={[styles.h2, { color: t.text }]}>Daily distribution</Text>
            <View accessible accessibilityLabel={`Daily equivalent sets: ${bars.map(b => `${b.start}${b.end !== b.start ? ` to ${b.end}` : ''} ${n1(b.sets)}`).join(', ')}`} style={styles.chart}>
              {bars.map(b => (
                <View key={b.start} style={styles.barCol}>
                  <View style={[styles.bar, { height: Math.max(b.sets > 0 ? 4 : 2, (b.sets / max) * 90), backgroundColor: b.sets > 0 ? t.accent : t.border }]} />
                  {bars.length <= 14 ? <Text style={[styles.barLabel, { color: t.secondary }]}>{b.label}</Text> : null}
                </View>
              ))}
            </View>
            <Text style={[styles.meta, { color: t.secondary }]}>Equivalent sets per {bars.length && bars[0].start !== bars[0].end ? 'week' : 'day'} (secondary work counts 0.5).</Text>

            <Text style={[styles.h2, { color: t.text }]}>Contributing exercises</Text>
            {detail.exercises.length === 0 ? <Text style={{ color: t.secondary }}>No exercises hit this muscle in this period.</Text> : detail.exercises.map(e => (
              <View key={e.exerciseId + e.name} style={[styles.ex, { borderColor: t.border }]}>
                <View style={{ flex: 1 }}><Text style={{ color: t.text, fontWeight: '700' }}>{e.name}</Text>{e.inferred ? <Text style={{ color: t.secondary, fontSize: 12 }}>Muscle inferred from its group</Text> : null}</View>
                <Text style={{ color: t.secondary }}>{n1(e.direct)} direct · {n1(e.indirect)} indirect</Text>
              </View>
            ))}
            <Text style={[styles.meta, { color: t.secondary }]}>Which muscles an exercise works, and the 1.0 / 0.5 weights, are estimates.</Text>
          </ScrollView>
        </View>
      ) : null}
    </Modal>
  );
}

function Stat({ label, value, small }: { label: string; value: string; small?: boolean }) {
  const t = useTheme();
  return <View accessible accessibilityLabel={`${label}: ${value}`} style={[styles.stat, { backgroundColor: t.surface, borderColor: t.border }]}><Text style={{ color: t.secondary, fontSize: 12, fontWeight: '700' }}>{label.toUpperCase()}</Text><Text style={{ color: t.text, fontWeight: '900', fontSize: small ? 15 : 28, marginTop: 4 }}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  sheet: { flex: 1 }, header: { flexDirection: 'row', alignItems: 'center', padding: 20, paddingBottom: 8 }, title: { fontSize: 28, fontWeight: '900' }, close: { minHeight: 44, minWidth: 56, alignItems: 'flex-end', justifyContent: 'center' },
  body: { padding: 20, paddingTop: 8, paddingBottom: 60 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, stat: { width: '48%', borderWidth: 1, borderRadius: 14, padding: 14, minHeight: 80 },
  h2: { fontSize: 17, fontWeight: '800', marginTop: 22, marginBottom: 8 }, line: { fontSize: 15, marginBottom: 4 }, meta: { fontSize: 12, marginTop: 8, lineHeight: 17 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 116, gap: 3 }, barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' }, bar: { width: '100%', borderRadius: 3 }, barLabel: { fontSize: 10, marginTop: 4 },
  ex: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
