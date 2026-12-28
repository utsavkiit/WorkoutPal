import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text, TextInput } from '../../src/components/Text';
import { Card, IconButton, Loading, PrimaryButton, Screen, ScreenTitle } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { listRegimen, saveRegimen } from '../../src/data/database';
import { Macros, localDayKey, parseNumberField, parseOptionalField } from '../../src/nutrition/food';
import { MICRONUTRIENTS, MICRO_GROUP_LABELS, MicroGroup, MicroKey, formatMicro } from '../../src/nutrition/micros';
import { DOSE_UNITS, MACRO_FIELDS, FREQUENCIES, FREQUENCY_LABELS, KIND_LABELS, REGIMEN_KINDS, RegimenDetails, RegimenKind, Frequency, RegimenPeriod, RegimenVersion, WEEKDAY_LABELS, formatRegimen, nutrientFromDose, regimenErrors, regimenHistory, regimenOn } from '../../src/regimen/regimen';
import { useTheme } from '../../src/theme';

interface Form { kind: RegimenKind; name: string; amount: string; unit: string; frequency: Frequency; times: string; weekdays: number[]; interval: string; note: string; from: string; nutrients: Partial<Record<MicroKey | keyof Macros, string>> }

const emptyForm = (): Form => ({ kind: 'supplement', name: '', amount: '', unit: 'mg', frequency: 'daily', times: '1', weekdays: [], interval: '2', note: '', from: localDayKey(), nutrients: {} });
const formFrom = (item: RegimenVersion): Form => ({
  kind: item.kind, name: item.name, amount: String(item.doseAmount), unit: item.doseUnit, frequency: item.frequency, times: String(item.timesPerDay), weekdays: item.weekdays, interval: String(item.intervalDays ?? 2), note: item.note ?? '', from: localDayKey(),
  nutrients: Object.fromEntries(Object.entries({ ...item.macros, ...item.nutrients }).map(([key, amount]) => [key, String(amount)])),
});
function parse(form: Form): RegimenDetails {
  const details: RegimenDetails = { kind: form.kind, name: form.name, doseAmount: parseNumberField(form.amount), doseUnit: form.unit, frequency: form.frequency, timesPerDay: parseNumberField(form.times), weekdays: form.weekdays, intervalDays: parseNumberField(form.interval), note: form.note, nutrients: {}, macros: {} };
  for (const { key } of MACRO_FIELDS) { const value = parseOptionalField(form.nutrients[key] ?? ''); if (value !== undefined) details.macros[key] = value; }
  for (const { key } of MICRONUTRIENTS) { const value = parseOptionalField(form.nutrients[key] ?? ''); if (value !== undefined) details.nutrients[key] = value; }
  return details;
}

export default function RegimenItemScreen() {
  const t = useTheme(); const router = useRouter(); const { refresh, syncNow } = useApp();
  const { id } = useLocalSearchParams<{ id: string }>(); const itemId = id === 'new' ? null : id;
  const [form, setForm] = useState<Form | null>(itemId ? null : emptyForm); const [saved, setSaved] = useState<RegimenVersion | null>(null); const [history, setHistory] = useState<RegimenPeriod[]>([]);
  const [showNutrients, setShowNutrients] = useState(false); const [confirmStop, setConfirmStop] = useState(false);
  const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/regimen'));
  useEffect(() => {
    if (!itemId) return;
    listRegimen().then(versions => {
      const item = regimenOn(versions, localDayKey()).find(version => version.itemId === itemId);
      if (!item) throw new Error('This item could not be found.');
      setSaved(item); setHistory(regimenHistory(versions, itemId)); setForm(formFrom(item));
    }).catch((e: unknown) => { setForm(emptyForm()); setError(e instanceof Error ? e.message : String(e)); });
  }, [itemId]);
  if (!form) return <Loading />;

  const set = (change: Partial<Form>) => { setError(null); setConfirmStop(false); setForm(current => current && { ...current, ...change }); };
  const details = parse(form); const shortcut = form.kind === 'supplement' ? nutrientFromDose(details) : null; const listed = Object.keys(details.nutrients).length + Object.keys(details.macros).length;
  const missing = itemId !== null && !saved;
  const store = async (change: RegimenDetails, active: boolean) => {
    const errors = regimenErrors(change);
    if (errors.length) { setError(errors[0]); return; }
    setSaving(true); setError(null);
    try { await saveRegimen({ ...change, itemId, active, from: form.from.trim() }, localDayKey()); refresh(); void syncNow().catch(console.warn); back(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setSaving(false); }
  };
  // Stopping keeps the saved details, so unsaved edits in the form never become history.
  const stop = () => { if (confirmStop && saved) void store(saved, false); else setConfirmStop(true); };

  const input = [styles.input, { color: t.text, backgroundColor: t.input }];
  const label = (text: string) => <Text style={[styles.label, { color: t.text }]}>{text}</Text>;
  const chip = (key: string, text: string, selected: boolean, onPress: () => void) => <Pressable key={key} testID={`regimen-${key}`} accessibilityRole="button" accessibilityLabel={text} accessibilityState={{ selected }} onPress={onPress} style={[styles.chip, { backgroundColor: selected ? t.accent : t.elevated }]}><Text style={{ color: selected ? t.onAccent : t.text, fontWeight: '700' }}>{text}</Text></Pressable>;
  const nutrientField = ({ key, label: name, unit }: { key: MicroKey | keyof Macros; label: string; unit: string }) => <View key={key} style={styles.inline}>
    <Text style={[styles.inlineLabel, { color: t.text }]}>{name} ({unit})</Text>
    <TextInput testID={`regimen-${key}`} accessibilityLabel={`${name} in ${unit}`} value={form.nutrients[key] ?? ''} onChangeText={value => set({ nutrients: { ...form.nutrients, [key]: value } })} keyboardType="decimal-pad" style={[input, styles.short]} />
  </View>;
  return <Screen>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView testID="regimen-form" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <IconButton icon="chevron-back" label="Back" onPress={back} />
        <ScreenTitle testID="screen-regimen-item-title" title={saved?.name ?? (missing ? 'Not found' : 'Add an item')} />
        {!missing && <>
          <View style={styles.chips}>{REGIMEN_KINDS.map(kind => chip(`kind-${kind}`, KIND_LABELS[kind], form.kind === kind, () => set({ kind })))}</View>
          {label('Name')}
          <TextInput testID="regimen-name" accessibilityLabel="Name" value={form.name} onChangeText={name => set({ name })} placeholder={form.kind === 'supplement' ? 'e.g. Creatine' : 'e.g. Cetirizine'} placeholderTextColor={t.secondary} autoCorrect={false} style={input} />
          {label('Dose each time')}
          <TextInput testID="regimen-amount" accessibilityLabel="Dose amount" value={form.amount} onChangeText={amount => set({ amount })} placeholder="e.g. 5" placeholderTextColor={t.secondary} keyboardType="decimal-pad" selectTextOnFocus style={input} />
          <View style={styles.chips}>{DOSE_UNITS.map(unit => chip(`unit-${unit}`, unit, form.unit === unit, () => set({ unit })))}</View>
          {label('How often')}
          <View style={styles.chips}>{FREQUENCIES.map(frequency => chip(`frequency-${frequency}`, FREQUENCY_LABELS[frequency], form.frequency === frequency, () => set({ frequency })))}</View>
          {form.frequency === 'weekdays' && <View style={styles.chips}>{WEEKDAY_LABELS.map((text, day) => chip(`day-${day}`, text, form.weekdays.includes(day), () => set({ weekdays: form.weekdays.includes(day) ? form.weekdays.filter(value => value !== day) : [...form.weekdays, day] })))}</View>}
          {form.frequency === 'interval' && <View style={styles.inline}><Text style={[styles.inlineLabel, { color: t.text }]}>Days between doses</Text><TextInput testID="regimen-interval" accessibilityLabel="Days between doses" value={form.interval} onChangeText={interval => set({ interval })} keyboardType="number-pad" selectTextOnFocus style={[input, styles.short]} /></View>}
          {form.frequency !== 'as_needed' && <View style={styles.inline}><Text style={[styles.inlineLabel, { color: t.text }]}>Times a day</Text><TextInput testID="regimen-times" accessibilityLabel="Times a day" value={form.times} onChangeText={times => set({ times })} keyboardType="number-pad" selectTextOnFocus style={[input, styles.short]} /></View>}
          {label(itemId ? 'Change applies from' : 'Taking since')}
          <TextInput testID="regimen-from" accessibilityLabel={itemId ? 'Change applies from' : 'Taking since'} value={form.from} onChangeText={from => set({ from })} placeholder="YYYY-MM-DD" placeholderTextColor={t.secondary} keyboardType="numbers-and-punctuation" autoCorrect={false} style={input} />
          {label('Note (optional)')}
          <TextInput testID="regimen-note" accessibilityLabel="Note" value={form.note} onChangeText={note => set({ note })} placeholder="e.g. With breakfast" placeholderTextColor={t.secondary} style={input} />
          {form.kind === 'supplement' && <>
            <Pressable testID="regimen-nutrients-toggle" accessibilityRole="button" accessibilityLabel="Nutrients in each dose, optional" accessibilityState={{ expanded: showNutrients }} onPress={() => setShowNutrients(value => !value)} style={styles.toggle}>
              <View style={{ flex: 1 }}><Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>Nutrients in each dose (optional)</Text><Text testID="regimen-nutrients-count" style={[styles.small, { color: t.secondary }]}>{listed ? `${listed} added to your Food totals` : 'Calories, protein, vitamins and more for your daily totals'}</Text></View>
              <Ionicons name={showNutrients ? 'chevron-up' : 'chevron-down'} size={22} color={t.secondary} />
            </Pressable>
            {shortcut && details.nutrients[shortcut.nutrient.key] !== shortcut.amount && <PrimaryButton testID="regimen-use-dose" kind="secondary" title={`Count as ${formatMicro(shortcut.amount)} ${shortcut.nutrient.unit} of ${shortcut.nutrient.label.toLowerCase().replace(/\b[a-z]\d*$/, letter => letter.toUpperCase())}`} onPress={() => set({ nutrients: { ...form.nutrients, [shortcut.nutrient.key]: String(shortcut.amount) } })} />}
            {showNutrients && <View style={styles.group}>{label('Calories and macros')}{MACRO_FIELDS.map(nutrientField)}</View>}
            {showNutrients && (Object.keys(MICRO_GROUP_LABELS) as MicroGroup[]).map(group => <View key={group} style={styles.group}>
              <Text style={[styles.label, { color: t.text }]}>{MICRO_GROUP_LABELS[group]}</Text>
              {MICRONUTRIENTS.filter(nutrient => nutrient.group === group).map(nutrientField)}
            </View>)}
          </>}
          {history.length > 0 && <>
            {label('History')}
            <Card style={styles.history}>{history.map(version => <View key={version.id} accessible>
              <Text style={{ color: t.text, fontSize: 16 }}>{version.active ? formatRegimen(version) : 'Stopped'}</Text>
              <Text style={[styles.small, { color: t.secondary }]}>{version.validTo ? `${version.validFrom} to ${version.validTo}` : `Since ${version.validFrom}`}</Text>
            </View>)}</Card>
          </>}
          {saved?.active && <PrimaryButton testID="stop-regimen" kind="danger" title={confirmStop ? `Tap again to stop from ${form.from}` : 'I stopped taking this'} disabled={saving} onPress={stop} />}
        </>}
      </ScrollView>
      <View style={styles.footer}>
        {error && <Text testID="regimen-error" accessibilityRole="alert" style={{ color: t.danger }}>{error}</Text>}
        {!missing && <PrimaryButton testID="save-regimen" title={saving ? 'Saving…' : saved && !saved.active ? 'Start taking again' : saved ? 'Save change' : 'Add'} disabled={saving} onPress={() => void store(details, true)} />}
      </View>
    </KeyboardAvoidingView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40, gap: 12 },
  label: { fontSize: 17, fontWeight: '700', marginTop: 8 },
  input: { minHeight: 52, borderRadius: 14, paddingHorizontal: 14, fontSize: 17 },
  short: { width: 120, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, minWidth: 48, borderRadius: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  inlineLabel: { flex: 1, fontSize: 16 },
  toggle: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  small: { fontSize: 14, lineHeight: 20 },
  group: { gap: 10 },
  history: { gap: 14 },
  /** Pinned below the form so Save stays above the keyboard. */
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24, gap: 8 },
});
