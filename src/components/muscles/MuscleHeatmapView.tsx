import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native';
import { BodySide } from '../../muscles/assets/bodyModel';
import { HeatmapModel } from '../../muscles/model';
import { MUSCLES, MuscleId } from '../../muscles/types';
import { useTheme } from '../../theme';
import { BodyFigure } from './BodyFigure';
import { SegmentedControl } from './SegmentedControl';

type ViewKind = BodySide | 'list';

/**
 * Presentational and reusable: takes a HeatmapModel and renders the body, legend and a list alternative.
 * It has no data access, so it can be dropped into the dashboard, weekly reviews or chat-generated UI.
 */
export function MuscleHeatmapView({ model, selected, onSelect, maxFigureHeight, initialView = 'front' }: { model: HeatmapModel; selected: MuscleId | null; onSelect: (m: MuscleId) => void; maxFigureHeight?: number; initialView?: ViewKind }) {
  const t = useTheme(); const dark = useColorScheme() === 'dark'; const { height: winH, width: winW } = useWindowDimensions();
  const [view, setView] = useState<ViewKind>(initialView);
  const figH = Math.max(280, Math.min(maxFigureHeight ?? winH * 0.5, (winW - 40) * 2));
  const sorted = [...MUSCLES].sort((a, b) => model.regions[b].level - model.regions[a].level || model.regions[a].label.localeCompare(model.regions[b].label));
  return (
    <View testID="muscle-heatmap">
      <SegmentedControl label="Body view" testIDPrefix="muscle-view" value={view} onChange={setView} options={[{ value: 'front', label: 'Front' }, { value: 'back', label: 'Back' }, { value: 'list', label: 'List' }]} />
      {view === 'list' ? (
        <View style={styles.list}>
          {sorted.map(m => { const r = model.regions[m]; return (
            <Pressable key={m} accessibilityRole="button" accessibilityLabel={r.accessibilityLabel} onPress={() => onSelect(m)} style={[styles.row, { borderColor: t.border, backgroundColor: selected === m ? t.elevated : 'transparent' }]}>
              <View style={[styles.swatch, { backgroundColor: r.color, borderColor: t.border }]} />
              <Text style={[styles.name, { color: t.text }]}>{r.label}</Text>
              <Text style={{ color: r.level === 0 ? t.secondary : t.text, fontWeight: '700' }}>{r.display}</Text>
            </Pressable>); })}
        </View>
      ) : (
        <View style={styles.figure}>
          <BodyFigure side={view} regions={model.regions} selected={selected} height={figH} silhouette={dark ? '#262A25' : '#E4E7E1'} stroke={dark ? '#151815' : '#FFFFFF'} onSelect={onSelect} />
        </View>
      )}
      {model.isEmpty ? <Text style={[styles.note, { color: t.secondary }]} testID="muscle-heatmap-empty">No completed sets in this period.</Text> : null}
      <Legend model={model} />
      {model.unmapped.length ? <Text style={[styles.note, { color: t.secondary }]}>Not attributed to a muscle: {model.unmapped.map(u => `${u.name} (${u.sets})`).join(', ')}.</Text> : null}
      <Text style={[styles.note, { color: t.secondary }]}>Muscle attribution is an estimate ({model.mappingVersion}), not a measurement.</Text>
    </View>
  );
}

export function Legend({ model }: { model: HeatmapModel }) {
  const t = useTheme(); const { scale } = model;
  return (
    <View testID="muscle-legend" accessible accessibilityLabel={`Legend, ${scale.title}: ${scale.none.label}, ${scale.bands.map(b => b.label).join(', ')} ${scale.unit}`} style={styles.legend}>
      <Text style={[styles.legendTitle, { color: t.text }]}>{scale.title} <Text style={{ color: t.secondary, fontWeight: '600' }}>· {scale.unit}</Text></Text>
      <View style={styles.legendRow}>
        {[{ label: scale.none.label, color: scale.none.color }, ...scale.bands].map(b => (
          <View key={b.label} style={styles.legendItem}><View style={[styles.swatch, { backgroundColor: b.color, borderColor: t.border }]} /><Text style={{ color: t.secondary, fontSize: 12 }}>{b.label}</Text></View>
        ))}
      </View>
      <Text style={[styles.note, { color: t.secondary, marginTop: 4 }]}>{scale.note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  figure: { alignItems: 'center', paddingVertical: 12 }, list: { marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 6 },
  swatch: { width: 18, height: 18, borderRadius: 5, borderWidth: StyleSheet.hairlineWidth }, name: { flex: 1, fontSize: 16, fontWeight: '600' },
  legend: { marginTop: 8 }, legendTitle: { fontSize: 14, fontWeight: '800', marginBottom: 8 }, legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  note: { fontSize: 12, lineHeight: 17, marginTop: 8 },
});
