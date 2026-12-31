import React, { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { display } from '../typography';
import { Text } from './Text';

export function Screen({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  const t = useTheme(); return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: t.background }, style]}>{children}</SafeAreaView>;
}
// For full-screen modals: SafeAreaView can measure itself while the modal is still sliding in and then keep a zero top inset.
export function FullScreen({ children }: PropsWithChildren) {
  const t = useTheme(); const { top } = useSafeAreaInsets();
  return <View style={[styles.screen, { backgroundColor: t.background, paddingTop: top }]}>{children}</View>;
}
export function Card({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  const t = useTheme(); return <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.surface }, style]}>{children}</View>;
}
/** The one title at the top of a screen, with room for a control on the right. */
export function ScreenTitle({ title, testID, right, style }: { title: string; testID?: string; right?: ReactNode; style?: TextStyle }) {
  const t = useTheme();
  return <View style={styles.titleRow}><Text testID={testID} accessibilityRole="header" style={[styles.title, { color: t.text }, style]}>{title}</Text>{right}</View>;
}
export function IconButton({ icon, label, onPress, testID }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.iconButton, { backgroundColor: t.elevated, opacity: pressed ? .7 : 1 }]}><Ionicons name={icon} size={22} color={t.text} /></Pressable>;
}
/** A row that opens something. Stack several in one Card with `padding: 0`. */
export function ListRow({ title, detail, onPress, testID, label, first }: { title: string; detail?: string; onPress: () => void; testID?: string; label?: string; first?: boolean }) {
  const t = useTheme();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label ?? title} onPress={onPress} style={({ pressed }) => [styles.row, { borderTopColor: t.border, borderTopWidth: first ? 0 : StyleSheet.hairlineWidth, opacity: pressed ? .6 : 1 }]}>
    <View style={{ flex: 1 }}><Text style={[styles.rowTitle, { color: t.text }]}>{title}</Text>{detail ? <Text numberOfLines={2} style={[styles.rowDetail, { color: t.secondary }]}>{detail}</Text> : null}</View>
    <Ionicons name="chevron-forward" size={20} color={t.secondary} />
  </Pressable>;
}
export function PrimaryButton({ title, onPress, disabled, kind='primary', testID }: { title: string; onPress: () => void; disabled?: boolean; kind?: 'primary'|'secondary'|'danger'; testID?: string }) {
  const t = useTheme(); const backgroundColor = kind === 'primary' ? t.accent : kind === 'danger' ? `${t.danger}1F` : t.elevated; const color = kind === 'primary' ? t.onAccent : kind === 'danger' ? t.danger : t.text;
  return <Pressable accessibilityRole="button" testID={testID} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, { backgroundColor, opacity: disabled ? .45 : pressed ? .75 : 1 }]}><Text style={[styles.buttonText, { color }]}>{title}</Text></Pressable>;
}
export function EmptyState({ icon, title, body }: { icon: string; title: string; body: string }) {
  const t=useTheme(); return <View style={styles.empty}><Text style={styles.emptyIcon}>{icon}</Text><Text style={[styles.emptyTitle,{color:t.text}]}>{title}</Text><Text style={[styles.emptyBody,{color:t.secondary}]}>{body}</Text></View>;
}
export function Loading() { const t=useTheme(); return <View style={[styles.loading,{backgroundColor:t.background}]}><ActivityIndicator size="large" color={t.accent}/></View>; }

const styles=StyleSheet.create({ screen:{flex:1}, card:{borderWidth:1,borderRadius:22,padding:18}, titleRow:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12}, title:{...display(32),flexShrink:1}, iconButton:{width:44,height:44,borderRadius:14,alignItems:'center',justifyContent:'center'}, row:{minHeight:64,paddingVertical:12,flexDirection:'row',alignItems:'center',gap:12}, rowTitle:{fontSize:17,fontWeight:'600'}, rowDetail:{fontSize:15,lineHeight:20,marginTop:2}, button:{minHeight:52,borderRadius:16,alignItems:'center',justifyContent:'center',paddingHorizontal:18}, buttonText:{fontSize:17,fontWeight:'600'}, empty:{alignItems:'center',justifyContent:'center',padding:36,gap:8},emptyIcon:{fontSize:38},emptyTitle:{fontSize:20,fontWeight:'800'},emptyBody:{fontSize:15,textAlign:'center',lineHeight:21},loading:{flex:1,alignItems:'center',justifyContent:'center'} });
