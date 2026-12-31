import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MICRO_GROUP_LABELS, LoggedMicros, MicroGroup, MicroKey, MicroTotal, Micros, formatMicro, formatShare, microSources } from '../nutrition/micros';
import { goalProgress, microTarget } from '../nutrition/goals';
import { useTheme } from '../theme';
import { ProgressBar } from './ProgressBar';
import { Text } from './Text';
import { Card } from './ui';

const GROUPS = Object.keys(MICRO_GROUP_LABELS) as MicroGroup[];

/**
 * Collapsible vitamins, minerals and more. Says when a total is missing data instead of showing it as complete.
 * With `entries`, tapping a nutrient lists the foods and supplements it came from.
 */
export function Micronutrients({ totals, entries, goals, idPrefix }: { totals: readonly MicroTotal[]; entries?: readonly LoggedMicros[]; goals?: Micros; idPrefix: string }) {
  const t = useTheme(); const [open, setOpen] = useState(false); const [selected, setSelected] = useState<MicroKey | null>(null);
  const personal = totals.some(total => goals?.[total.nutrient.key] !== undefined);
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
            {rows.map(({ nutrient, amount, known, of, supplements }) => {
              const target = microTarget(nutrient, goals); const own = goals?.[nutrient.key] !== undefined;
              const percent = target === null ? null : goalProgress(amount, target).percent;
              const share = percent === null ? '' : `${percent}%${nutrient.limit ? ' of limit' : ''}`;
              const expanded = !!entries && selected === nutrient.key;
              return <View key={nutrient.key} style={[styles.item, { borderTopColor: t.border }]}>
                <Pressable testID={`${idPrefix}-${nutrient.key}-row`} accessible disabled={!entries} accessibilityRole={entries ? 'button' : undefined} accessibilityState={entries ? { expanded } : undefined} accessibilityHint={entries ? 'Shows which foods it came from' : undefined} onPress={() => setSelected(expanded ? null : nutrient.key)} accessibilityLabel={`${nutrient.label}, ${formatMicro(amount)} ${nutrient.unit}${percent === null ? '' : `, ${percent} percent of ${nutrient.limit ? 'the daily limit' : own ? 'your goal' : 'the daily value'}`}${known < of ? `, from ${known} of ${of} foods` : ''}${supplements === undefined ? '' : `, ${formatMicro(supplements)} ${nutrient.unit} from supplements`}`} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.name, { color: t.text }]}>{nutrient.label}</Text>
                    {target !== null && <View style={styles.bar}><ProgressBar testID={`${idPrefix}-${nutrient.key}-bar`} label={nutrient.label} amount={amount} goal={target} color={t.text} height={4} limit={nutrient.limit} /></View>}
                    {known < of && <Text style={[styles.sub, { color: t.secondary }]}>From {known} of {of} foods</Text>}
                    {supplements !== undefined && <Text testID={`${idPrefix}-${nutrient.key}-supplements`} style={[styles.sub, { color: t.secondary }]}>{formatMicro(supplements)} {nutrient.unit} from supplements</Text>}
                  </View>
                  <Text testID={`${idPrefix}-${nutrient.key}`} style={[styles.amount, { color: t.text }]}>{formatMicro(amount)} {nutrient.unit}</Text>
                  <Text style={[styles.percent, { color: t.secondary }]}>{share}</Text>
                  {entries && <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={t.secondary} />}
                </Pressable>
                {expanded && <Sources entries={entries} total={{ nutrient, amount, known, of, supplements }} idPrefix={`${idPrefix}-${nutrient.key}`} />}
              </View>;
            })}
          </View>;
        })}
        <Text style={[styles.note, { color: t.secondary }]}>{personal ? 'Percentages use your daily goals, and the FDA Daily Values where you have none.' : 'Percentages use the FDA Daily Values for adults.'}{partial ? ' Some foods do not list every nutrient, so your real totals may be higher.' : ''}</Text>
      </View>)}
  </Card>;
}

function Sources({ entries, total: { nutrient, amount, supplements = 0 }, idPrefix }: { entries: readonly LoggedMicros[]; total: MicroTotal; idPrefix: string }) {
  const t = useTheme(); const { foods, unknown } = microSources(entries, nutrient.key);
  // Shares are of the whole total, so supplements need their own line for them to add up.
  const sources = [...foods.map((food, index) => ({ key: food.foodId, name: food.name, amount: food.amount, testID: `${idPrefix}-source-${index}` })), ...(supplements > 0 ? [{ key: 'supplements', name: 'Supplements', amount: supplements, testID: `${idPrefix}-source-supplements` }] : [])];
  return <View testID={`${idPrefix}-sources`} style={[styles.sources, { borderLeftColor: t.border }]}>
    {sources.length > 0 && <Text style={[styles.sourceHead, { color: t.secondary }]}>Share of the day’s total</Text>}
    {sources.map(({ key, name, amount: part, testID }) => {
      const share = formatShare(part, amount);
      return <View key={key} accessible accessibilityLabel={`${name}, ${formatMicro(part)} ${nutrient.unit}, ${share} of the total`} style={styles.source}>
        <Text style={[styles.sourceName, { color: t.text }]} numberOfLines={2}>{name}</Text>
        <Text testID={testID} style={[styles.sourceAmount, { color: t.text }]}>{formatMicro(part)} {nutrient.unit}</Text>
        <Text style={[styles.sourceShare, { color: t.secondary }]}>{share}</Text>
      </View>;
    })}
    {sources.length === 0 && <Text style={[styles.note, { color: t.secondary }]}>None of the foods with data contain any.</Text>}
    {unknown.length > 0 && <Text testID={`${idPrefix}-unknown`} style={[styles.unknown, { color: t.secondary }]}>No data: {unknown.join(', ')}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  card: { paddingVertical: 8 },
  head: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, fontSize: 17, fontWeight: '700' },
  groups: { gap: 16, paddingBottom: 8 },
  group: { fontSize: 14, fontWeight: '700', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 6 },
  item: { borderTopWidth: StyleSheet.hairlineWidth },
  sources: { borderLeftWidth: 2, paddingLeft: 12, marginBottom: 10, gap: 8 },
  sourceHead: { fontSize: 13, textAlign: 'right' },
  source: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sourceName: { flex: 1, fontSize: 14, lineHeight: 19 },
  sourceAmount: { textAlign: 'right', fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sourceShare: { width: 44, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'] },
  unknown: { fontSize: 13, lineHeight: 18 },
  name: { fontSize: 16 },
  bar: { marginTop: 6 },
  sub: { fontSize: 13, marginTop: 1 },
  amount: { minWidth: 76, textAlign: 'right', fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  percent: { width: 86, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'] },
  note: { fontSize: 13, lineHeight: 18, paddingBottom: 8 },
});
