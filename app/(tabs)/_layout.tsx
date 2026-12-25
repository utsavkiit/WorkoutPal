import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../src/theme';

export default function TabLayout(){const t=useTheme();return <Tabs screenOptions={{headerShown:false,tabBarActiveTintColor:t.accentDark,tabBarInactiveTintColor:t.secondary,tabBarStyle:{backgroundColor:t.tab,borderTopColor:t.border,height:84,paddingTop:6},tabBarLabelStyle:{fontSize:11,fontWeight:'700'}}}>
  <Tabs.Screen name="index" options={{title:'Home',tabBarButtonTestID:'tab-home',tabBarIcon:({color,size})=><Ionicons name="home-outline" color={color} size={size}/>}}/>
  <Tabs.Screen name="routines" options={{title:'Plan',tabBarButtonTestID:'tab-plan',tabBarIcon:({color,size})=><Ionicons name="list-outline" color={color} size={size}/>}}/>
  <Tabs.Screen name="history" options={{title:'History',tabBarButtonTestID:'tab-history',tabBarIcon:({color,size})=><Ionicons name="time-outline" color={color} size={size}/>}}/>
  <Tabs.Screen name="food" options={{title:'Food',tabBarButtonTestID:'tab-food',tabBarIcon:({color,size})=><Ionicons name="nutrition-outline" color={color} size={size}/>}}/>
  {/* Coach stays routable (Settings -> Open Coach) but no longer has a tab. */}
  <Tabs.Screen name="coach" options={{href:null}}/>
  <Tabs.Screen name="settings" options={{title:'Settings',tabBarButtonTestID:'tab-settings',tabBarIcon:({color,size})=><Ionicons name="settings-outline" color={color} size={size}/>}}/>
</Tabs>}
