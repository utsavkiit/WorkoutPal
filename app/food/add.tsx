import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { display } from '../../src/typography';
import { ActivityIndicator, Alert, FlatList, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../src/components/Text';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ConfidenceIcon } from '../../src/components/ConfidenceIcon';
import { Micronutrients } from '../../src/components/Micronutrients';
import { Card, PrimaryButton, Screen } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { archiveFood, createCustomFood, ensureFoodCatalog, getNutritionGoals, keepBrandedFood, listFriendFoodLog, listFriends, listRecentFoods, logSharedFood, searchFoodCatalog } from '../../src/data/database';
import { BrandedFood, normalizeBrandQuery } from '../../src/nutrition/brandedFoods';
import { searchBrandedFoods } from '../../src/services/foodBrands';
import { CONFIDENCES, CONFIDENCE_HINTS, CONFIDENCE_LABELS, Confidence, Food, MEALS, MEAL_LABELS, Meal, QuantityUnit, formatKcal, formatMacro, isDayKey, localDayKey, parseNumberField, parseOptionalField, quantityToServings, scaleMacros, usdaFoodId } from '../../src/nutrition/food';
import { MICRONUTRIENTS, MICRO_GROUP_LABELS, MicroGroup, MicroKey, Micros, scaleMicros, totalMicros } from '../../src/nutrition/micros';
import { Friend, LogTarget, parseShare, splitQuantity } from '../../src/nutrition/sharing';
import { useTheme } from '../../src/theme';

type Mode = 'search' | 'log' | 'create';
type Scope = 'all' | 'branded' | 'custom';
const SCOPES: readonly [Scope, string][] = [['all', 'All foods'], ['branded', 'US brands'], ['custom', 'My foods']];
/** Wait for a pause in typing: each lookup spends part of the shared USDA hourly limit. */
const BRAND_SEARCH_DELAY_MS = 700;
type Online = { state: 'idle' | 'loading' } | { state: 'done'; foods: BrandedFood[] } | { state: 'error'; message: string };
const asMeal = (value: unknown): Meal => (MEALS.includes(value as Meal) ? (value as Meal) : 'snack');

export default function AddFood() {
  const t = useTheme(); const router = useRouter(); const { refresh, syncNow } = useApp();
  const params = useLocalSearchParams<{ day?: string; meal?: string; friend?: string }>();
  const day = typeof params.day === 'string' && isDayKey(params.day) ? params.day : localDayKey();
  const [meal, setMeal] = useState<Meal>(asMeal(params.meal));
  const [mode, setMode] = useState<Mode>('search');
  const [catalog, setCatalog] = useState<'loading' | 'ready' | 'error'>('loading');
  const [query, setQuery] = useState(''); const [scope, setScope] = useState<Scope>('all');
  const [results, setResults] = useState<Food[]>([]); const [recents, setRecents] = useState<Food[]>([]);
  const [food, setFood] = useState<Food | null>(null);
  const [saving, setSaving] = useState(false);
  const [online, setOnline] = useState<Online>({ state: 'idle' }); const [attempt, setAttempt] = useState(0);

  const [goals, setGoals] = useState<Micros>();
  useEffect(() => { getNutritionGoals(day).then(next => setGoals(next?.micros)).catch(console.warn); }, [day]);

  const [friends, setFriends] = useState<Friend[]>([]);
  const [target, setTarget] = useState<LogTarget>(typeof params.friend === 'string' && params.friend ? { kind: 'friend', friendId: params.friend } : { kind: 'me' });
  useEffect(() => { listFriends().then(setFriends).catch(console.warn); }, []);

  const loadCatalog = useCallback(() => { setCatalog('loading'); ensureFoodCatalog().then(() => setCatalog('ready')).catch(error => { console.warn('[food] catalog failed:', error); setCatalog('error'); }); }, []);
  useEffect(loadCatalog, [loadCatalog]);

  // Re-run when the catalog becomes ready, the query changes, or a custom food is added/removed (mode returns to search).
  useEffect(() => {
    if (catalog !== 'ready' || mode !== 'search') return;
    let cancelled = false;
    Promise.all([searchFoodCatalog({ query, scope }), listRecentFoods()]).then(([found, recent]) => { if (!cancelled) { setResults(found); setRecents(recent); } }).catch(console.warn);
    return () => { cancelled = true; };
  }, [catalog, mode, query, scope]);

  const brandQuery = scope === 'branded' ? normalizeBrandQuery(query) : null;
  useEffect(() => {
    if (!brandQuery) { setOnline({ state: 'idle' }); return; }
    let cancelled = false; setOnline({ state: 'loading' });
    const timer = setTimeout(() => {
      searchBrandedFoods(brandQuery).then(foods => { if (!cancelled) setOnline({ state: 'done', foods }); })
        .catch(error => { if (!cancelled) setOnline({ state: 'error', message: error instanceof Error ? error.message : String(error) }); });
    }, BRAND_SEARCH_DELAY_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [brandQuery, attempt]);

  const done = () => { refresh(); void syncNow().catch(console.warn); router.back(); };
  const pick = (item: Food) => { Keyboard.dismiss(); setFood(item); setMode('log'); };
  const pickBranded = async (item: BrandedFood) => { try { pick(await keepBrandedFood(item)); } catch (error) { Alert.alert('Could not open food', error instanceof Error ? error.message : String(error)); } };
  const showRecents = !query.trim() && scope === 'all';
  // Foods already on the phone come first; the online list only adds what is not saved yet.
  const fresh = new Map(online.state === 'done' && scope === 'branded' ? online.foods.map(item => [usdaFoodId(item.fdcId), item] as const) : []);
  // A saved brand that is also in the online results is refreshed when picked, which fills in nutrients it was saved without.
  const local = (showRecents ? recents : results).map(item => ({ id: item.id, item, source: item.source, open: () => { const newer = fresh.get(item.id); if (newer) void pickBranded(newer); else pick(item); } }));
  const saved = new Set(local.map(row => row.id));
  const found = [...fresh].filter(([id]) => !saved.has(id)).map(([id, item]) => ({ id, item, source: 'branded' as const, open: () => { void pickBranded(item); } }));
  const list = [...local, ...found];
  const emptyText = showRecents ? 'Search thousands of USDA foods, or create your own below.'
    : scope === 'branded' ? (brandQuery ? 'No matching brands. You can create it below.' : 'Type a brand or product, for example "Chobani vanilla". Brands you pick are saved on this phone.')
    : scope === 'custom' && !query.trim() ? 'You have not created any foods yet.' : 'No matching foods. You can create it below.';

  return <Screen>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Pressable testID="food-add-close" accessibilityRole="button" accessibilityLabel={mode === 'search' ? 'Close' : 'Back'} onPress={() => (mode === 'search' ? router.back() : setMode('search'))} style={styles.headerButton}><Ionicons name={mode === 'search' ? 'close' : 'chevron-back'} size={28} color={t.text} /></Pressable>
        <Text style={[styles.title, { color: t.text }]}>{mode === 'create' ? 'New food' : mode === 'log' ? 'Log food' : 'Add food'}</Text>
        <View style={styles.headerButton} />
      </View>
      {mode === 'search' && <>
        <View style={styles.searchBlock}>
          <TextInput testID="food-search" accessibilityLabel="Search foods" value={query} onChangeText={setQuery} placeholder={scope === 'branded' ? 'Search US brands' : 'Search foods'} placeholderTextColor={t.secondary} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" returnKeyType="search" style={[styles.input, { color: t.text, backgroundColor: t.input }]} />
          <View style={styles.chips}>
            {SCOPES.map(([value, label]) => <Pressable key={value} testID={`food-scope-${value}`} accessibilityRole="button" accessibilityState={{ selected: scope === value }} onPress={() => setScope(value)} style={[styles.chip, { backgroundColor: scope === value ? t.accent : t.elevated }]}><Text style={{ color: scope === value ? t.onAccent : t.text, fontWeight: '700' }}>{label}</Text></Pressable>)}
          </View>
        </View>
        {catalog === 'loading' ? <View style={styles.center}><ActivityIndicator color={t.accent} /><Text style={[styles.hint, { color: t.secondary }]}>Preparing the USDA food database…</Text></View>
          : catalog === 'error' ? <View style={styles.center}><Text style={[styles.hint, { color: t.secondary }]}>The USDA food database could not be loaded. Your own foods still work.</Text><PrimaryButton title="Try again" onPress={loadCatalog} /></View>
          : <FlatList testID="food-results" data={list} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.list}
            ListHeaderComponent={showRecents && recents.length ? <Text style={[styles.section, { color: t.secondary }]}>RECENT</Text> : null}
            ListEmptyComponent={online.state === 'loading' || online.state === 'error' ? null : <Text style={[styles.hint, { color: t.secondary }]}>{emptyText}</Text>}
            renderItem={({ item: { item, source, open } }) => <Pressable accessibilityRole="button" accessibilityLabel={`Select ${item.name}`} onPress={open}><Card style={styles.row}><View style={{ flex: 1 }}><Text style={[styles.name, { color: t.text }]} numberOfLines={2}>{item.name}</Text><Text style={[styles.sub, { color: t.secondary }]} numberOfLines={1}>{source === 'custom' ? 'My food · ' : item.brand ? `${item.brand} · ` : ''}{item.servingLabel}</Text></View><Text style={[styles.kcal, { color: t.text }]}>{formatKcal(item.calories)}<Text style={[styles.sub, { color: t.secondary }]}> kcal</Text></Text></Card></Pressable>}
            ListFooterComponent={<View style={{ marginTop: 8, gap: 10 }}>
              {scope === 'branded' && online.state === 'loading' && <View style={styles.center}><ActivityIndicator color={t.accent} /><Text style={[styles.sub, { color: t.secondary }]}>Searching US brands…</Text></View>}
              {scope === 'branded' && online.state === 'error' && <><Text testID="brand-search-error" style={[styles.hint, { color: t.secondary, padding: 8 }]}>{online.message}</Text><PrimaryButton testID="brand-search-retry" kind="secondary" title="Try again" onPress={() => setAttempt(value => value + 1)} /></>}
              {scope === 'all' && normalizeBrandQuery(query) && <PrimaryButton testID="search-brands" kind="secondary" title="Search US brands" onPress={() => setScope('branded')} />}
              <PrimaryButton testID="create-custom-food" kind="secondary" title="Create custom food" onPress={() => setMode('create')} />
              {scope === 'branded' && <Text style={[styles.sub, { color: t.secondary, textAlign: 'center' }]}>Brand data: USDA FoodData Central. Check the label if it matters.</Text>}
            </View>} />}
      </>}
      {mode === 'log' && food && <LogPanel food={food} goals={goals} day={day} friends={friends} target={target} setTarget={setTarget} meal={meal} setMeal={setMeal} saving={saving} onRemoveFood={async () => { await archiveFood(food.id); refresh(); void syncNow().catch(console.warn); setMode('search'); }}
        onLog={async (quantity, confidence, share) => { setSaving(true); try { await logSharedFood({ food, quantity, meal, confidence, day }, target, share); done(); } catch (error) { Alert.alert('Could not log food', error instanceof Error ? error.message : String(error)); setSaving(false); } }} />}
      {mode === 'create' && <CreateForm initialName={query} onCreated={created => { refresh(); void syncNow().catch(console.warn); pick(created); }} />}
    </KeyboardAvoidingView>
  </Screen>;
}

function LogPanel({ food, goals, day, friends, target, setTarget, meal, setMeal, saving, onLog, onRemoveFood }: { food: Food; goals?: Micros; day: string; friends: Friend[]; target: LogTarget; setTarget: (target: LogTarget) => void; meal: Meal; setMeal: (meal: Meal) => void; saving: boolean; onLog: (quantity: number, confidence: Confidence, share: number) => void; onRemoveFood: () => void }) {
  const t = useTheme();
  const canGrams = !!food.servingGrams;
  const [unit, setUnit] = useState<QuantityUnit>('servings');
  const [raw, setRaw] = useState('1');
  const [confidence, setConfidence] = useState<Confidence>('high');
  const servings = quantityToServings(raw, unit, food.servingGrams);
  const [rawShare, setRawShare] = useState('50');
  const friend = target.kind === 'me' ? null : friends.find(item => item.id === target.friendId) ?? null;
  const share = parseShare(rawShare);
  const parts = target.kind === 'split' && servings !== null && share !== null ? splitQuantity(servings, share) : null;
  /** The card shows one person's nutrition: the user's part of a split, otherwise the whole amount. */
  const shown = target.kind === 'split' ? parts?.mine ?? null : servings;
  const preview = useMemo(() => (shown === null ? null : scaleMacros(food, shown)), [food, shown]);
  const micros = useMemo(() => totalMicros(shown === null ? [] : [{ micros: scaleMicros(food.micros, shown) }]), [food, shown]);
  // What the friend already has for this meal, so it is not logged twice.
  const [already, setAlready] = useState<string[]>([]);
  const friendId = friend?.id;
  useEffect(() => {
    if (!friendId) { setAlready([]); return; }
    let cancelled = false;
    listFriendFoodLog(friendId, day).then(items => { if (!cancelled) setAlready(items.filter(item => item.meal === meal).map(item => item.foodName)); }).catch(console.warn);
    return () => { cancelled = true; };
  }, [friendId, day, meal]);
  const targets: { key: string; label: string; value: LogTarget }[] = [{ key: 'me', label: 'Me', value: { kind: 'me' } }, ...friends.flatMap(item => [
    { key: `friend-${item.id}`, label: item.name, value: { kind: 'friend' as const, friendId: item.id } },
    { key: `split-${item.id}`, label: `Split with ${item.name}`, value: { kind: 'split' as const, friendId: item.id } },
  ])];
  const ready = servings !== null && (target.kind === 'me' || (friend !== null && (target.kind === 'friend' || parts !== null)));
  const switchUnit = (next: QuantityUnit) => {
    if (next === unit) return;
    const current = quantityToServings(raw, unit, food.servingGrams);
    setUnit(next);
    if (current !== null) setRaw(String(next === 'grams' ? Math.round(current * (food.servingGrams ?? 0) * 10) / 10 : Math.round(current * 100) / 100));
  };
  const confirmRemove = () => Alert.alert('Delete this food?', 'It will no longer appear in search. Entries you already logged are kept.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete food', style: 'destructive', onPress: onRemoveFood }]);
  return <><ScrollView testID="log-food-scroll" style={{ flex: 1 }} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
    <Text testID="log-food-name" style={[styles.foodTitle, { color: t.text }]}>{food.name}</Text>
    {food.brand && <Text testID="log-food-brand" style={[styles.sub, { color: t.secondary }]}>{food.brand}</Text>}
    <Text style={[styles.sub, { color: t.secondary }]}>1 serving = {food.servingLabel} · {formatKcal(food.calories)} kcal</Text>
    {friends.length > 0 && <>
      <Text style={[styles.label, { color: t.secondary }]}>WHO’S THIS FOR?</Text>
      <View style={styles.chips}>{targets.map(({ key, label, value }) => { const selected = value.kind === target.kind && (value.kind === 'me' || (target.kind !== 'me' && value.friendId === target.friendId)); return <Pressable key={key} testID={`food-for-${key}`} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setTarget(value)} style={[styles.chip, { backgroundColor: selected ? t.accent : t.elevated }]}><Text numberOfLines={1} style={{ color: selected ? t.onAccent : t.text, fontWeight: '700' }}>{label}</Text></Pressable>; })}</View>
      {friend && already.length > 0 && <Text testID="friend-already-logged" style={[styles.sub, { color: t.secondary }]}>{friend.name} already has for {MEAL_LABELS[meal].toLowerCase()}: {already.join(', ')}</Text>}
    </>}
    {canGrams && <View style={styles.chips}>{(['servings', 'grams'] as const).map(value => <Pressable key={value} testID={`food-unit-${value}`} accessibilityRole="button" accessibilityState={{ selected: unit === value }} onPress={() => switchUnit(value)} style={[styles.chip, { backgroundColor: unit === value ? t.accent : t.elevated }]}><Text style={{ color: unit === value ? t.onAccent : t.text, fontWeight: '700' }}>{value === 'servings' ? 'Servings' : 'Grams'}</Text></Pressable>)}</View>}
    <Text style={[styles.label, { color: t.secondary }]}>{target.kind === 'split' ? 'TOTAL ' : ''}{unit === 'grams' ? 'AMOUNT (G)' : 'NUMBER OF SERVINGS'}</Text>
    <TextInput testID="food-quantity" accessibilityLabel="Amount" value={raw} onChangeText={setRaw} keyboardType="decimal-pad" selectTextOnFocus style={[styles.input, { color: t.text, backgroundColor: t.input }]} />
    {servings === null && <Text style={{ color: t.danger }}>Enter an amount greater than zero.</Text>}
    {target.kind === 'split' && friend && <>
      <Text style={[styles.label, { color: t.secondary }]}>YOUR SHARE (%)</Text>
      <TextInput testID="food-share" accessibilityLabel="Your share in percent" value={rawShare} onChangeText={setRawShare} keyboardType="number-pad" selectTextOnFocus style={[styles.input, { color: t.text, backgroundColor: t.input }]} />
      {share === null ? <Text style={{ color: t.danger }}>Enter a share from 1 to 99.</Text>
        : parts && <Text testID="food-split-summary" style={[styles.sub, { color: t.secondary }]}>You {formatKcal(scaleMacros(food, parts.mine).calories)} kcal · {friend.name} {formatKcal(scaleMacros(food, parts.theirs).calories)} kcal</Text>}
    </>}
    <Text style={[styles.label, { color: t.secondary }]}>MEAL</Text>
    <View style={styles.chips}>{MEALS.map(value => <Pressable key={value} testID={`food-meal-${value}`} accessibilityRole="button" accessibilityState={{ selected: meal === value }} onPress={() => setMeal(value)} style={[styles.chip, { backgroundColor: meal === value ? t.accent : t.elevated }]}><Text style={{ color: meal === value ? t.onAccent : t.text, fontWeight: '700' }}>{MEAL_LABELS[value]}</Text></Pressable>)}</View>
    <Text style={[styles.label, { color: t.secondary }]}>CALORIE CONFIDENCE</Text>
    <View style={styles.chips}>{CONFIDENCES.map(value => { const selected = confidence === value; return <Pressable key={value} testID={`food-confidence-${value}`} accessibilityRole="button" accessibilityLabel={`${CONFIDENCE_LABELS[value]} confidence`} accessibilityHint={CONFIDENCE_HINTS[value]} accessibilityState={{ selected }} onPress={() => setConfidence(value)} style={[styles.chip, styles.confidence, { backgroundColor: selected ? t.accent : t.elevated }]}><ConfidenceIcon level={value} color={selected ? t.onAccent : t.text} /><Text style={{ color: selected ? t.onAccent : t.text, fontWeight: '700' }}>{CONFIDENCE_LABELS[value]}</Text></Pressable>; })}</View>
    <Text testID="food-confidence-hint" style={[styles.sub, { color: t.secondary }]}>{CONFIDENCE_HINTS[confidence]}</Text>
    <Card>
      {friend && <Text style={[styles.sub, { color: t.secondary, marginBottom: 4 }]}>{target.kind === 'split' ? 'Your part' : `For ${friend.name}`}</Text>}
      <Text testID="log-food-calories" style={[styles.kcal, { color: t.text, fontSize: 28 }]}>{preview ? formatKcal(preview.calories) : '–'}<Text style={[styles.sub, { color: t.secondary }]}> kcal</Text></Text>
      <Text style={[styles.sub, { color: t.secondary, marginTop: 4 }]}>{preview ? `Protein ${formatMacro(preview.proteinG)} g · Carbs ${formatMacro(preview.carbsG)} g · Fat ${formatMacro(preview.fatG)} g` : 'Nutrition appears once the amount is valid.'}</Text>
    </Card>
    {shown !== null && <Micronutrients idPrefix="log-food-micros" totals={micros} goals={target.kind === 'friend' ? undefined : goals} />}
    {food.source === 'custom' && <PrimaryButton testID="delete-custom-food" kind="danger" title="Delete this food" onPress={confirmRemove} />}
  </ScrollView>
  <View style={styles.footer}>
    <PrimaryButton testID="log-food" title={saving ? 'Logging…' : friend ? (target.kind === 'split' ? 'Log for both' : `Log for ${friend.name}`) : 'Log food'} disabled={!ready || saving} onPress={() => ready && servings !== null && onLog(servings, confidence, share ?? 50)} />
  </View></>;
}

function CreateForm({ initialName, onCreated }: { initialName: string; onCreated: (food: Food) => void }) {
  const t = useTheme();
  const [form, setForm] = useState({ name: initialName.trim(), serving: '1 serving', grams: '', calories: '', protein: '', carbs: '', fat: '' });
  const [micros, setMicros] = useState<Partial<Record<MicroKey, string>>>({}); const [showMicros, setShowMicros] = useState(false);
  const [error, setError] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof form) => (value: string) => { setError(null); setForm(current => ({ ...current, [key]: value })); };
  const save = async () => {
    setSaving(true); setError(null);
    try {
      const grams = form.grams.trim() === '' ? null : parseNumberField(form.grams);
      const typed: Micros = {};
      for (const { key } of MICRONUTRIENTS) { const value = parseOptionalField(micros[key] ?? ''); if (value !== undefined) typed[key] = value; }
      onCreated(await createCustomFood({ name: form.name, servingLabel: form.serving, servingGrams: grams, calories: parseNumberField(form.calories), proteinG: parseNumberField(form.protein), carbsG: parseNumberField(form.carbs), fatG: parseNumberField(form.fat), micros: typed }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setSaving(false); }
  };
  const field = (label: string, key: keyof typeof form, testID: string, opts: { numeric?: boolean; placeholder?: string } = {}) => <View style={{ flex: 1 }}>
    <Text style={[styles.label, { color: t.secondary }]}>{label}</Text>
    <TextInput testID={testID} accessibilityLabel={label} value={form[key]} onChangeText={set(key)} placeholder={opts.placeholder} placeholderTextColor={t.secondary} keyboardType={opts.numeric ? 'decimal-pad' : 'default'} style={[styles.input, { color: t.text, backgroundColor: t.input }]} />
  </View>;
  return <><ScrollView testID="custom-food-form" style={{ flex: 1 }} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
    {field('NAME', 'name', 'custom-food-name', { placeholder: 'e.g. Protein bar' })}
    {field('ONE SERVING IS', 'serving', 'custom-food-serving', { placeholder: 'e.g. 1 bar or 1 cup' })}
    {field('SERVING WEIGHT IN GRAMS (OPTIONAL)', 'grams', 'custom-food-grams', { numeric: true, placeholder: 'Lets you log by weight' })}
    <Text style={[styles.section, { color: t.secondary }]}>NUTRITION PER SERVING</Text>
    {field('CALORIES', 'calories', 'custom-food-calories', { numeric: true, placeholder: '0' })}
    <View style={styles.chips}>{field('PROTEIN (G)', 'protein', 'custom-food-protein', { numeric: true, placeholder: '0' })}{field('CARBS (G)', 'carbs', 'custom-food-carbs', { numeric: true, placeholder: '0' })}{field('FAT (G)', 'fat', 'custom-food-fat', { numeric: true, placeholder: '0' })}</View>
    <Pressable testID="custom-food-micros-toggle" accessibilityRole="button" accessibilityLabel="Vitamins and minerals, optional" accessibilityState={{ expanded: showMicros }} onPress={() => setShowMicros(value => !value)} style={styles.toggle}>
      <Text style={{ color: t.text, flex: 1, fontSize: 16, fontWeight: '700' }}>Vitamins and minerals (optional)</Text>
      <Ionicons name={showMicros ? 'chevron-up' : 'chevron-down'} size={22} color={t.secondary} />
    </Pressable>
    {showMicros && <>
      <Text style={[styles.sub, { color: t.secondary }]}>Leave a field empty if the label does not list it. Empty means unknown, not zero.</Text>
      {(Object.keys(MICRO_GROUP_LABELS) as MicroGroup[]).map(group => <View key={group} style={{ gap: 10 }}>
        <Text style={[styles.section, { color: t.secondary }]}>{MICRO_GROUP_LABELS[group].toUpperCase()}</Text>
        {MICRONUTRIENTS.filter(nutrient => nutrient.group === group).map(({ key, label, unit }) => <View key={key} style={styles.microField}>
          <Text style={{ color: t.text, flex: 1, fontSize: 16 }}>{label} ({unit})</Text>
          <TextInput testID={`custom-food-${key}`} accessibilityLabel={`${label} in ${unit}`} value={micros[key] ?? ''} onChangeText={value => { setError(null); setMicros(current => ({ ...current, [key]: value })); }} keyboardType="decimal-pad" style={[styles.input, { width: 120, textAlign: 'right', color: t.text, backgroundColor: t.input }]} />
        </View>)}
      </View>)}
    </>}
  </ScrollView>
  <View style={styles.footer}>
    {error && <Text testID="custom-food-error" style={{ color: t.danger }}>{error}</Text>}
    <PrimaryButton testID="save-custom-food" title={saving ? 'Saving…' : 'Save and continue'} disabled={saving} onPress={save} />
  </View></>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 4 },
  headerButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '800' },
  searchBlock: { paddingHorizontal: 20, gap: 10 },
  input: { minHeight: 52, borderRadius: 14, paddingHorizontal: 14, fontSize: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  confidence: { flexDirection: 'row', gap: 8 },
  list: { padding: 20, paddingBottom: 60, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  name: { fontSize: 16, fontWeight: '700' },
  sub: { fontSize: 13, lineHeight: 18 },
  kcal: { fontSize: 17, fontWeight: '800' },
  section: { fontSize: 12, fontWeight: '900', letterSpacing: 1.2, marginTop: 6, marginBottom: 2 },
  label: { fontSize: 12, fontWeight: '800', letterSpacing: 1, marginBottom: 6, marginTop: 4 },
  hint: { fontSize: 15, lineHeight: 21, textAlign: 'center', padding: 24 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 30, gap: 12 },
  toggle: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  microField: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  form: { padding: 20, paddingBottom: 40, gap: 12 },
  /** Pinned below the form so the action stays above the keyboard. */
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24, gap: 8 },
  foodTitle: { ...display(24) },
});
