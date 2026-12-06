import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { MoneyPaise } from '@core/domain/MoneyPaise';
import {
  formatPaiseForInput,
  getCurrencySymbol,
  parseDecimalInputToPaise,
} from '@shared/utils/uiFormatters';
import { useAppTheme } from '@theme/theme';
import { AppInput } from './AppInput';

export interface CurrencyInputProps {
  label: string;
  amountPaise: MoneyPaise | null;
  onChangePaise: (paise: MoneyPaise | null) => void;
  currencyCode?: string;
  minorUnitsDecimals?: number;
  allowZero?: boolean;
  required?: boolean;
  error?: string;
  helperText?: string;
  editable?: boolean;
  testID?: string;
}

export function CurrencyInput({
  label,
  amountPaise,
  onChangePaise,
  currencyCode = 'INR',
  minorUnitsDecimals = 2,
  allowZero = true,
  required = false,
  error,
  helperText,
  editable = true,
  testID,
}: CurrencyInputProps) {
  const { tokens } = useAppTheme();
  const [textValue, setTextValue] = useState<string>(() =>
    formatPaiseForInput(amountPaise, minorUnitsDecimals)
  );
  const [localError, setLocalError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const currentParsed = parseDecimalInputToPaise(textValue, {
      minorUnitsDecimals,
      allowZero: true,
    });
    const currentPaise = currentParsed.ok ? currentParsed.paise : null;
    if (amountPaise !== currentPaise) {
      setTextValue(formatPaiseForInput(amountPaise, minorUnitsDecimals));
    }
  }, [amountPaise, minorUnitsDecimals, textValue]);

  const handleTextChange = (raw: string) => {
    setTextValue(raw);
    const parsed = parseDecimalInputToPaise(raw, { minorUnitsDecimals, allowZero });
    if (!parsed.ok) {
      setLocalError(parsed.error);
      return;
    }
    setLocalError(undefined);
    onChangePaise(parsed.paise);
  };

  const symbol = getCurrencySymbol(currencyCode);

  return (
    <AppInput
      testID={testID}
      label={label}
      value={textValue}
      onChangeText={handleTextChange}
      placeholder={minorUnitsDecimals > 0 ? `0.${'0'.repeat(minorUnitsDecimals)}` : '0'}
      keyboardType="decimal-pad"
      required={required}
      editable={editable}
      error={error ?? localError}
      helperText={helperText}
      leftAdornment={
        <View
          style={[
            styles.prefixPill,
            {
              backgroundColor: tokens.colors.surfaceTint,
              borderColor: tokens.colors.border,
              borderRadius: tokens.radius.small,
            },
          ]}
        >
          <Text
            style={{
              color: tokens.colors.primary,
              fontSize: tokens.typography.bodyMd.fontSize,
              fontWeight: '700',
            }}
          >
            {symbol}
          </Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  prefixPill: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
});
