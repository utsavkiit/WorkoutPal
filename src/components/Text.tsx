// Drop-in replacements for React Native's Text and TextInput that use Archivo.
// Import these instead of the React Native versions.
import React, { createContext, useContext } from 'react';
import { StyleSheet, Text as NativeText, TextInput as NativeTextInput, TextInputProps, TextProps, TextStyle } from 'react-native';
import { faceForWeight } from '../typography';

const InsideText = createContext(false);

function withFace(style: TextProps['style'], nested: boolean): TextStyle {
  const { fontWeight, ...rest } = StyleSheet.flatten(style) ?? {};
  // Nested text without its own weight keeps its parent's face.
  if (rest.fontFamily || (nested && fontWeight === undefined)) return rest;
  return { ...rest, fontFamily: faceForWeight(fontWeight) };
}

export function Text({ style, ...props }: TextProps & { ref?: React.Ref<NativeText> }) {
  const nested = useContext(InsideText);
  const text = <NativeText {...props} style={withFace(style, nested)} />;
  return nested ? text : <InsideText.Provider value>{text}</InsideText.Provider>;
}

export type TextInput = NativeTextInput;
export function TextInput({ style, ...props }: TextInputProps & { ref?: React.Ref<NativeTextInput> }) {
  return <NativeTextInput {...props} style={withFace(style, false)} />;
}
