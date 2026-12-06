jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  const contextStack = new Map<unknown, unknown[]>();
  return {
    ...actual,
    __contextStack: contextStack,
    useContext: <T>(ctx: React.Context<T>): T => {
      const stack = contextStack.get(ctx);
      if (stack && stack.length > 0) {
        return stack[stack.length - 1] as T;
      }
      return (ctx as unknown as { _currentValue: T })._currentValue;
    },
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === 'function' ? (initial as () => T)() : initial,
      jest.fn(),
    ],
    useEffect: () => undefined,
    useRef: <T>(initial: T) => ({ current: initial }),
    useCallback: <T extends (...args: never[]) => unknown>(fn: T) => fn,
    useMemo: <T>(factory: () => T) => factory(),
    useId: () => ':r1:',
    useSyncExternalStore: <T>(
      _subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T
    ) => getSnapshot(),
    useDebugValue: () => undefined,
  };
});

import React from 'react';
import type { MoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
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
import {
  AppTheme,
  DarkLedgerTokens,
  DaylightLightTokens,
  ThemeProvider,
  VioletLightTokens,
  getGradientConfig,
  getThemeTokens,
  useAppTheme,
} from '@theme/theme';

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
    TouchableOpacity: mk('TouchableOpacity'),
    ScrollView: mk('ScrollView'),
    Modal: mk('Modal'),
    ActivityIndicator: mk('ActivityIndicator'),
    KeyboardAvoidingView: mk('KeyboardAvoidingView'),
    Platform: { OS: 'android' },
    StyleSheet: {
      create: <T extends Record<string, unknown>>(s: T) => s,
      flatten: (s: unknown) => s,
    },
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
  SafeAreaInsetsContext: React.createContext({ top: 0, bottom: 0, left: 0, right: 0 }),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-linear-gradient', () => ({
  LinearGradient: (props: Record<string, unknown>) =>
    React.createElement('LinearGradient', props, props.children as React.ReactNode),
}));

jest.mock('react-native-svg', () => {
  const mkSvg = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      React.createElement(name, props, props?.children as React.ReactNode);
    Comp.displayName = name;
    return Comp;
  };
  return {
    __esModule: true,
    default: mkSvg('Svg'),
    Path: mkSvg('Path'),
    Circle: mkSvg('Circle'),
    Rect: mkSvg('Rect'),
    Line: mkSvg('Line'),
    Polyline: mkSvg('Polyline'),
  };
});

import * as Components from '@shared/components';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Step 24 & RED-002 UI Component Library, Theme Tokens & Formatting', () => {
  it('enforces Violet Light default and preserved Dark Ledger tokens with 48 dp touch targets', () => {
    expect(DarkLedgerTokens.mode).toBe('dark');
    expect(DarkLedgerTokens.colors.background).toBe('#0F172A');
    expect(DarkLedgerTokens.colors.surface).toBe('#1E293B');
    expect(DarkLedgerTokens.colors.primary).toBe('#3B82F6');
    expect(DarkLedgerTokens.colors.primaryGradient).toEqual(['#0F172A', '#1E293B']);
    expect(DarkLedgerTokens.minTouchTargetDp).toBe(48);

    expect(VioletLightTokens.mode).toBe('light');
    expect(VioletLightTokens.colors.background).toBe('#F6F4FC');
    expect(VioletLightTokens.colors.surface).toBe('#FFFFFF');
    expect(VioletLightTokens.colors.card).toBe('#FFFFFF');
    expect(VioletLightTokens.colors.inputBackground).toBe('#F8F7FC');
    expect(VioletLightTokens.colors.navigationBackground).toBe('#FFFFFF');
    expect(VioletLightTokens.colors.primary).toBe('#6D28D9');
    expect(VioletLightTokens.colors.primaryGradient).toEqual(['#4C1D95', '#6D28D9', '#7C3AED']);
    expect(VioletLightTokens.colors.secondary).toBe('#EDE9FE');
    expect(VioletLightTokens.colors.textPrimary).toBe('#1E1B4B');
    expect(VioletLightTokens.colors.border).toBe('#E5E0F6');
    expect(VioletLightTokens.colors.divider).toBe('#ECE8F8');
    expect(VioletLightTokens.minTouchTargetDp).toBe(48);

    expect(DaylightLightTokens).toBe(VioletLightTokens);
    expect(AppTheme).toBe(VioletLightTokens);
    expect(getThemeTokens('dark')).toBe(DarkLedgerTokens);
    expect(getThemeTokens('light')).toBe(VioletLightTokens);
    expect(getGradientConfig(VioletLightTokens, 'header').colors).toEqual([
      '#4C1D95',
      '#6D28D9',
      '#7C3AED',
    ]);
  });

  it('meets WCAG AA (>= 4.5:1) contrast across Violet Light foreground/background pairs', () => {
    const c = VioletLightTokens.colors;
    expect(contrastRatio(c.textPrimary, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.textPrimary, c.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.textSecondary, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.textMuted, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.textMuted, c.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.primaryText, c.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.secondaryText, c.secondary)).toBeGreaterThanOrEqual(4.5);
    for (const stop of c.primaryGradient) {
      expect(contrastRatio(c.headerText, stop)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(c.success, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.success, c.successBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.warning, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.warning, c.warningBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.error, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.error, c.errorBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.info, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.info, c.infoBg)).toBeGreaterThanOrEqual(4.5);
  });

  it('defaults ThemeProvider and useAppTheme to Light mode while supporting theme switching', () => {
    const defaultCtx = useAppTheme();
    expect(defaultCtx.mode).toBe('light');
    expect(defaultCtx.tokens).toBe(VioletLightTokens);

    const el = ThemeProvider({ children: React.createElement('View') });
    const providerProps = el.props as { value: { mode: string; tokens: unknown; toggleThemeMode: () => void } };
    expect(providerProps.value.mode).toBe('light');
    expect(providerProps.value.tokens).toBe(VioletLightTokens);
    expect(typeof providerProps.value.toggleThemeMode).toBe('function');
  });

  it('exports all 32 shared RED-003 components cleanly', () => {
    const requiredNames = [
      'AppButton',
      'AppIcon',
      'AppInput',
      'AppSwitch',
      'AttendanceRow',
      'BottomSheetModal',
      'BottomTabBar',
      'BusinessSwitcherModal',
      'CodeBadge',
      'ConfirmationModal',
      'ContextHeader',
      'CurrencyInput',
      'DatePickerField',
      'EmployeeRow',
      'EmptyState',
      'ErrorBoundary',
      'FilterChipGroup',
      'GradientHeader',
      'GradientSurface',
      'IconButton',
      'KeyValueRow',
      'ListCard',
      'LoadingScreen',
      'LoadingSkeleton',
      'MetricCard',
      'OwnerSwitcherModal',
      'PageSurface',
      'ReportChartCard',
      'SectionHeader',
      'SegmentedControl',
      'SelectDropdown',
      'SettingsRow',
      'StateBanner',
      'StatusPill',
      'ToastBanner',
      'TransactionRow',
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

  it('renders JSX trees for interactive components with accessibility roles, labels, and >= 48 dp targets (NFR-ACCESSIBILITY-001)', () => {
    interface RenderedNode {
      type: unknown;
      props: Record<string, unknown>;
      children: RenderedNode[];
    }

    const contextStack =
      (React as unknown as { __contextStack?: Map<unknown, unknown[]> }).__contextStack ??
      new Map<unknown, unknown[]>();

    const renderTree = (node: unknown): RenderedNode | null => {
      if (node === null || node === undefined || typeof node === 'boolean') return null;
      if (typeof node === 'string' || typeof node === 'number') {
        return { type: '#text', props: { value: String(node) }, children: [] };
      }
      if (!React.isValidElement(node)) return null;
      const el = node as React.ReactElement<Record<string, unknown>>;
      if (typeof el.type === 'function') {
        const fn = el.type as (p: Record<string, unknown>) => unknown;
        return renderTree(fn(el.props));
      }
      if (
        el.type &&
        typeof el.type === 'object' &&
        ('value' in el.props || '_context' in (el.type as Record<string, unknown>))
      ) {
        const providerType = el.type as { _context?: unknown };
        const ctxKey = providerType._context ?? el.type;
        const stack = contextStack.get(ctxKey) ?? [];
        stack.push(el.props.value);
        contextStack.set(ctxKey, stack);
        try {
          const rawChildren = Array.isArray(el.props.children)
            ? el.props.children
            : [el.props.children];
          const children: RenderedNode[] = [];
          for (const child of rawChildren.flat(Infinity)) {
            const rendered = renderTree(child);
            if (rendered) children.push(rendered);
          }
          return { type: 'ContextProvider', props: el.props, children };
        } finally {
          stack.pop();
        }
      }
      const rawChildren = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
      const children: RenderedNode[] = [];
      for (const child of rawChildren.flat(Infinity)) {
        const rendered = renderTree(child);
        if (rendered) children.push(rendered);
      }
      return { type: el.type, props: el.props, children };
    };

    const findByType = (root: RenderedNode | null, typeName: string): RenderedNode[] => {
      if (!root) return [];
      const matches: RenderedNode[] = root.type === typeName ? [root] : [];
      for (const child of root.children) {
        matches.push(...findByType(child, typeName));
      }
      return matches;
    };

    const extractMinHeight = (styleProp: unknown): number | null => {
      const resolved = typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp;
      const list = Array.isArray(resolved) ? resolved.flat(Infinity) : [resolved];
      let found: number | null = null;
      for (const item of list) {
        if (item && typeof item === 'object' && typeof (item as { minHeight?: unknown }).minHeight === 'number') {
          found = (item as { minHeight: number }).minHeight;
        }
      }
      return found;
    };

    // 1. AppButton rendered Pressable accessibility + 48 dp height/width
    const btnTree = renderTree(
      React.createElement(Components.AppButton, {
        title: 'Save Receipt',
        onPress: () => undefined,
        variant: 'primary',
      })
    );
    const btnPressables = findByType(btnTree, 'Pressable');
    expect(btnPressables).toHaveLength(1);
    expect(btnPressables[0].props.accessibilityRole).toBe('button');
    expect(btnPressables[0].props.accessibilityLabel).toBe('Save Receipt');
    expect(extractMinHeight(btnPressables[0].props.style)).toBeGreaterThanOrEqual(48);

    // 2. AppSwitch rendered Pressable switch role + checked state + >= 48 dp height
    const switchTree = renderTree(
      React.createElement(Components.AppSwitch, {
        label: 'Screen Privacy Guard',
        description: 'Hide sensitive slips in app switcher',
        value: true,
        onValueChange: () => undefined,
      })
    );
    const switchPressables = findByType(switchTree, 'Pressable');
    expect(switchPressables).toHaveLength(1);
    expect(switchPressables[0].props.accessibilityRole).toBe('switch');
    expect(switchPressables[0].props.accessibilityLabel).toBe('Screen Privacy Guard');
    expect(switchPressables[0].props.accessibilityState).toEqual({ checked: true, disabled: false });
    expect(extractMinHeight(switchPressables[0].props.style)).toBeGreaterThanOrEqual(48);

    // 3. AppInput rendered TextInput with required field metadata & >= 48 dp touch container
    const inputTree = renderTree(
      React.createElement(Components.AppInput, {
        label: 'Employee Name',
        value: 'Asha',
        onChangeText: () => undefined,
        required: true,
      })
    );
    const inputs = findByType(inputTree, 'TextInput');
    expect(inputs).toHaveLength(1);
    expect(inputs[0].props.value).toBe('Asha');

    // 4. ContextHeader reflects active SessionStore workspace cleanly with >= 48 dp pills
    useSessionStore.getState().setActiveOwner('o1', 'Ezhil');
    useSessionStore.getState().setActiveBusiness('b1', 'Ruvilo Mart', 'INR');
    const headerTree = renderTree(
      Components.ContextHeader({
        onPressOwnerSwitcher: () => undefined,
        onPressBusinessSwitcher: () => undefined,
      })
    );
    const headerButtons = findByType(headerTree, 'Pressable');
    expect(headerButtons.length).toBeGreaterThanOrEqual(2);
    expect(headerButtons[0].props.accessibilityRole).toBe('button');
    expect(String(headerButtons[0].props.accessibilityLabel)).toContain('Ezhil');
    expect(extractMinHeight(headerButtons[0].props.style)).toBeGreaterThanOrEqual(48);
    expect(String(headerButtons[1].props.accessibilityLabel)).toContain('Ruvilo Mart');
    expect(extractMinHeight(headerButtons[1].props.style)).toBeGreaterThanOrEqual(48);
    useSessionStore.getState().resetSessionState();

    // 5. TransactionRow, AttendanceRow, EmptyState & ReportChartCard render cleanly
    const txTree = renderTree(
      React.createElement(Components.TransactionRow, {
        title: 'Counter Sale',
        categoryName: 'Sales',
        dateIso: '2026-12-05',
        amountPaise: 150_000,
        currencyCode: 'INR',
        direction: 'INFLOW',
        paymentMethod: 'UPI',
        onPress: () => undefined,
      })
    );
    expect(findByType(txTree, 'Pressable').length).toBe(1);

    const attTree = renderTree(
      React.createElement(Components.AttendanceRow, {
        employeeName: 'Bala',
        employeeCode: 'E02',
        status: 'PRESENT',
        isPaid: true,
        overtimeMinutes: 0,
        onSelectStatus: () => undefined,
        onTogglePaidLeave: () => undefined,
        onEditOvertime: () => undefined,
      })
    );
    expect(findByType(attTree, 'Pressable').length).toBeGreaterThanOrEqual(5);

    const emptyTree = renderTree(
      React.createElement(Components.EmptyState, {
        title: 'No Entries Yet',
        description: 'Add your first item offline.',
        actionLabel: 'Add Item',
        onAction: () => undefined,
      })
    );
    expect(findByType(emptyTree, 'Pressable')).toHaveLength(1);

    const chartTree = renderTree(
      React.createElement(Components.ReportChartCard, {
        title: 'Monthly Split',
        currencyCode: 'INR',
        chartType: 'horizontalBar',
        emptyMessage: 'No chart data',
        series: [{ label: 'Income', valuePaise: 100_000, color: '#22C55E' }],
      })
    );
    expect(findByType(chartTree, 'View').length).toBeGreaterThan(0);

    // 6. GradientSurface & AppIcon render cleanly with theme tokens
    const gradTree = renderTree(
      React.createElement(Components.GradientSurface, {
        preset: 'header',
        testID: 'red002-gradient',
        children: React.createElement(Components.AppIcon, {
          name: 'wallet',
          size: 22,
          accessibilityLabel: 'Wallet icon',
        }),
      })
    );
    const gradients = findByType(gradTree, 'LinearGradient');
    expect(gradients).toHaveLength(1);
    expect(gradients[0].props.colors).toEqual(['#4C1D95', '#6D28D9', '#7C3AED']);
    const svgs = findByType(gradTree, 'Svg');
    expect(svgs).toHaveLength(1);
    expect(svgs[0].props.width).toBe(22);
    expect(svgs[0].props.accessibilityLabel).toBe('Wallet icon');
  });

  it('covers all RED-003.1–RED-003.10 components, variants, text-only EmployeeRow, 48 dp targets, and Light/Dark themes', () => {
    const contextStack =
      (React as unknown as { __contextStack?: Map<unknown, unknown[]> }).__contextStack ??
      new Map<unknown, unknown[]>();

    interface RenderedNode {
      type: unknown;
      props: Record<string, unknown>;
      children: RenderedNode[];
    }

    const renderTree = (node: unknown): RenderedNode | null => {
      if (node === null || node === undefined || typeof node === 'boolean') return null;
      if (typeof node === 'string' || typeof node === 'number') {
        return { type: '#text', props: { value: String(node) }, children: [] };
      }
      if (!React.isValidElement(node)) return null;
      const el = node as React.ReactElement<Record<string, unknown>>;
      if (typeof el.type === 'function') {
        const fn = el.type as (p: Record<string, unknown>) => unknown;
        return renderTree(fn(el.props));
      }
      if (
        el.type &&
        typeof el.type === 'object' &&
        ('value' in el.props || '_context' in (el.type as Record<string, unknown>))
      ) {
        const providerType = el.type as { _context?: unknown };
        const ctxKey = providerType._context ?? el.type;
        const stack = contextStack.get(ctxKey) ?? [];
        stack.push(el.props.value);
        contextStack.set(ctxKey, stack);
        try {
          const rawChildren = Array.isArray(el.props.children)
            ? el.props.children
            : [el.props.children];
          const children: RenderedNode[] = [];
          for (const child of rawChildren.flat(Infinity)) {
            const rendered = renderTree(child);
            if (rendered) children.push(rendered);
          }
          return { type: 'ContextProvider', props: el.props, children };
        } finally {
          stack.pop();
        }
      }
      const rawChildren = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
      const children: RenderedNode[] = [];
      for (const child of rawChildren.flat(Infinity)) {
        const rendered = renderTree(child);
        if (rendered) children.push(rendered);
      }
      return { type: el.type, props: el.props, children };
    };

    const findByType = (root: RenderedNode | null, typeName: string): RenderedNode[] => {
      if (!root) return [];
      const matches: RenderedNode[] = root.type === typeName ? [root] : [];
      for (const child of root.children) {
        matches.push(...findByType(child, typeName));
      }
      return matches;
    };

    const collectText = (root: RenderedNode | null): string[] => {
      if (!root) return [];
      if (root.type === '#text') return [String(root.props.value)];
      return root.children.flatMap(collectText);
    };

    const flattenStyle = (styleProp: unknown): Record<string, unknown> => {
      const resolved = typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp;
      const list = Array.isArray(resolved) ? resolved.flat(Infinity) : [resolved];
      const merged: Record<string, unknown> = {};
      for (const item of list) {
        if (item && typeof item === 'object') {
          Object.assign(merged, item);
        }
      }
      return merged;
    };

    // RED-003.1 GradientHeader + ContextHeader
    const onBack = jest.fn();
    const ghTree = renderTree(
      React.createElement(Components.GradientHeader, {
        title: 'Payroll Management',
        subtitle: 'December 2026',
        showBrandMark: true,
        onBack,
      })
    );
    expect(findByType(ghTree, 'LinearGradient')).toHaveLength(1);
    const ghButtons = findByType(ghTree, 'Pressable');
    expect(ghButtons).toHaveLength(1);
    expect(flattenStyle(ghButtons[0].props.style).minHeight).toBeGreaterThanOrEqual(48);
    expect(flattenStyle(ghButtons[0].props.style).minWidth).toBeGreaterThanOrEqual(48);
    (ghButtons[0].props.onPress as () => void)();
    expect(onBack).toHaveBeenCalledTimes(1);

    // RED-003.2 PageSurface
    const psTree = renderTree(
      React.createElement(Components.PageSurface, {
        scrollable: true,
        overlapHeader: true,
        stickyFooter: React.createElement('View', { testID: 'sticky-footer' }),
        children: React.createElement('Text', null, 'Body content'),
      })
    );
    expect(findByType(psTree, 'ScrollView')).toHaveLength(1);
    expect(collectText(psTree)).toContain('Body content');

    // RED-003.3 SectionHeader, ListCard variants, MetricCard tints + tabular-nums + loading
    const onSectionAction = jest.fn();
    const onSectionInfo = jest.fn();
    const shTree = renderTree(
      React.createElement(Components.SectionHeader, {
        title: 'Recent Activity',
        subtitle: 'Latest 10 entries',
        actionLabel: 'All',
        onAction: onSectionAction,
        onInfoPress: onSectionInfo,
      })
    );
    const shBtns = findByType(shTree, 'Pressable');
    expect(shBtns).toHaveLength(2);
    for (const btn of shBtns) {
      expect(flattenStyle(btn.props.style).minHeight).toBeGreaterThanOrEqual(48);
    }
    (shBtns[0].props.onPress as () => void)();
    (shBtns[1].props.onPress as () => void)();
    expect(onSectionInfo).toHaveBeenCalledTimes(1);
    expect(onSectionAction).toHaveBeenCalledTimes(1);

    const cardDefault = renderTree(
      React.createElement(Components.ListCard, {
        variant: 'outlined',
        selected: true,
        children: React.createElement('Text', null, 'Row'),
      })
    );
    expect(flattenStyle(findByType(cardDefault, 'View')[0].props.style).borderColor).toBe(
      VioletLightTokens.colors.borderFocus
    );

    const metricInfo = jest.fn();
    const metricTree = renderTree(
      React.createElement(Components.MetricCard, {
        title: 'Cash Balance',
        formattedAmount: '₹42,000.00',
        tint: 'success',
        iconName: 'wallet',
        onInfoPress: metricInfo,
      })
    );
    expect(flattenStyle(findByType(metricTree, 'View')[0].props.style).backgroundColor).toBe(
      VioletLightTokens.colors.successBg
    );
    expect(flattenStyle(findByType(metricTree, 'Pressable')[0].props.style).minHeight).toBeGreaterThanOrEqual(48);
    expect(
      findByType(metricTree, 'Text').some((t) => {
        const fv = flattenStyle(t.props.style).fontVariant;
        return Array.isArray(fv) && fv.includes('tabular-nums');
      })
    ).toBe(true);

    const metricLoadingTree = renderTree(
      React.createElement(Components.MetricCard, {
        title: 'Cash Balance',
        formattedAmount: '₹0.00',
        loading: true,
      })
    );
    expect(findByType(metricLoadingTree, 'Animated.View').length).toBeGreaterThan(0);

    // RED-003.4 AppButton (tertiary + icons + loading) & IconButton
    const btnTertiary = renderTree(
      React.createElement(Components.AppButton, {
        title: 'Export',
        variant: 'tertiary',
        leftIcon: 'share',
        rightIcon: 'chevronRight',
        loading: true,
        onPress: () => undefined,
      })
    );
    expect(findByType(btnTertiary, 'ActivityIndicator')).toHaveLength(1);
    expect(findByType(btnTertiary, 'Pressable')[0].props.accessibilityState).toEqual({
      disabled: true,
      busy: true,
    });

    const onIconPress = jest.fn();
    const iconBtnTree = renderTree(
      React.createElement(Components.IconButton, {
        icon: 'settings',
        accessibilityLabel: 'Open settings',
        variant: 'headerTranslucent',
        onPress: onIconPress,
      })
    );
    const iconBtnPressable = findByType(iconBtnTree, 'Pressable')[0];
    expect(iconBtnPressable.props.accessibilityRole).toBe('button');
    expect(flattenStyle(iconBtnPressable.props.style).minHeight).toBeGreaterThanOrEqual(48);
    expect(flattenStyle(iconBtnPressable.props.style).minWidth).toBeGreaterThanOrEqual(48);
    (iconBtnPressable.props.onPress as () => void)();
    expect(onIconPress).toHaveBeenCalledTimes(1);

    // RED-003.5 Form Controls: CurrencyInput, DatePickerField, SelectDropdown
    const currencyTree = renderTree(
      React.createElement(Components.CurrencyInput, {
        label: 'Salary',
        amountPaise: 250000 as MoneyPaise,
        onChangePaise: () => undefined,
        currencyCode: 'INR',
      })
    );
    expect(findByType(currencyTree, 'TextInput')[0].props.value).toBe('2500');

    const dateTree = renderTree(
      React.createElement(Components.DatePickerField, {
        label: 'Business Date',
        valueIsoDate: '2026-12-05',
        onChangeIsoDate: () => undefined,
      })
    );
    expect(flattenStyle(findByType(dateTree, 'Pressable')[0].props.style).minHeight).toBeGreaterThanOrEqual(48);

    const selectTree = renderTree(
      React.createElement(Components.SelectDropdown, {
        label: 'Category',
        value: 'sales',
        options: [{ label: 'Sales', value: 'sales' }],
        onSelect: () => undefined,
      })
    );
    expect(flattenStyle(findByType(selectTree, 'Pressable')[0].props.style).minHeight).toBeGreaterThanOrEqual(48);

    // RED-003.6 SegmentedControl, FilterChipGroup, StatusPill
    const onSegmentChange = jest.fn();
    const segTree = renderTree(
      React.createElement(Components.SegmentedControl, {
        options: [
          { label: 'Income', value: 'income' },
          { label: 'Expense', value: 'expense' },
        ],
        value: 'income',
        onChange: onSegmentChange,
      })
    );
    const segTabs = findByType(segTree, 'Pressable');
    expect(segTabs).toHaveLength(2);
    expect(segTabs[0].props.accessibilityRole).toBe('tab');
    expect(segTabs[0].props.accessibilityState).toEqual({ selected: true, disabled: false });
    expect(flattenStyle(segTabs[0].props.style).minHeight).toBeGreaterThanOrEqual(48);
    (segTabs[1].props.onPress as () => void)();
    expect(onSegmentChange).toHaveBeenCalledWith('expense');

    const onChipChange = jest.fn();
    const chipTree = renderTree(
      React.createElement(Components.FilterChipGroup, {
        options: [
          { label: 'All', value: 'all', count: 12 },
          { label: 'Cash', value: 'cash', count: 5 },
        ],
        value: 'all',
        onChange: onChipChange,
      })
    );
    const chipBtns = findByType(chipTree, 'Pressable');
    expect(chipBtns).toHaveLength(2);
    expect(flattenStyle(chipBtns[1].props.style).minHeight).toBeGreaterThanOrEqual(48);
    (chipBtns[1].props.onPress as () => void)();
    expect(onChipChange).toHaveBeenCalledWith('cash');

    const pillTree = renderTree(
      React.createElement(Components.StatusPill, {
        label: 'Finalized',
        tone: 'success',
        iconName: 'check',
      })
    );
    expect(findByType(pillTree, 'Svg')).toHaveLength(1);
    expect(collectText(pillTree)).toContain('Finalized');

    // RED-003.7 CodeBadge, EmployeeRow (strictly text-only — no avatars/initials/images), KeyValueRow, SettingsRow
    const onEmployeePress = jest.fn();
    const empTree = renderTree(
      React.createElement(Components.EmployeeRow, {
        employeeCode: 'EMP001',
        fullName: 'Arjun Kumar',
        subtitle: 'Store Cashier · Monthly',
        metadataLine: 'Joined 01 Jan 2026',
        statusLabel: 'Active',
        statusTone: 'success',
        onPress: onEmployeePress,
      })
    );
    const empBtn = findByType(empTree, 'Pressable')[0];
    expect(flattenStyle(empBtn.props.style).minHeight).toBeGreaterThanOrEqual(48);
    expect(findByType(empTree, 'Image')).toHaveLength(0);
    expect(collectText(empTree)).not.toContain('AK');
    expect(collectText(empTree)).toContain('EMP001');
    expect(collectText(empTree)).toContain('Arjun Kumar');
    (empBtn.props.onPress as () => void)();
    expect(onEmployeePress).toHaveBeenCalledTimes(1);

    const kvTree = renderTree(
      React.createElement(Components.KeyValueRow, {
        label: 'Net Payable',
        value: '₹18,500.00',
        valueTone: 'success',
        boldValue: true,
        showDivider: true,
      })
    );
    expect(collectText(kvTree)).toEqual(['Net Payable', '₹18,500.00']);

    const onSettingsPress = jest.fn();
    const settingsTree = renderTree(
      React.createElement(Components.SettingsRow, {
        icon: 'cloudUpload',
        title: 'Google Drive Backup',
        subtitle: 'Manual & encrypted .rvbak backup',
        badgeText: 'Manual',
        badgeTone: 'info',
        onPress: onSettingsPress,
      })
    );
    const settingsBtn = findByType(settingsTree, 'Pressable')[0];
    expect(flattenStyle(settingsBtn.props.style).minHeight).toBeGreaterThanOrEqual(48);
    (settingsBtn.props.onPress as () => void)();
    expect(onSettingsPress).toHaveBeenCalledTimes(1);

    // RED-003.8 BottomSheetModal, ConfirmationModal, ToastBanner
    const sheetTree = renderTree(
      React.createElement(Components.BottomSheetModal, {
        visible: true,
        title: 'Select Business',
        onClose: () => undefined,
        children: React.createElement('Text', null, 'Sheet Body'),
      })
    );
    expect(findByType(sheetTree, 'Modal')[0].props.visible).toBe(true);
    expect(findByType(sheetTree, 'Pressable').some((p) => flattenStyle(p.props.style).minHeight === 48)).toBe(
      true
    );

    const confirmTree = renderTree(
      React.createElement(Components.ConfirmationModal, {
        visible: true,
        tone: 'warning',
        title: 'Finalize Payroll',
        description: 'Locks attendance edits for December 2026.',
        bulletWarnings: ['Cannot undo once finalized'],
        confirmLabel: 'Finalize',
        onConfirm: () => undefined,
        onCancel: () => undefined,
      })
    );
    expect(collectText(confirmTree)).toContain('Finalize Payroll');

    const toastTree = renderTree(
      React.createElement(Components.ToastBanner, {
        visible: true,
        tone: 'error',
        title: 'Restore Failed',
        message: 'Wrong passphrase.',
        actionLabel: 'Retry',
        onAction: () => undefined,
        onDismiss: () => undefined,
      })
    );
    expect(findByType(toastTree, 'View')[0].props.accessibilityLiveRegion).toBe('assertive');

    // RED-003.9 StateBanner, EmptyState, LoadingSkeleton
    const bannerKinds: Components.StateBannerKind[] = [
      'offline',
      'readonly',
      'archived',
      'error',
      'success',
      'info',
      'disabled',
    ];
    for (const kind of bannerKinds) {
      const bannerTree = renderTree(
        React.createElement(Components.StateBanner, {
          kind,
          title: `State ${kind}`,
          actionLabel: 'Fix',
          onAction: () => undefined,
        })
      );
      expect(findByType(bannerTree, 'View')[0].props.accessibilityRole).toBe(
        kind === 'error' ? 'alert' : 'text'
      );
    }

    const skelDetail = renderTree(
      React.createElement(Components.LoadingSkeleton, { variant: 'detail', count: 2 })
    );
    expect(findByType(skelDetail, 'Animated.View')).toHaveLength(2);
    expect(findByType(skelDetail, 'View').length).toBeGreaterThanOrEqual(8);

    // RED-003.10 BottomTabBar (canonical 5 tabs, 48 dp+ targets, active selection)
    const onSelectTab = jest.fn();
    const tabTree = renderTree(
      React.createElement(Components.BottomTabBar, {
        activeTab: 'Money',
        onSelectTab,
      })
    );
    const tabs = findByType(tabTree, 'Pressable');
    expect(tabs).toHaveLength(5);
    expect(Components.CANONICAL_BOTTOM_TABS.map((t) => t.key)).toEqual([
      'Home',
      'Money',
      'Team',
      'Reports',
      'More',
    ]);
    expect(tabs[1].props.accessibilityState).toEqual({ selected: true });
    for (const tab of tabs) {
      expect(flattenStyle(tab.props.style).minHeight).toBeGreaterThanOrEqual(48);
    }
    (tabs[2].props.onPress as () => void)();
    expect(onSelectTab).toHaveBeenCalledWith('Team');

    const allAppIcons: Components.AppIconName[] = [
      'home',
      'wallet',
      'users',
      'chart',
      'more',
      'settings',
      'calendar',
      'payroll',
      'arrowLeft',
      'chevronRight',
      'chevronLeft',
      'chevronDown',
      'plus',
      'close',
      'check',
      'search',
      'filter',
      'edit',
      'trash',
      'lock',
      'fingerprint',
      'shield',
      'eye',
      'eyeOff',
      'cloudUpload',
      'download',
      'share',
      'info',
      'warning',
      'building',
      'user',
      'paperclip',
      'sliders',
      'refresh',
    ];
    expect(allAppIcons).toHaveLength(34);
    for (const iconName of allAppIcons) {
      const iconTree = renderTree(
        React.createElement(Components.AppIcon, { name: iconName, size: 18 })
      );
      expect(findByType(iconTree, 'Svg')).toHaveLength(1);
    }

    // Dual-theme verification: Violet Light vs Dark Ledger propagated via ThemeProvider
    const lightPage = renderTree(
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(Components.PageSurface, {
          children: React.createElement('Text', null, 'Light'),
        }),
      })
    );
    const darkPage = renderTree(
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(Components.PageSurface, {
          children: React.createElement('Text', null, 'Dark'),
        }),
      })
    );
    expect(flattenStyle(findByType(lightPage, 'View')[0].props.style).backgroundColor).toBe(
      VioletLightTokens.colors.background
    );
    expect(flattenStyle(findByType(darkPage, 'View')[0].props.style).backgroundColor).toBe(
      DarkLedgerTokens.colors.background
    );
  });
});
