import { useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
} from 'react-native';
import { useAppTheme } from '@theme/theme';

export interface AppInputProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  error?: string;
  helperText?: string;
  required?: boolean;
  multiline?: boolean;
  maxLength?: number;
  keyboardType?: KeyboardTypeOptions;
  secureTextEntry?: boolean;
  editable?: boolean;
  leftAdornment?: ReactNode;
  rightAdornment?: ReactNode;
  onBlur?: () => void;
  testID?: string;
}

export function AppInput({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  helperText,
  required = false,
  multiline = false,
  maxLength,
  keyboardType = 'default',
  secureTextEntry = false,
  editable = true,
  leftAdornment,
  rightAdornment,
  onBlur,
  testID,
}: AppInputProps) {
  const { tokens } = useAppTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const hasError = Boolean(error && error.trim().length > 0);
  const borderColor = hasError
    ? tokens.colors.error
    : focused
      ? tokens.colors.borderFocus
      : tokens.colors.border;

  return (
    <View style={styles.wrapper}>
      <Text
        style={[
          styles.label,
          {
            color: hasError ? tokens.colors.error : tokens.colors.textSecondary,
            fontSize: tokens.typography.labelMd.fontSize,
            fontWeight: tokens.typography.labelMd.fontWeight,
            marginBottom: tokens.spacing.xs,
          },
        ]}
      >
        {label}
        {required ? <Text style={{ color: tokens.colors.error }}> *</Text> : null}
      </Text>

      <View
        style={[
          styles.inputBox,
          {
            minHeight: multiline ? 92 : 52,
            borderRadius: tokens.radius.md,
            borderWidth: focused || hasError ? 2 : 1,
            borderColor,
            backgroundColor: editable ? tokens.colors.surfaceElevated : tokens.colors.surfaceAlt,
            opacity: editable ? 1 : 0.72,
            paddingHorizontal: tokens.spacing.mdCompact,
          },
        ]}
      >
        {leftAdornment ? <View style={styles.adornment}>{leftAdornment}</View> : null}

        <TextInput
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={tokens.colors.textMuted}
          keyboardType={keyboardType}
          multiline={multiline}
          maxLength={maxLength}
          editable={editable}
          secureTextEntry={secureTextEntry && !revealed}
          allowFontScaling
          accessibilityLabel={required ? `${label}, required` : label}
          accessibilityHint={error ?? helperText}
          accessibilityState={{ disabled: !editable }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          style={[
            styles.input,
            {
              color: tokens.colors.textPrimary,
              fontSize: tokens.typography.bodyLg.fontSize,
              textAlignVertical: multiline ? 'top' : 'center',
              paddingVertical: multiline ? tokens.spacing.sm : 10,
            },
          ]}
        />

        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? `Hide ${label}` : `Show ${label}`}
            onPress={() => setRevealed((v) => !v)}
            style={styles.toggleBtn}
          >
            <Text style={[styles.toggleText, { color: tokens.colors.primary }]}>
              {revealed ? 'Hide' : 'Show'}
            </Text>
          </Pressable>
        ) : rightAdornment ? (
          <View style={styles.adornment}>{rightAdornment}</View>
        ) : null}
      </View>

      {hasError ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            styles.feedback,
            { color: tokens.colors.error, fontSize: tokens.typography.captionSm.fontSize },
          ]}
        >
          {error}
        </Text>
      ) : helperText ? (
        <Text
          style={[
            styles.feedback,
            { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSm.fontSize },
          ]}
        >
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { width: '100%' },
  label: {},
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  adornment: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    fontVariant: ['tabular-nums'],
  },
  toggleBtn: {
    minWidth: 48,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toggleText: {
    fontSize: 13,
    fontWeight: '600',
  },
  feedback: {
    marginTop: 5,
    lineHeight: 17,
  },
});
