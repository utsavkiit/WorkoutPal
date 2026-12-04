import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme';

export function SegmentedControl<T extends string>({ options, value, onChange, label, testIDPrefix }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; testIDPrefix?: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.row, { backgroundColor: t.elevated }]}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} testID={testIDPrefix ? `${testIDPrefix}-${o.value}` : undefined} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={o.label} onPress={() => onChange(o.value)}
            style={[styles.seg, on && { backgroundColor: t.surface, shadowColor: t.shadow, shadowOpacity: 0.12, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } }]}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: on ? t.text : t.secondary, fontWeight: on ? '800' : '600', fontSize: 14 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', borderRadius: 12, padding: 3 }, seg: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 } });
