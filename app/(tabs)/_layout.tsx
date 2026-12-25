import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../src/theme';
import { FACES } from '../../src/typography';

type Icon = React.ComponentProps<typeof Ionicons>['name'];
// Settings opens from Today, and Coach reviews open from Progress, so the bar stays at four.
const TABS: readonly { name: string; title: string; testID: string; icon: Icon; active: Icon }[] = [
  { name: 'index', title: 'Today', testID: 'tab-today', icon: 'today-outline', active: 'today' },
  { name: 'train', title: 'Train', testID: 'tab-train', icon: 'barbell-outline', active: 'barbell' },
  { name: 'food', title: 'Food', testID: 'tab-food', icon: 'restaurant-outline', active: 'restaurant' },
  { name: 'progress', title: 'Progress', testID: 'tab-progress', icon: 'stats-chart-outline', active: 'stats-chart' },
];

export default function TabLayout() {
  const t = useTheme();
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: t.text, tabBarInactiveTintColor: t.secondary, tabBarStyle: { backgroundColor: t.tab, borderTopColor: t.border, height: 84, paddingTop: 6 }, tabBarLabelStyle: { fontSize: 12, fontFamily: FACES.semibold } }}>
    {TABS.map(({ name, title, testID, icon, active }) => <Tabs.Screen key={name} name={name} options={{ title, tabBarButtonTestID: testID, tabBarIcon: ({ color, size, focused }) => <Ionicons name={focused ? active : icon} color={color} size={size} /> }} />)}
  </Tabs>;
}
