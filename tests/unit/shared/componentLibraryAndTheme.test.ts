import React from 'react';
import {
  AttendanceStatusValue,
  formatDisplayIsoDate,
  formatDisplayPeriodMonth,
  formatPaiseForInput,
  formatSignedCurrency,
  getAttendanceStatusMeta,
  getCurrencySymbol,
  getHumanStatusMeta,
  getTransactionBadgeMeta,
  parseDecimalInputToPaise,
  validateIsoDateWithinBounds,
  type HumanStatusCode,
  type TransactionStatusBadgeKind,
} from '@shared/utils/uiFormatters';
import { DarkLedgerTokens, DaylightLightTokens, getThemeTokens } from '@theme/tokens';

// Mock native modules cleanly for Node Jest testEnvironment
jest.mock('react-native', () => {
  const mk = (name: string) => {
    const Comp = (props: Record<string, unknown>) => React.createElement(name, props, props?.children as React.ReactNode);
    Comp.displayName = name;
    return Comp;
  };
  return {
    View: mk('View'),
    Text: mk('Text'),
    TextInput: mk('TextInput'),
    Pressable: mk('Pressable'),
    ScrollView: mk('ScrollView'),
    Modal: mk('Modal'),
    ActivityIndicator: mk('ActivityIndicator'),
    KeyboardAvoidingView: mk('KeyboardAvoidingView'),
    Platform: { OS: 'android' },
    StyleSheet: { create: <T extends Record<string, unknown>>(s: T) => s },
    Dimensions: { get: () => ({ width: 360, height: 780 }) },
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
    AccessibilityInfo: { isReduceMotionEnabled: async () => false },
    Animated: {
      Value: class {
        constructor(public v: number) {}
        setValue(n: number) {
          this.v = n;
        }
      },
      View: mk('Animated.View'),
      loop: () => ({ start: () => undefined, stop: () => undefined }),
      sequence: () => ({}),
      timing: () => ({}),
    },
  };
});

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: (props: Record<string, unknown>) =>
    React.createElement('SafeAreaView', props, props.children as React.ReactNode),
  SafeAreaProvider: (props: Record<string, unknown>) =>
    React.createElement('SafeAreaProvider', props, props.children as React.ReactNode),
}));

import * as Components from '@shared/components';

describe('Step 24 UI Component Library, Theme Tokens & Formatting', () => {
  it('enforces dual Dark Ledger & Daylight Light tokens with 48 dp touch targets', () => {
    expect(DarkLedgerTokens.mode).toBe('dark');
    expect(DarkLedgerTokens.colors.background).toBe('#0F172A');
    expect(DarkLedgerTokens.colors.surface).toBe('#1E293B');
    expect(DarkLedgerTokens.colors.primary).toBe('#3B82F6');
    expect(DarkLedgerTokens.minTouchTargetDp).toBe(48);

    expect(DaylightLightTokens.mode).toBe('light');
    expect(DaylightLightTokens.colors.background).toBe('#F8FAFC');
    expect(DaylightLightTokens.colors.surface).toBe('#FFFFFF');
    expect(DaylightLightTokens.colors.primary).toBe('#2563EB');
    expect(DaylightLightTokens.minTouchTargetDp).toBe(48);

    expect(getThemeTokens('dark')).toBe(DarkLedgerTokens);
    expect(getThemeTokens('light')).toBe(DaylightLightTokens);
  });

  it('exports all 19 specified reusable components cleanly', () => {
    const requiredNames = [
      'AppButton',
      'AppInput',
      'CurrencyInput',
      'DatePickerField',
      'SelectDropdown',
      'MetricCard',
      'ListCard',
      'EmptyState',
      'LoadingSkeleton',
      'ToastBanner',
      'ConfirmationModal',
      'BottomSheetModal',
      'ContextHeader',
      'BusinessSwitcherModal',
      'OwnerSwitcherModal',
      'AttendanceRow',
      'TransactionRow',
      'ReportChartCard',
      'AppSwitch',
    ] as const;

    for (const name of requiredNames) {
      expect(typeof (Components as Record<string, unknown>)[name]).toBe('function');
    }
  });

  it('parses and formats integer minor units (MoneyPaise) without floating-point drift', () => {
    const p1 = parseDecimalInputToPaise('19.99');
    expect(p1).toEqual({ ok: true, paise: 1999 });

    const p2 = parseDecimalInputToPaise('1,24,500.5');
    expect(p2).toEqual({ ok: true, paise: 12450050 });

    const pZeroBlocked = parseDecimalInputToPaise('0', { allowZero: false });
    expect(pZeroBlocked.ok).toBe(false);

    const pNegative = parseDecimalInputToPaise('-100');
    expect(pNegative.ok).toBe(false);

    const pTooManyDecimals = parseDecimalInputToPaise('10.125');
    expect(pTooManyDecimals.ok).toBe(false);

    expect(formatPaiseForInput(125050)).toBe('1250.5');
    expect(formatPaiseForInput(50000)).toBe('500');
    expect(formatPaiseForInput(null)).toBe('');

    expect(getCurrencySymbol('INR')).toBe('₹');
    expect(getCurrencySymbol('usd')).toBe('$');
    expect(formatSignedCurrency(1240000, 'INFLOW', 'INR')).toBe('+₹12,400.00');
    expect(formatSignedCurrency(218000, 'OUTFLOW', 'INR')).toBe('−₹2,180.00');
  });

  it('validates and formats YYYY-MM-DD and YYYY-MM business dates strictly', () => {
    expect(formatDisplayIsoDate('2026-12-03')).toBe('03 Dec 2026');
    expect(formatDisplayPeriodMonth('2026-11')).toBe('Nov 2026');

    expect(validateIsoDateWithinBounds('2026-12-03', 'date', '2026-12-01', '2026-12-31')).toEqual({
      ok: true,
      value: '2026-12-03',
    });
    expect(validateIsoDateWithinBounds('2026-11-30', 'date', '2026-12-01', '2026-12-31').ok).toBe(
      false
    );
    expect(validateIsoDateWithinBounds('2026-02-30', 'date').ok).toBe(false);
    expect(validateIsoDateWithinBounds('2026-13', 'month').ok).toBe(false);
  });

  it('maps every status, transaction badge, and attendance code to human-readable labels', () => {
    const statusCodes: HumanStatusCode[] = [
      'ACTIVE',
      'ARCHIVED',
      'INACTIVE',
      'FINALIZED',
      'DRAFT',
      'CALCULATED',
      'PARTIALLY_PAID',
      'FULLY_PAID',
      'CREATED',
      'PARTIALLY_REPAID',
      'FULLY_REPAID',
      'CLOSED',
      'OPEN',
      'SUCCEEDED',
      'FAILED',
      'IN_PROGRESS',
      'ROLLBACK_PENDING',
    ];
    for (const code of statusCodes) {
      const meta = getHumanStatusMeta(code);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.label).not.toMatch(/_/);
      expect(meta.label).not.toBe(meta.label.toUpperCase());
    }

    const txBadges: TransactionStatusBadgeKind[] = [
      'REVERSED',
      'SALARY_LINKED',
      'CLOSED_MONTH',
      'HAS_RECEIPT',
    ];
    for (const kind of txBadges) {
      expect(getTransactionBadgeMeta(kind).label).not.toMatch(/_/);
    }

    const attCodes: AttendanceStatusValue[] = ['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY'];
    expect(attCodes.map((s) => getAttendanceStatusMeta(s).shortCode)).toEqual([
      'P',
      'A',
      'H',
      'L',
      'Hol',
    ]);
  });
});
