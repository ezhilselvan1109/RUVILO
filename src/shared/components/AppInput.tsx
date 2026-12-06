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
import { AppIcon } from './AppIcon';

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

/**
 * Validated text input aligned with RUVILO Violet Light & Dark Ledger tokens (`RED-003.5`).
 */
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
            fontSize: tokens.typography.label.fontSize,
            fontWeight: tokens.typography.label.fontWeight,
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
            borderRadius: tokens.radius.input,
            borderWidth: focused || hasError ? 1.75 : 1,
            borderColor,
            backgroundColor: editable ? tokens.colors.inputBackground : tokens.colors.surfaceAlt,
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
              color: editable ? tokens.colors.textPrimary : tokens.colors.textDisabled,
              fontSize: tokens.typography.body.fontSize,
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
            <AppIcon
              name={revealed ? 'eyeOff' : 'eye'}
              size={18}
              color={tokens.colors.primary}
            />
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
            { color: tokens.colors.error, fontSize: tokens.typography.caption.fontSize },
          ]}
        >
          {error}
        </Text>
      ) : helperText ? (
        <Text
          style={[
            styles.feedback,
            { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize },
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
  feedback: {
    marginTop: 5,
    lineHeight: 17,
  },
});
