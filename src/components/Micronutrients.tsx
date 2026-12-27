import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MICRO_GROUP_LABELS, MicroGroup, MicroTotal, formatMicro, percentDailyValue } from '../nutrition/micros';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Card } from './ui';

const GROUPS = Object.keys(MICRO_GROUP_LABELS) as MicroGroup[];

/** Collapsible vitamins, minerals and more. Says when a total is missing data instead of showing it as complete. */
export function Micronutrients({ totals, idPrefix }: { totals: readonly MicroTotal[]; idPrefix: string }) {
  const t = useTheme(); const [open, setOpen] = useState(false);
  const partial = totals.some(total => total.known < total.of);
  return <Card style={styles.card}>
    <Pressable testID={`${idPrefix}-toggle`} accessibilityRole="button" accessibilityLabel="Vitamins and minerals" accessibilityState={{ expanded: open }} onPress={() => setOpen(value => !value)} style={styles.head}>
      <Text style={[styles.title, { color: t.text }]}>Vitamins and minerals</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={t.secondary} />
    </Pressable>
    {open && (totals.length === 0
      ? <Text testID={`${idPrefix}-empty`} style={[styles.note, { color: t.secondary }]}>No vitamin or mineral data for this yet.</Text>
      : <View style={styles.groups}>
        {GROUPS.map(group => {
          const rows = totals.filter(total => total.nutrient.group === group);
          return rows.length > 0 && <View key={group}>
            <Text style={[styles.group, { color: t.secondary }]}>{MICRO_GROUP_LABELS[group]}</Text>
            {rows.map(({ nutrient, amount, known, of }) => {
              const percent = percentDailyValue(nutrient, amount);
              const share = percent === null ? '' : `${percent}%${nutrient.limit ? ' of limit' : ''}`;
              return <View key={nutrient.key} accessible accessibilityLabel={`${nutrient.label}, ${formatMicro(amount)} ${nutrient.unit}${percent === null ? '' : `, ${percent} percent of ${nutrient.limit ? 'the daily limit' : 'the daily value'}`}${known < of ? `, from ${known} of ${of} foods` : ''}`} style={[styles.row, { borderTopColor: t.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: t.text }]}>{nutrient.label}</Text>
                  {known < of && <Text style={[styles.sub, { color: t.secondary }]}>From {known} of {of} foods</Text>}
                </View>
                <Text testID={`${idPrefix}-${nutrient.key}`} style={[styles.amount, { color: t.text }]}>{formatMicro(amount)} {nutrient.unit}</Text>
                <Text style={[styles.percent, { color: t.secondary }]}>{share}</Text>
              </View>;
            })}
          </View>;
        })}
        <Text style={[styles.note, { color: t.secondary }]}>Percentages use the FDA Daily Values for adults.{partial ? ' Some foods do not list every nutrient, so your real totals may be higher.' : ''}</Text>
      </View>)}
  </Card>;
}

const styles = StyleSheet.create({
  card: { paddingVertical: 8 },
  head: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, fontSize: 17, fontWeight: '700' },
  groups: { gap: 16, paddingBottom: 8 },
  group: { fontSize: 14, fontWeight: '700', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth },
  name: { fontSize: 16 },
  sub: { fontSize: 13, marginTop: 1 },
  amount: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  percent: { width: 86, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'] },
  note: { fontSize: 13, lineHeight: 18, paddingBottom: 8 },
});
