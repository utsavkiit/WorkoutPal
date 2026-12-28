import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../theme";
import { Text, TextInput } from "./Text";

/** A number to type, or to change with minus and plus, with its recommended range below. */
export function Stepper({ label, lessLabel, moreLabel, value, hint, disabled, keyboardType, onChangeText, onBlur, onStep }: {
  label: string;
  lessLabel: string;
  moreLabel: string;
  value: string;
  hint: string;
  disabled: boolean;
  keyboardType: "decimal-pad" | "number-pad";
  onChangeText: (value: string) => void;
  onBlur: () => void;
  onStep: (direction: -1 | 1) => void;
}) {
  const t = useTheme();
  const button = (direction: -1 | 1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction < 0 ? lessLabel : moreLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onStep(direction)}
      style={({ pressed }) => [styles.button, { opacity: pressed ? 0.5 : 1 }]}
    >
      <Ionicons name={direction < 0 ? "remove" : "add"} size={20} color={t.text} />
    </Pressable>
  );
  return (
    <View style={styles.wrap}>
      <View style={[styles.box, { backgroundColor: t.input }]}>
        {button(-1)}
        <TextInput
          accessibilityLabel={label}
          editable={!disabled}
          selectTextOnFocus
          keyboardType={keyboardType}
          value={value}
          onChangeText={onChangeText}
          onBlur={onBlur}
          placeholder="0"
          placeholderTextColor={t.secondary}
          style={[styles.input, { color: t.text }]}
        />
        {button(1)}
      </View>
      <Text accessibilityLabel={`${label} range ${hint}`} numberOfLines={1} style={[styles.hint, { color: t.secondary }]}>
        {hint}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, minWidth: 0 },
  box: { height: 46, borderRadius: 12, flexDirection: "row", alignItems: "center" },
  button: { width: 40, height: 46, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, minWidth: 0, height: 46, padding: 0, textAlign: "center", fontSize: 17, fontWeight: "700" },
  hint: { marginTop: 4, textAlign: "center", fontSize: 12, fontWeight: "500" },
});
