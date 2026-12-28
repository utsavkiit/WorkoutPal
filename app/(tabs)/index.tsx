import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { HomeWeeklyStrip } from '../../src/components/HomeWeeklyStrip';
import { HomeWorkoutAction } from '../../src/components/HomeWorkoutAction';
import { NextMobility } from '../../src/components/NextMobility';
import { Text } from '../../src/components/Text';
import { TodayFood } from '../../src/components/TodayFood';
import { Card, IconButton, ListRow, Screen, ScreenTitle } from '../../src/components/ui';
import { useApp } from '../../src/context/AppContext';
import { getTrainingProgress, listRecentHistory } from '../../src/data/database';
import { isFirstUseHome } from '../../src/feed/home';
import { useLatestInsight } from '../../src/feed/useLatestInsight';
import { useTheme } from '../../src/theme';

/** Today answers two questions: what am I training, and what have I eaten. */
export default function TodayScreen() {
  const t = useTheme(); const router = useRouter(); const { revision, session, syncNow } = useApp();
  const insight = useLatestInsight();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => { setRefreshing(true); try { if (session) await syncNow(); } finally { setRefreshing(false); } };
  const [recentCount, setRecentCount] = useState<number | null>(null);
  const [hasPlan, setHasPlan] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    listRecentHistory(1).then((items) => { if (alive) setRecentCount(items.length); }).catch((error: unknown) => console.warn('[today] recent workouts failed:', error));
    getTrainingProgress().then((progress) => { if (alive) setHasPlan(!!progress); }).catch((error: unknown) => { console.warn('[today] plan lookup failed:', error); if (alive) setHasPlan(null); });
    return () => { alive = false; };
  }, [revision]);
  const firstUse = recentCount !== null && isFirstUseHome({ feedCount: insight ? 1 : 0, recentCount, hasPlan });
  return <Screen>
    <ScrollView testID="today-scroll" contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.accent} />}>
      <ScreenTitle testID="screen-today-title" title={new Date().toLocaleDateString(undefined, { weekday: 'long' })} right={<IconButton testID="open-settings" icon="options-outline" label="Settings" onPress={() => router.push('/settings')} />} />
      <HomeWorkoutAction />
      <NextMobility />
      {firstUse
        ? <Card style={styles.welcome}><Text style={[styles.welcomeTitle, { color: t.text }]}>Welcome to WorkoutPal</Text><Text style={[styles.welcomeBody, { color: t.secondary }]}>Start your first workout above, or plan a week in Train. Each planned day you finish loads a plate on your bar.</Text></Card>
        : <HomeWeeklyStrip />}
      <TodayFood />
      {insight && !insight.seen && <Card style={styles.insight}><ListRow first testID="today-insight" title={insight.headline} detail="New insight" label={`New insight: ${insight.headline}`} onPress={() => router.push('/insights')} /></Card>}
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  welcome: { gap: 6 },
  welcomeTitle: { fontSize: 19, fontWeight: '700' },
  welcomeBody: { fontSize: 15, lineHeight: 21 },
  insight: { paddingVertical: 0 },
});
