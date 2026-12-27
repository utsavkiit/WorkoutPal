import React, { useEffect, useRef, useState } from 'react';
import { display } from '../../src/typography';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CalorieGoal } from '../../src/components/CalorieGoal';
import { ConfidenceIcon } from '../../src/components/ConfidenceIcon';
import { MacroRow } from '../../src/components/MacroRow';
import { Micronutrients } from '../../src/components/Micronutrients';
import { Text } from '../../src/components/Text';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, PrimaryButton, Screen, ScreenTitle } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { deleteFoodEntry, deleteFriendFoodEntry, getNutritionGoals, listFoodLog, listFriendFoodLog, listFriends, rateFoodEntry, undoDeleteFoodEntry } from '../../src/data/database';
import { CONFIDENCES, CONFIDENCE_LABELS, Confidence, FoodLogEntry, MEALS, MEAL_LABELS, Meal, dayLabel, defaultMeal, formatKcal, formatMacro, formatQuantity, localDayKey, shiftDay, totalMacros } from '../../src/nutrition/food';
import { NutritionGoals } from '../../src/nutrition/goals';
import { FRIEND_LOG_DAYS, Friend } from '../../src/nutrition/sharing';
import { refreshFriends } from '../../src/data/sync';
import { totalMicros } from '../../src/nutrition/micros';
import { useTheme } from '../../src/theme';

export default function FoodScreen() {
  const t = useTheme(); const router = useRouter(); const { revision, refresh, syncNow, session } = useApp();
  const [day, setDay] = useState(localDayKey());
  const [entries, setEntries] = useState<FoodLogEntry[]>([]);
  const [goals, setGoals] = useState<NutritionGoals | null>(null);
  const [undo, setUndo] = useState<FoodLogEntry | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]); const [friendId, setFriendId] = useState<string | null>(null);
  /** Whose day is shown. Null is the user's own, also after a friend disconnects. */
  const friend = friends.find(item => item.id === friendId) ?? null;
  const viewing = friend?.id ?? null;
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const today = localDayKey();

  useEffect(() => {
    let cancelled = false;
    Promise.all([viewing ? listFriendFoodLog(viewing, day) : listFoodLog(day), viewing ? null : getNutritionGoals(day)]).then(([items, next]) => { if (!cancelled) { setEntries(items); setGoals(next); } }).catch(console.warn);
    return () => { cancelled = true; };
  }, [day, revision, viewing]);
  useEffect(() => { let cancelled = false; listFriends().then(items => { if (!cancelled) setFriends(items); }).catch(console.warn); return () => { cancelled = true; }; }, [revision, session]);
  // Fetch the friend's latest meals when their day is opened; the saved copy shows meanwhile.
  useEffect(() => { if (viewing && session) refreshFriends(session).then(refresh).catch(error => console.warn('[food] friend refresh failed:', error)); }, [viewing, session, refresh]);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const remove = async (entry: FoodLogEntry) => {
    await deleteFoodEntry(entry.id); refresh(); void syncNow().catch(console.warn); setUndo(entry);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
  };
  const removeForFriend = (entry: FoodLogEntry) => Alert.alert('Remove this food?', `It will be removed from ${friend?.name ?? 'your friend'}’s log.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => { void deleteFriendFoodEntry(entry.id).then(() => { refresh(); return syncNow(); }).catch(console.warn); } }]);
  const show = (id: string | null) => { setEntries([]); setGoals(null); setFriendId(id); const oldest = shiftDay(today, -FRIEND_LOG_DAYS); if (id && day < oldest) setDay(oldest); };
  const oldestReached = !!friend && day <= shiftDay(today, -FRIEND_LOG_DAYS);
  const restore = async () => { if (!undo) return; const id = undo.id; setUndo(null); await undoDeleteFoodEntry(id); refresh(); void syncNow().catch(console.warn); };
  const rate = async (entry: FoodLogEntry, level: Confidence) => { await rateFoodEntry(entry.id, level); refresh(); void syncNow().catch(console.warn); };
  const chooseConfidence = (entry: FoodLogEntry) => Alert.alert('How sure are you of the calories?', entry.foodName, [...CONFIDENCES.map(level => ({ text: CONFIDENCE_LABELS[level], onPress: () => { void rate(entry, level).catch(console.warn); } })), { text: 'Cancel', style: 'cancel' as const }]);
  const add = (meal: Meal) => router.push({ pathname: '/food/add', params: { day, meal, ...(friend ? { friend: friend.id } : {}) } });

  const total = totalMacros(entries);
  return <Screen>
    <ScrollView testID="food-scroll" contentContainerStyle={styles.content}>
      <ScreenTitle testID="screen-food-title" title="Food" />
      {friends.length > 0 && <View style={styles.people}>{[null, ...friends].map(person => { const selected = viewing === (person?.id ?? null); return <Pressable key={person?.id ?? 'me'} testID={person ? `food-person-${person.id}` : 'food-person-me'} accessibilityRole="button" accessibilityLabel={person ? `Show ${person.name}’s food` : 'Show my food'} accessibilityState={{ selected }} onPress={() => show(person?.id ?? null)} style={[styles.person, { backgroundColor: selected ? t.accent : t.elevated }]}><Text numberOfLines={1} style={{ color: selected ? t.onAccent : t.text, fontWeight: '700' }}>{person?.name ?? 'Me'}</Text></Pressable>; })}</View>}
      <View style={styles.dayRow}>
        <Pressable testID="food-prev-day" accessibilityRole="button" accessibilityLabel="Previous day" disabled={oldestReached} accessibilityState={{ disabled: oldestReached }} onPress={() => setDay(shiftDay(day, -1))} style={[styles.dayButton, { backgroundColor: t.elevated, opacity: oldestReached ? .4 : 1 }]}><Ionicons name="chevron-back" size={24} color={t.text} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={day === today ? 'Today' : 'Jump to today'} onPress={() => setDay(today)} style={styles.dayLabelButton}><Text testID="food-day-label" style={[styles.dayLabel, { color: t.text }]}>{dayLabel(day, today)}</Text></Pressable>
        <Pressable testID="food-next-day" accessibilityRole="button" accessibilityLabel="Next day" onPress={() => setDay(shiftDay(day, 1))} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="chevron-forward" size={24} color={t.text} /></Pressable>
      </View>
      <Card>
        <Text testID="food-total-calories" style={[styles.kcal, { color: t.text }]}>{formatKcal(total.calories)}<Text style={[styles.kcalUnit, { color: t.secondary }]}> kcal</Text></Text>
        {goals?.calories != null && <View style={styles.goal}><CalorieGoal idPrefix="food" calories={total.calories} goal={goals.calories} /></View>}
        <View style={styles.macros}><MacroRow idPrefix="food-total-" total={total} goals={goals} /></View>
      </Card>
      {entries.length > 0 && <Micronutrients idPrefix="food-micros" totals={totalMicros(entries)} entries={entries} goals={goals?.micros} />}
      <PrimaryButton testID="add-food" title={friend ? `Add food for ${friend.name}` : 'Add food'} onPress={() => add(defaultMeal())} />
      {MEALS.map(meal => {
        const items = entries.filter(e => e.meal === meal); const sub = totalMacros(items);
        return <View key={meal} style={styles.meal}>
          <View style={styles.mealHeader}>
            <View style={{ flex: 1 }}><Text style={[styles.mealTitle, { color: t.text }]}>{MEAL_LABELS[meal]}</Text><Text style={[styles.mealSub, { color: t.secondary }]}>{items.length ? `${formatKcal(sub.calories)} kcal` : 'Nothing logged'}</Text></View>
            <Pressable testID={`add-food-${meal}`} accessibilityRole="button" accessibilityLabel={`Add food to ${MEAL_LABELS[meal]}`} onPress={() => add(meal)} style={[styles.dayButton, { backgroundColor: t.elevated }]}><Ionicons name="add" size={26} color={t.text} /></Pressable>
          </View>
          {items.map(entry => <Card key={entry.id} style={styles.entry}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.entryName, { color: t.text }]} numberOfLines={2}>{entry.foodName}</Text>
              <Text style={[styles.entrySub, { color: t.secondary }]} numberOfLines={2}>{formatQuantity(entry.quantity)} × {entry.servingLabel}</Text>
              <Text style={[styles.entrySub, { color: t.secondary }]}>P {formatMacro(entry.proteinG)} · C {formatMacro(entry.carbsG)} · F {formatMacro(entry.fatG)}</Text>
              {entry.addedByName && <Text testID="entry-added-by" style={[styles.entrySub, { color: t.secondary }]}>Added by {friend && entry.addedBy === session?.user.id ? 'you' : entry.addedByName}</Text>}
              {!friend && <Pressable testID={`entry-confidence-${entry.confidence ?? 'unrated'}`} accessibilityRole="button" accessibilityLabel={entry.confidence ? `${CONFIDENCE_LABELS[entry.confidence]} confidence in ${entry.foodName}` : `Rate confidence in ${entry.foodName}`} accessibilityHint="Changes the confidence level" onPress={() => chooseConfidence(entry)} hitSlop={{ top: 6, bottom: 12, left: 12, right: 12 }} style={styles.confidence}>
                <ConfidenceIcon level={entry.confidence} color={t.text} /><Text style={[styles.confidenceText, { color: entry.confidence ? t.text : t.secondary }]}>{entry.confidence ? `${CONFIDENCE_LABELS[entry.confidence]} confidence` : 'Rate confidence'}</Text>
              </Pressable>}
            </View>
            <Text style={[styles.entryKcal, { color: t.text }]}>{formatKcal(entry.calories)}</Text>
            {(!friend || entry.addedBy === session?.user.id) && <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${entry.foodName}`} onPress={() => (friend ? removeForFriend(entry) : remove(entry))} hitSlop={6} style={styles.trash}><Ionicons name="trash-outline" size={22} color={t.danger} /></Pressable>}
          </Card>)}
        </View>;
      })}
    </ScrollView>
    {undo && <View style={[styles.toast, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text style={{ color: t.text, flex: 1 }} numberOfLines={1}>Removed {undo.foodName}</Text>
      <Pressable testID="undo-delete-food" accessibilityRole="button" accessibilityLabel="Undo remove" onPress={restore} style={styles.undo}><Text style={{ color: t.text, fontWeight: '800' }}>Undo</Text></Pressable>
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 140, gap: 14 },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  person: { minHeight: 44, maxWidth: '100%', borderRadius: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayButton: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dayLabelButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { fontSize: 19, fontWeight: '800' },
  kcal: { ...display(44), marginTop: 4 },
  kcalUnit: { fontSize: 18, fontWeight: '700' },
  goal: { marginTop: 10 },
  macros: { marginTop: 14 },
  meal: { gap: 8, marginTop: 6 },
  mealHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mealTitle: { fontSize: 20, fontWeight: '800' },
  mealSub: { fontSize: 13, marginTop: 2 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  entryName: { fontSize: 16, fontWeight: '700' },
  entrySub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  confidence: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 26, marginTop: 4 },
  confidenceText: { fontSize: 13, fontWeight: '700' },
  entryKcal: { fontSize: 18, fontWeight: '800' },
  trash: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 16, borderWidth: 1, borderRadius: 14, paddingLeft: 16, flexDirection: 'row', alignItems: 'center' },
  undo: { minWidth: 72, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
});
