import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '../src/components/ui';
import { MuscleDetailSheet } from '../src/components/muscles/MuscleDetailSheet';
import { MuscleHeatmapView } from '../src/components/muscles/MuscleHeatmapView';
import { SegmentedControl } from '../src/components/muscles/SegmentedControl';
import { useApp } from '../src/context/AppContext';
import { useMuscleHeatmap } from '../src/muscles/useMuscleHeatmap';
import { useTheme } from '../src/theme';

export default function MuscleHeatmapScreen() {
  const t = useTheme(); const router = useRouter(); const { revision } = useApp();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const vm = useMuscleHeatmap({ scheme, refreshKey: revision });
  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={12} style={styles.back}><Ionicons name="chevron-back" size={26} color={t.accentDark} /></Pressable>
        <Text testID="screen-muscles-title" accessibilityRole="header" style={[styles.title, { color: t.text }]}>Muscle heatmap</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <SegmentedControl label="Metric" testIDPrefix="muscle-mode" value={vm.mode} onChange={vm.setMode} options={[{ value: 'volume', label: 'Volume' }, { value: 'frequency', label: 'Frequency' }, { value: 'intensity', label: 'Intensity' }]} />
        <View style={{ height: 10 }} />
        <SegmentedControl label="Period" testIDPrefix="muscle-period" value={vm.period} onChange={vm.setPeriod} options={[{ value: 'this_week', label: 'This week' }, { value: 'last_week', label: 'Last week' }, { value: 'last_4_weeks', label: '4 weeks' }, { value: 'custom', label: 'Custom' }]} />
        {vm.period === 'custom' ? (
          <View style={styles.custom}>
            {([['Start', vm.customStart, vm.setCustomStart], ['End', vm.customEnd, vm.setCustomEnd]] as const).map(([label, value, set]) => (
              <TextInput key={label} testID={`muscle-custom-${label.toLowerCase()}`} accessibilityLabel={`${label} date`} value={value} onChangeText={set} placeholder={`${label} YYYY-MM-DD`} placeholderTextColor={t.secondary} autoCorrect={false} autoCapitalize="none" keyboardType="numbers-and-punctuation" maxLength={10} style={[styles.input, { backgroundColor: t.input, color: t.text, borderColor: t.border }]} />
            ))}
          </View>
        ) : null}
        {vm.customError && (vm.customStart || vm.customEnd) ? <Text style={{ color: t.danger, marginTop: 6 }}>{vm.customError}</Text> : null}
        {vm.range ? <Text style={[styles.range, { color: t.secondary }]}>{vm.range.start} – {vm.range.end} · weeks start Monday · {vm.timeZone}</Text> : null}
        {vm.loading ? <ActivityIndicator style={{ marginTop: 40 }} color={t.accent} /> : vm.error ? <Text style={{ color: t.danger, marginTop: 20 }}>Could not load workout history: {vm.error}</Text> : vm.model ? (
          <MuscleHeatmapView model={vm.model} selected={vm.selected} onSelect={vm.select} />
        ) : <Text style={{ color: t.secondary, marginTop: 20 }}>Choose a valid date range to see the heatmap.</Text>}
      </ScrollView>
      <MuscleDetailSheet detail={vm.detail} periodLabel={vm.model?.periodLabel ?? ''} onClose={() => vm.select(null)} />
    </Screen>
  );
}
const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10 }, back: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, title: { fontSize: 28, fontWeight: '900' },
  content: { paddingHorizontal: 20, paddingBottom: 110 }, range: { fontSize: 12, marginTop: 10 }, custom: { flexDirection: 'row', gap: 10, marginTop: 10 }, input: { flex: 1, minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, fontSize: 16 },
});
