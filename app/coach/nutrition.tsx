import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, TextInput } from '../../src/components/Text';
import { IconButton, Loading, PrimaryButton, Screen, ScreenTitle } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { getNutritionGoals, saveNutritionGoals } from '../../src/data/database';
import { Macros, localDayKey, parseOptionalField } from '../../src/nutrition/food';
import { NutritionGoalsInput, goalErrors, macroCalories } from '../../src/nutrition/goals';
import { MICRONUTRIENTS, MICRO_GROUP_LABELS, MicroGroup, MicroKey } from '../../src/nutrition/micros';
import { useTheme } from '../../src/theme';

type Key = keyof Macros | MicroKey;
const MACROS: readonly [keyof Macros, string, string][] = [['calories', 'Calories', 'kcal'], ['proteinG', 'Protein', 'g'], ['carbsG', 'Carbs', 'g'], ['fatG', 'Fat', 'g']];

function parse(form: Partial<Record<Key, string>>): NutritionGoalsInput {
  const read = (key: Key) => parseOptionalField(form[key] ?? '');
  const input: NutritionGoalsInput = { calories: read('calories') ?? null, proteinG: read('proteinG') ?? null, carbsG: read('carbsG') ?? null, fatG: read('fatG') ?? null, micros: {} };
  for (const { key } of MICRONUTRIENTS) { const value = read(key); if (value !== undefined) input.micros[key] = value; }
  return input;
}

export default function NutritionGoalsScreen() {
  const t = useTheme(); const router = useRouter(); const { refresh, syncNow } = useApp();
  const [form, setForm] = useState<Partial<Record<Key, string>> | null>(null);
  const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/coach'));
  useEffect(() => {
    getNutritionGoals(localDayKey()).then(goals => {
      const next: Partial<Record<Key, string>> = {};
      if (goals) {
        for (const [key] of MACROS) if (goals[key] !== null) next[key] = String(goals[key]);
        for (const { key } of MICRONUTRIENTS) if (goals.micros[key] !== undefined) next[key] = String(goals.micros[key]);
      }
      setForm(next);
    }).catch((e: unknown) => { setForm({}); setError(e instanceof Error ? e.message : String(e)); });
  }, []);
  if (!form) return <Loading />;

  const input = parse(form); const fromMacros = macroCalories(input);
  const save = async () => {
    const errors = goalErrors(input);
    if (errors.length) { setError(errors[0]); return; }
    setSaving(true); setError(null);
    try { await saveNutritionGoals(input, localDayKey()); refresh(); void syncNow().catch(console.warn); back(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setSaving(false); }
  };
  const field = (key: Key, label: string, unit: string, placeholder: string) => <View key={key} style={styles.field}>
    <Text style={[styles.fieldLabel, { color: t.text }]}>{label} ({unit})</Text>
    <TextInput testID={`goal-${key}`} accessibilityLabel={`${label} in ${unit}`} value={form[key] ?? ''} onChangeText={value => { setError(null); setForm(current => ({ ...current, [key]: value })); }} placeholder={placeholder} placeholderTextColor={t.secondary} keyboardType="decimal-pad" selectTextOnFocus style={[styles.input, { color: t.text, backgroundColor: t.input }]} />
  </View>;
  return <Screen>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView testID="goals-form" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <IconButton icon="chevron-back" label="Back" onPress={back} />
        <ScreenTitle testID="screen-goals-title" title="Daily goals" />
        <Text style={[styles.note, { color: t.secondary }]}>These apply to every day from today until you change them. Past days keep the goals they had.</Text>
        <Text style={[styles.section, { color: t.text }]}>Calories and macros</Text>
        {MACROS.map(([key, label, unit]) => field(key, label, unit, 'No goal'))}
        {fromMacros !== null && Number.isFinite(fromMacros) && <Text testID="goals-macro-calories" style={[styles.note, { color: t.secondary }]}>These macros add up to about {fromMacros} kcal.</Text>}
        <Text style={[styles.note, { color: t.secondary, marginTop: 10 }]}>Leave a field below empty to use the FDA Daily Value shown in grey.</Text>
        {(Object.keys(MICRO_GROUP_LABELS) as MicroGroup[]).map(group => <View key={group} style={styles.group}>
          <Text style={[styles.section, { color: t.text }]}>{MICRO_GROUP_LABELS[group]}</Text>
          {MICRONUTRIENTS.filter(nutrient => nutrient.group === group).map(({ key, label, unit, dailyValue }) => field(key, label, unit, dailyValue === null ? 'No goal' : String(dailyValue)))}
        </View>)}
      </ScrollView>
      <View style={styles.footer}>
        {error && <Text testID="goals-error" accessibilityRole="alert" style={{ color: t.danger }}>{error}</Text>}
        <PrimaryButton testID="save-goals" title={saving ? 'Saving…' : 'Save daily goals'} disabled={saving} onPress={save} />
      </View>
    </KeyboardAvoidingView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40, gap: 12 },
  note: { fontSize: 15, lineHeight: 21 },
  section: { fontSize: 19, fontWeight: '700', marginTop: 8 },
  group: { gap: 12 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fieldLabel: { flex: 1, fontSize: 16 },
  input: { width: 130, minHeight: 52, borderRadius: 14, paddingHorizontal: 14, fontSize: 17, textAlign: 'right' },
  /** Pinned below the form so Save stays above the keyboard. */
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24, gap: 8 },
});
