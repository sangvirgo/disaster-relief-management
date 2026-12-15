import React, { ComponentRef, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { THEME } from '../../constants/theme';
import { notifyInputFocused } from '../../hooks/useKeyboardHeight';

type CompactTextInputProps = Omit<TextInputProps, 'style'> & {
  label: string;
  required?: boolean;
  style?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  outlined?: boolean;
  dense?: boolean;
};

/** A floating label keeps the field name visible without taking a separate row. */
export const CompactTextInput: React.FC<CompactTextInputProps> = ({
  label,
  required = false,
  style,
  containerStyle,
  outlined = true,
  dense = false,
  value,
  defaultValue,
  placeholder,
  placeholderTextColor,
  accessibilityLabel,
  accessibilityHint,
  multiline = false,
  editable = true,
  onFocus,
  onBlur,
  onChangeText,
  ...inputProps
}) => {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const [fieldWidth, setFieldWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const [uncontrolledHasValue, setUncontrolledHasValue] = useState(Boolean(defaultValue));
  const hasValue = value !== undefined ? value.length > 0 : uncontrolledHasValue;
  const labelFloated = focused || hasValue;
  const wrapLabel = fieldWidth > 0 && (label.length + (required ? 2 : 0)) * (dense ? 6 : 7.5) * fontScale + 30 > fieldWidth;

  return (
    <Pressable
      style={[styles.wrapper, containerStyle]}
      onLayout={(event) => setFieldWidth(event.nativeEvent.layout.width)}
      onPress={() => {
        if (editable && !focused) {
          inputRef.current?.focus();
        }
      }}
      accessible={false}
    >
      {wrapLabel ? (
        <Text accessible={false} style={[styles.wrappedLabel, focused && styles.activeLabel]}>
          {label}{required ? <Text style={styles.requiredMark}> *</Text> : null}
        </Text>
      ) : null}
      <TextInput
        ref={inputRef}
        {...inputProps}
        value={value}
        defaultValue={defaultValue}
        editable={editable}
        multiline={multiline}
        style={[
          outlined && styles.outlinedInput,
          outlined && dense && styles.denseOutlinedInput,
          style,
          wrapLabel ? styles.wrappedInput : styles.inputContent,
          multiline && (wrapLabel ? styles.wrappedMultiline : styles.multilineContent),
          focused && outlined && styles.focusedInput,
          !editable && styles.disabledInput,
        ]}
        placeholder={labelFloated || wrapLabel ? placeholder : undefined}
        placeholderTextColor={placeholderTextColor ?? THEME.colors.text.muted}
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={accessibilityHint ?? (required ? 'Trường bắt buộc.' : undefined)}
        onFocus={(event) => {
          setFocused(true);
          notifyInputFocused();
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        onChangeText={(nextValue) => {
          if (value === undefined) setUncontrolledHasValue(nextValue.length > 0);
          onChangeText?.(nextValue);
        }}
      />
      {!wrapLabel && <Text
        accessible={false}
        pointerEvents="none"
        numberOfLines={1}
        style={[
          styles.label,
          dense && styles.denseLabel,
          labelFloated ? styles.floatedLabel : styles.restingLabel,
          dense && (labelFloated ? styles.denseFloatedLabel : styles.denseRestingLabel),
          multiline && !labelFloated && styles.restingMultilineLabel,
          focused && styles.activeLabel,
          !editable && styles.disabledLabel,
        ]}
      >
        {label}{required ? <Text style={styles.requiredMark}> *</Text> : null}
      </Text>}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
    minWidth: 0,
  },
  outlinedInput: {
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    minHeight: 48,
    fontSize: 14,
    color: THEME.colors.text.primary,
  },
  denseOutlinedInput: {
    paddingHorizontal: 8,
    minHeight: 42,
    borderRadius: 10,
  },
  inputContent: {
    paddingTop: 20,
    paddingBottom: 6,
  },
  wrappedLabel: { fontSize: 12, fontWeight: '600', color: THEME.colors.text.secondary, marginBottom: 4 },
  wrappedInput: { paddingTop: 8, paddingBottom: 8 },
  wrappedMultiline: { textAlignVertical: 'top' },
  multilineContent: {
    paddingTop: 26,
    textAlignVertical: 'top',
  },
  focusedInput: {
    borderColor: THEME.colors.primary.main,
    borderWidth: 1.5,
  },
  disabledInput: {
    opacity: 0.7,
  },
  label: {
    position: 'absolute',
    left: 14,
    right: 14,
  },
  denseLabel: {
    left: 8,
    right: 8,
  },
  restingLabel: {
    top: 14,
    color: THEME.colors.text.muted,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  restingMultilineLabel: {
    top: 13,
  },
  denseRestingLabel: {
    fontSize: 10,
  },
  floatedLabel: {
    top: 5,
    color: THEME.colors.text.secondary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
  },
  denseFloatedLabel: {
    fontSize: 9,
  },
  activeLabel: {
    color: THEME.colors.primary.main,
  },
  disabledLabel: {
    opacity: 0.8,
  },
  requiredMark: {
    color: THEME.colors.emergency.main,
    fontWeight: '800',
  },
});
