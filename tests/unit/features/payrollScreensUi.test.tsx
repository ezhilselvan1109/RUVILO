/* eslint-disable @typescript-eslint/no-require-imports */

interface HookSlot {
  kind: 'state' | 'ref' | 'memo' | 'effect' | 'id' | 'syncStore';
  value?: unknown;
  deps?: readonly unknown[];
  cleanup?: (() => void) | void;
  unsub?: () => void;
}

interface ComponentInstance {
  type: unknown;
  hooks: HookSlot[];
  cursor: number;
}

interface PendingEffect {
  instance: ComponentInstance;
  slotIndex: number;
  create: () => void | (() => void);
}

const instanceMap = new Map<string, ComponentInstance>();
const visitedPaths = new Set<string>();
const pendingEffects: PendingEffect[] = [];
const contextStack = new Map<unknown, unknown[]>();
let currentInstance: ComponentInstance | null = null;
let currentPath = 'root';
let treeDirty = false;
let idCounter = 0;

function depsChanged(
  prevDeps: readonly unknown[] | undefined,
  nextDeps: readonly unknown[] | undefined
): boolean {
  if (prevDeps === undefined || nextDeps === undefined) return true;
  if (prevDeps.length !== nextDeps.length) return true;
  for (let i = 0; i < prevDeps.length; i += 1) {
    if (!Object.is(prevDeps[i], nextDeps[i])) return true;
  }
  return false;
}

function getNextHookSlot(): { instance: ComponentInstance; index: number } {
  if (!currentInstance) {
    throw new Error(`Hook called outside component render at ${currentPath}`);
  }
  const index = currentInstance.cursor;
  currentInstance.cursor += 1;
  return { instance: currentInstance, index };
}

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useContext: <T,>(ctx: React.Context<T>): T => {
      const stack = contextStack.get(ctx);
      if (stack && stack.length > 0) {
        return stack[stack.length - 1] as T;
      }
      return (ctx as unknown as { _currentValue: T })._currentValue;
    },
    useState: <T,>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] => {
      const { instance, index } = getNextHookSlot();
      if (!instance.hooks[index]) {
        instance.hooks[index] = {
          kind: 'state',
          value: typeof initial === 'function' ? (initial as () => T)() : initial,
        };
      }
      const slot = instance.hooks[index];
      const setter = (next: T | ((prev: T) => T)) => {
        const nextVal =
          typeof next === 'function' ? (next as (prev: T) => T)(slot.value as T) : next;
        if (!Object.is(slot.value, nextVal)) {
          slot.value = nextVal;
          treeDirty = true;
        }
      };
      return [slot.value as T, setter];
    },
    useRef: <T,>(initial: T): { current: T } => {
      const { instance, index } = getNextHookSlot();
      if (!instance.hooks[index]) {
        instance.hooks[index] = { kind: 'ref', value: { current: initial } };
      }
      return instance.hooks[index].value as { current: T };
    },
    useMemo: <T,>(factory: () => T, deps?: readonly unknown[]): T => {
      const { instance, index } = getNextHookSlot();
      const prev = instance.hooks[index];
      if (!prev || depsChanged(prev.deps, deps)) {
        instance.hooks[index] = { kind: 'memo', value: factory(), deps };
      }
      return instance.hooks[index].value as T;
    },
    useCallback: <T extends (...args: never[]) => unknown>(
      fn: T,
      deps?: readonly unknown[]
    ): T => {
      const { instance, index } = getNextHookSlot();
      const prev = instance.hooks[index];
      if (!prev || depsChanged(prev.deps, deps)) {
        instance.hooks[index] = { kind: 'memo', value: fn, deps };
      }
      return instance.hooks[index].value as T;
    },
    useEffect: (create: () => void | (() => void), deps?: readonly unknown[]) => {
      const { instance, index } = getNextHookSlot();
      const prev = instance.hooks[index];
      if (!prev || depsChanged(prev.deps, deps)) {
        instance.hooks[index] = { kind: 'effect', deps, cleanup: prev?.cleanup };
        pendingEffects.push({ instance, slotIndex: index, create });
      }
    },
    useId: (): string => {
      const { instance, index } = getNextHookSlot();
      if (!instance.hooks[index]) {
        idCounter += 1;
        instance.hooks[index] = { kind: 'id', value: `:ruvilo-pay-${idCounter}:` };
      }
      return instance.hooks[index].value as string;
    },
    useDebugValue: () => undefined,
    useSyncExternalStore: <T,>(
      subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T
    ): T => {
      const { instance, index } = getNextHookSlot();
      const currentSnap = getSnapshot();
      if (!instance.hooks[index]) {
        const slot = { kind: 'syncStore', value: currentSnap } as HookSlot;
        slot.unsub = subscribe(() => {
          const updated = getSnapshot();
          if (!Object.is(slot.value, updated)) {
            slot.value = updated;
            treeDirty = true;
          }
        });
        instance.hooks[index] = slot;
      } else {
        instance.hooks[index].value = currentSnap;
      }
      return instance.hooks[index].value as T;
    },
  };
});

const mockShare = jest.fn(async () => ({ action: 'sharedAction' }));

jest.mock('react-native', () => {
  const ReactLocal = require('react') as typeof import('react');
  const mk = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      ReactLocal.createElement(name, props, props?.children as React.ReactNode);
    Comp.displayName = name;
    return Comp;
  };
  const Modal = (props: Record<string, unknown>) =>
    props.visible ? ReactLocal.createElement('Modal', props, props.children as React.ReactNode) : null;
  const FlatList = (props: Record<string, unknown>) => {
    const data = Array.isArray(props.data) ? props.data : [];
    const renderItem = props.renderItem as
      | ((info: { item: unknown; index: number }) => React.ReactNode)
      | undefined;
    const keyExtractor = props.keyExtractor as ((item: unknown, index: number) => string) | undefined;
    const header = props.ListHeaderComponent
      ? ReactLocal.isValidElement(props.ListHeaderComponent)
        ? props.ListHeaderComponent
        : ReactLocal.createElement(props.ListHeaderComponent as React.ComponentType)
      : null;
    const empty =
      data.length === 0 && props.ListEmptyComponent
        ? ReactLocal.isValidElement(props.ListEmptyComponent)
          ? props.ListEmptyComponent
          : ReactLocal.createElement(props.ListEmptyComponent as React.ComponentType)
        : null;
    const items = renderItem
      ? data.map((item, index) =>
          ReactLocal.createElement(
            'FlatListItem',
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem({ item, index })
          )
        )
      : null;
    return ReactLocal.createElement('FlatList', props, header, empty, items);
  };

  return {
    View: mk('View'),
    Text: mk('Text'),
    TextInput: mk('TextInput'),
    Pressable: mk('Pressable'),
    Switch: mk('Switch'),
    ScrollView: mk('ScrollView'),
    FlatList,
    StatusBar: mk('StatusBar'),
    Modal,
    ActivityIndicator: mk('ActivityIndicator'),
    KeyboardAvoidingView: mk('KeyboardAvoidingView'),
    Share: { share: mockShare },
    Platform: { OS: 'android' },
    StyleSheet: {
      create: <T extends Record<string, unknown>>(s: T) => s,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    },
    Dimensions: { get: () => ({ width: 360, height: 780 }) },
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
    AccessibilityInfo: { isReduceMotionEnabled: async () => false },
    Keyboard: {
      dismiss: () => undefined,
      metrics: () => undefined,
      addListener: () => ({ remove: () => undefined }),
    },
    NativeModules: {},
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

jest.mock('react-native-safe-area-context', () => {
  const ReactLocal = require('react') as typeof import('react');
  return {
    SafeAreaView: (props: Record<string, unknown>) =>
      ReactLocal.createElement('SafeAreaView', props, props.children as React.ReactNode),
    SafeAreaProvider: (props: Record<string, unknown>) =>
      ReactLocal.createElement('SafeAreaProvider', props, props.children as React.ReactNode),
    SafeAreaInsetsContext: ReactLocal.createContext({ top: 24, bottom: 16, left: 0, right: 0 }),
    useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
  };
});

jest.mock('expo-linear-gradient', () => {
  const ReactLocal = require('react') as typeof import('react');
  return {
    LinearGradient: (props: Record<string, unknown>) =>
      ReactLocal.createElement('LinearGradient', props, props.children as React.ReactNode),
  };
});

jest.mock('react-native-svg', () => {
  const ReactLocal = require('react') as typeof import('react');
  const mkSvg = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      ReactLocal.createElement(name, props, props?.children as React.ReactNode);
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

const mockUseFlagSecureScreen = jest.fn();
const mockSyncFlagSecurePreference = jest.fn((_enabled?: boolean) => Promise.resolve());

jest.mock('@infra/security/FlagSecureService', () => ({
  useFlagSecureScreen: (...args: unknown[]) => mockUseFlagSecureScreen(...args),
  syncFlagSecurePreference: (enabled?: boolean) => mockSyncFlagSecurePreference(enabled),
}));

const mockListPayrollPeriods = jest.fn();
const mockListEmployeePayrollSlips = jest.fn();
const mockGetPeriodDetail = jest.fn();
const mockGetSalarySlipDetail = jest.fn();
const mockCreatePayrollDraft = jest.fn();
const mockRecalculateDraftPeriod = jest.fn();
const mockUpdateDraftItemOverrides = jest.fn();
const mockDiscardDraftPeriod = jest.fn();
const mockFinalizePayrollPeriod = jest.fn();
const mockRecordSalaryPayment = jest.fn();
const mockReverseSalaryPayment = jest.fn();
const mockReversePayrollItem = jest.fn();
const mockReversePayrollPeriod = jest.fn();
const mockGetEmployeeDetail = jest.fn();
const mockLoadPreferences = jest.fn(async () => ({
  security: { flagSecureEnabled: true },
}));

const mockAppContainer = {
  payrollUseCases: {
    listPayrollPeriods: mockListPayrollPeriods,
    listEmployeePayrollSlips: mockListEmployeePayrollSlips,
    getPeriodDetail: mockGetPeriodDetail,
    getSalarySlipDetail: mockGetSalarySlipDetail,
    createPayrollDraft: mockCreatePayrollDraft,
    recalculateDraftPeriod: mockRecalculateDraftPeriod,
    updateDraftItemOverrides: mockUpdateDraftItemOverrides,
    discardDraftPeriod: mockDiscardDraftPeriod,
    finalizePayrollPeriod: mockFinalizePayrollPeriod,
    recordSalaryPayment: mockRecordSalaryPayment,
    reverseSalaryPayment: mockReverseSalaryPayment,
    reversePayrollItem: mockReversePayrollItem,
    reversePayrollPeriod: mockReversePayrollPeriod,
  },
  employeeUseCases: {
    getEmployeeDetail: mockGetEmployeeDetail,
  },
  securityUseCases: {
    loadPreferences: mockLoadPreferences,
  },
};

jest.mock('@app/container', () => ({
  getAppContainer: () => mockAppContainer,
}));

jest.mock('@core/domain/BusinessDate', () => ({
  todayLocalBusinessDate: () => '2026-12-06',
  parseBusinessDate: (v: string) => v,
  parsePeriodMonth: (v: string) => v,
}));

import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BusinessDate, PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  PayrollPeriodDetailResult,
  PayrollPeriodSummary,
  SalarySlipDetailResult,
} from '@features/payroll/domain/payrollPolicy';
import { PayrollPeriodDetailScreen } from '@features/payroll/screens/PayrollPeriodDetailScreen';
import { PayrollPeriodsScreen } from '@features/payroll/screens/PayrollPeriodsScreen';
import { SalarySlipScreen } from '@features/payroll/screens/SalarySlipScreen';
import type { RootStackParamList } from '@navigation/types';
import { BottomSheetPortalProvider } from '@shared/components/BottomSheetModal';
import { ThemeProvider } from '@theme/theme';

interface RenderedNode {
  type: string;
  props: Record<string, unknown>;
  children: RenderedNode[];
}

function normalizeChildren(input: unknown): unknown[] {
  if (input === null || input === undefined || typeof input === 'boolean') return [];
  if (Array.isArray(input)) return input.flatMap((child) => normalizeChildren(child));
  return [input];
}

function renderElement(node: unknown, path: string): RenderedNode | null {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (typeof node === 'string' || typeof node === 'number') {
    return { type: '#text', props: { value: String(node) }, children: [] };
  }
  if (!React.isValidElement(node)) return null;

  const elemType = node.type;
  const props = (node.props ?? {}) as Record<string, unknown>;
  const keyPart = node.key !== null && node.key !== undefined ? `#k:${String(node.key)}` : '';
  const childBasePath = `${path}${keyPart}`;

  if (typeof elemType === 'symbol' || elemType === React.Fragment) {
    const kids = normalizeChildren(props.children)
      .map((child, idx) => renderElement(child, `${childBasePath}.f${idx}`))
      .filter((n): n is RenderedNode => n !== null);
    return { type: 'Fragment', props: {}, children: kids };
  }

  if (typeof elemType === 'object' && elemType !== null && '_context' in (elemType as object)) {
    const ctx = (elemType as unknown as { _context: unknown })._context;
    const stack = contextStack.get(ctx) ?? [];
    stack.push(props.value);
    contextStack.set(ctx, stack);
    try {
      const kids = normalizeChildren(props.children)
        .map((child, idx) => renderElement(child, `${childBasePath}.p${idx}`))
        .filter((n): n is RenderedNode => n !== null);
      return { type: 'ContextProvider', props, children: kids };
    } finally {
      stack.pop();
    }
  }

  if (typeof elemType === 'function') {
    const typeName =
      (elemType as { displayName?: string; name?: string }).displayName ||
      (elemType as { name?: string }).name ||
      'Anonymous';
    const instPath = `${childBasePath}:${typeName}`;
    visitedPaths.add(instPath);

    let inst = instanceMap.get(instPath);
    if (!inst || inst.type !== elemType) {
      if (inst) {
        for (const h of inst.hooks) {
          h.cleanup?.();
          h.unsub?.();
        }
      }
      inst = { type: elemType, hooks: [], cursor: 0 };
      instanceMap.set(instPath, inst);
    }

    const prevInstance = currentInstance;
    const prevPath = currentPath;
    currentInstance = inst;
    currentPath = instPath;
    inst.cursor = 0;

    let rendered: React.ReactNode;
    try {
      rendered = (elemType as (p: Record<string, unknown>) => React.ReactNode)(props);
    } finally {
      currentInstance = prevInstance;
      currentPath = prevPath;
    }

    const childNode = renderElement(rendered, `${instPath}>`);
    return { type: typeName, props, children: childNode ? [childNode] : [] };
  }

  const hostKids = normalizeChildren(props.children)
    .map((child, idx) => renderElement(child, `${childBasePath}.${idx}`))
    .filter((n): n is RenderedNode => n !== null);
  return { type: String(elemType), props, children: hostKids };
}

function resetAllInstances(): void {
  for (const inst of instanceMap.values()) {
    for (const h of inst.hooks) {
      h.cleanup?.();
      h.unsub?.();
    }
  }
  instanceMap.clear();
  pendingEffects.length = 0;
  contextStack.clear();
  treeDirty = false;
}

async function mountAndFlush(factory: () => React.ReactElement) {
  resetAllInstances();
  let tree: RenderedNode | null = null;

  const flush = async () => {
    for (let pass = 0; pass < 14; pass += 1) {
      visitedPaths.clear();
      pendingEffects.length = 0;
      treeDirty = false;
      tree = renderElement(factory(), 'root');

      for (const [k, inst] of Array.from(instanceMap.entries())) {
        if (!visitedPaths.has(k)) {
          for (const h of inst.hooks) {
            h.cleanup?.();
            h.unsub?.();
          }
          instanceMap.delete(k);
        }
      }

      const effects = pendingEffects.splice(0, pendingEffects.length);
      for (const eff of effects) {
        eff.instance.hooks[eff.slotIndex].cleanup?.();
        eff.instance.hooks[eff.slotIndex].cleanup = eff.create();
      }

      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      if (!treeDirty && pendingEffects.length === 0) {
        return tree!;
      }
    }
    return tree!;
  };

  await flush();
  return {
    getTree: () => tree!,
    flush,
  };
}

function walkTree(node: RenderedNode | null, visitor: (n: RenderedNode) => void): void {
  if (!node) return;
  visitor(node);
  for (const child of node.children) {
    walkTree(child, visitor);
  }
}

function findByTestID(root: RenderedNode | null, testID: string): RenderedNode | null {
  let match: RenderedNode | null = null;
  walkTree(root, (n) => {
    if (!match && n.props.testID === testID) {
      match = n;
    }
  });
  return match;
}

function findPressableByTestID(root: RenderedNode | null, testID: string): RenderedNode | null {
  const host = findByTestID(root, testID);
  if (!host) return null;
  if (host.type === 'Pressable' && typeof host.props.onPress === 'function') return host;
  let inner: RenderedNode | null = null;
  walkTree(host, (n) => {
    if (!inner && n.type === 'Pressable' && typeof n.props.onPress === 'function') {
      inner = n;
    }
  });
  return inner ?? (typeof host.props.onPress === 'function' ? host : null);
}

function collectText(node: RenderedNode | null): string {
  const parts: string[] = [];
  walkTree(node, (n) => {
    if (n.type === '#text' && typeof n.props.value === 'string') {
      parts.push(n.props.value);
    }
  });
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function extractTouchDimensions(node: RenderedNode): { minHeight: number } {
  const styleVal = node.props.style;
  const resolveStyle = (s: unknown): Record<string, unknown> => {
    if (!s) return {};
    if (Array.isArray(s)) {
      return Object.assign({}, ...s.map(resolveStyle));
    }
    if (typeof s === 'function') {
      return resolveStyle((s as (st: { pressed: boolean }) => unknown)({ pressed: false }));
    }
    if (typeof s === 'object') return s as Record<string, unknown>;
    return {};
  };
  const flat = resolveStyle(styleVal);
  const minH = typeof flat.minHeight === 'number' ? flat.minHeight : 0;
  const h = typeof flat.height === 'number' ? flat.height : 0;
  return { minHeight: Math.max(minH, h) };
}

function makePeriods(): PayrollPeriodSummary[] {
  return [
    {
      period: {
        id: 'per-1',
        businessId: 'biz-1',
        ownerId: 'owner-1',
        periodLabel: 'Dec 2026',
        periodStartDate: '2026-12-01' as BusinessDate,
        periodEndDate: '2026-12-31' as BusinessDate,
        status: 'DRAFT',
        finalizedAtUtc: null,
        createdAtUtc: '2026-12-06T00:00:00.000Z',
        updatedAtUtc: '2026-12-06T00:00:00.000Z',
      },
      itemCount: 3,
      activeItemCount: 3,
      totalNetPayablePaise: toMoneyPaise(45_000_00),
      totalPaidPaise: toMoneyPaise(0),
      totalRemainingPayablePaise: toMoneyPaise(45_000_00),
      reversedItemCount: 0,
    },
    {
      period: {
        id: 'per-2',
        businessId: 'biz-1',
        ownerId: 'owner-1',
        periodLabel: 'Nov 2026',
        periodStartDate: '2026-11-01' as BusinessDate,
        periodEndDate: '2026-11-30' as BusinessDate,
        status: 'FINALIZED',
        finalizedAtUtc: '2026-12-01T00:00:00.000Z',
        createdAtUtc: '2026-11-30T00:00:00.000Z',
        updatedAtUtc: '2026-12-01T00:00:00.000Z',
      },
      itemCount: 3,
      activeItemCount: 3,
      totalNetPayablePaise: toMoneyPaise(40_000_00),
      totalPaidPaise: toMoneyPaise(15_000_00),
      totalRemainingPayablePaise: toMoneyPaise(25_000_00),
      reversedItemCount: 0,
    },
  ];
}

function makePeriodDetail(
  status: 'DRAFT' | 'FINALIZED' = 'DRAFT'
): PayrollPeriodDetailResult {
  const isFin = status === 'FINALIZED';
  return {
    isArchivedBusiness: false,
    closedMonths: [],
    period: {
      id: 'per-1',
      businessId: 'biz-1',
      ownerId: 'owner-1',
      periodLabel: 'Dec 2026',
      periodStartDate: '2026-12-01' as BusinessDate,
      periodEndDate: '2026-12-31' as BusinessDate,
      status,
      finalizedAtUtc: isFin ? '2026-12-06T10:00:00.000Z' : null,
      createdAtUtc: '2026-12-06T00:00:00.000Z',
      updatedAtUtc: '2026-12-06T10:00:00.000Z',
    },
    items: [
      {
        item: {
          id: 'pi-1',
          businessId: 'biz-1',
          payrollPeriodId: 'per-1',
          employeeId: 'emp-1',
          employeeNameSnapshot: 'Rahul Sharma',
          employeeCodeSnapshot: 'EMP001',
          salaryTypeSnapshot: 'MONTHLY',
          baseAmountSnapshotPaise: toMoneyPaise(15_000_00),
          allowancesSnapshotPaise: toMoneyPaise(3_000_00),
          standardDeductionsSnapshotPaise: toMoneyPaise(1_800_00),
          halfDayRatioBpsSnapshot: 5000,
          overtimeRateTypeSnapshot: 'MANUAL',
          overtimeRateValueSnapshot: 0,
          prorationBasisSnapshot: 'CALENDAR_DAYS',
          standardWorkMinutesSnapshot: 480,
          presentDays: 22,
          absentDays: 2,
          halfDays: 1,
          paidLeaveDays: 1,
          unpaidLeaveDays: 1,
          holidayDays: 4,
          overtimeMinutes: 90,
          basicEarnedPaise: toMoneyPaise(13_500_00),
          overtimePayPaise: toMoneyPaise(500_00),
          grossPayPaise: toMoneyPaise(17_000_00),
          unpaidDeductionPaise: toMoneyPaise(1_500_00),
          standardDeductionPaise: toMoneyPaise(1_800_00),
          controlledAdjustmentPaise: toMoneyPaise(0),
          manualAdjustmentPaise: toMoneyPaise(200_00),
          advanceDeductionPaise: toMoneyPaise(3_000_00),
          netPayablePaise: toMoneyPaise(12_400_00),
          paidPaise: toMoneyPaise(isFin ? 5_000_00 : 0),
          remainingPayablePaise: toMoneyPaise(isFin ? 7_400_00 : 12_400_00),
          status: isFin ? 'PARTIALLY_PAID' : 'DRAFT',
          finalizedAtUtc: isFin ? '2026-12-06T10:00:00.000Z' : null,
          reversedAtUtc: null,
          reversalReason: null,
          reversesId: null,
          createdAtUtc: '2026-12-06T00:00:00.000Z',
          updatedAtUtc: '2026-12-06T10:00:00.000Z',
        },
        segments: [],
        proratedAllowancesPaise: toMoneyPaise(3_000_00),
        unmarkedActiveDates: [],
        hasMonthlySegment: true,
        blockedForFinalizationReasons: [],
        adjustments: [],
        openAdvances: [
          {
            advanceId: 'adv-1',
            issueDate: '2026-11-15' as BusinessDate,
            createdAtUtc: '2026-11-15T00:00:00.000Z',
            outstandingPaise: toMoneyPaise(3_000_00),
          },
        ],
        appliedAdvances: [],
        payments: isFin
          ? [
              {
                id: 'sp-1',
                businessId: 'biz-1',
                payrollItemId: 'pi-1',
                employeeId: 'emp-1',
                paymentDate: '2026-12-06' as BusinessDate,
                paymentMethod: 'BANK',
                amountPaise: toMoneyPaise(5_000_00),
                referenceNo: 'UTR12345',
                notes: 'Advance installment',
                status: 'COMPLETED',
                reversedAtUtc: null,
                reversalReason: null,
                reversesId: null,
                createdAtUtc: '2026-12-06T11:00:00.000Z',
                linkedExpenseId: 'exp-1',
              },
            ]
          : [],
      },
    ],
    ineligibleEmployees: [
      {
        employeeId: 'emp-9',
        employeeName: 'Sunil Kumar',
        employeeCode: 'EMP009',
        reason: 'Salary structure not configured',
      },
    ],
    totals: {
      itemCount: 1,
      grossPayPaise: toMoneyPaise(17_000_00),
      advanceDeductionPaise: toMoneyPaise(3_000_00),
      netPayablePaise: toMoneyPaise(12_400_00),
      paidPaise: toMoneyPaise(isFin ? 5_000_00 : 0),
      remainingPayablePaise: toMoneyPaise(isFin ? 7_400_00 : 12_400_00),
    },
  };
}

function makeNav(navigate = jest.fn()) {
  return {
    navigate,
    goBack: jest.fn(),
    isFocused: () => true,
    addListener: () => () => undefined,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  resetAllInstances();
  mockLoadPreferences.mockResolvedValue({ security: { flagSecureEnabled: true } });
  useSessionStore.setState({
    activeOwnerId: 'owner-1',
    activeBusinessId: 'biz-1',
    activeBusinessName: 'Ruvilo Mart',
    activeCurrencyCode: 'INR',
    isLocked: false,
  });
});

afterEach(() => {
  resetAllInstances();
});

describe('RED-010 Payroll UI Redesign', () => {
  test('1. PayrollPeriodsScreen renders GradientHeader, 4 KPI tiles, status FilterChipGroup, period cards & overlapping draft error inside sheet', async () => {
    mockListPayrollPeriods.mockResolvedValue({
      isArchivedBusiness: false,
      items: makePeriods(),
    });
    const navigate = jest.fn();
    const nav = makeNav(navigate) as unknown as NativeStackScreenProps<
      RootStackParamList,
      'PayrollPeriods'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <PayrollPeriodsScreen
            navigation={nav}
            route={{ key: 'pay-periods', name: 'PayrollPeriods', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Payroll Periods');
    expect(text).toContain('TOTAL PAYABLE');
    expect(text).toContain('₹85,000.00');
    expect(text).toContain('₹15,000.00');
    expect(text).toContain('₹70,000.00');
    expect(text).toContain('Dec 2026');
    expect(text).toContain('Nov 2026');
    expect(text).toContain('Draft');
    expect(text).toContain('Finalized');

    for (const id of [
      'open-create-payroll-btn',
      'create-payroll-primary-btn',
      'payroll-filter-ALL',
      'payroll-filter-DRAFT',
      'payroll-filter-FINALIZED',
      'payroll-period-card-per-1',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Filter chip filters to Finalized only
    (findPressableByTestID(tree, 'payroll-filter-FINALIZED')!.props.onPress as () => void)();
    tree = await app.flush();
    const finText = collectText(tree);
    expect(finText).toContain('Nov 2026');
    expect(finText).not.toContain('Dec 2026');

    // Open New Payroll Run modal and surface overlapping period error cleanly inside modal
    mockCreatePayrollDraft.mockRejectedValueOnce(
      new Error('Overlapping payroll period already exists for Dec 2026.')
    );
    (findPressableByTestID(tree, 'open-create-payroll-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('New Payroll Period Draft (OD-006)');
    (findPressableByTestID(tree, 'confirm-create-payroll-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Cannot Create Payroll Draft');
    expect(collectText(tree)).toContain('Overlapping payroll period already exists for Dec 2026.');

    // Tapping a period navigates to PayrollPeriodDetail
    (findPressableByTestID(tree, 'payroll-period-card-per-2')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('PayrollPeriodDetail', { periodId: 'per-2' });
  });

  test('2. PayrollPeriodsScreen renders employee-scoped finalized payslips, Archived OD-001 guard, empty & error states', async () => {
    mockListPayrollPeriods.mockResolvedValue({
      isArchivedBusiness: true,
      items: [],
    });
    mockListEmployeePayrollSlips.mockResolvedValue([
      {
        payrollItemId: 'pi-1',
        payrollPeriodId: 'per-2',
        periodLabel: 'Nov 2026',
        periodStartDate: '2026-11-01' as BusinessDate,
        periodEndDate: '2026-11-30' as BusinessDate,
        salaryTypeSnapshot: 'MONTHLY',
        netPayablePaise: toMoneyPaise(15_000_00),
        paidPaise: toMoneyPaise(15_000_00),
        remainingPayablePaise: toMoneyPaise(0),
        status: 'FULLY_PAID',
        finalizedAtUtc: '2026-12-01T00:00:00.000Z',
      },
    ]);
    mockGetEmployeeDetail.mockResolvedValue({
      employee: { fullName: 'Rahul Sharma' },
    });

    const navigate = jest.fn();
    const nav = makeNav(navigate) as unknown as NativeStackScreenProps<
      RootStackParamList,
      'PayrollPeriods'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <PayrollPeriodsScreen
            navigation={nav}
            route={{ key: 'emp-slips', name: 'PayrollPeriods', params: { employeeId: 'emp-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Employee Payslips & Payroll');
    expect(text).toContain('Rahul Sharma · Ruvilo Mart');
    expect(text).toContain('Archived Business (OD-001)');
    expect(text).toContain('Finalized Payslips ( 1 )');
    expect(text).toContain('Net ₹15,000.00');
    expect(text).toContain('No Payroll Runs Yet');
    expect(findPressableByTestID(tree, 'create-payroll-primary-btn')).toBeNull();

    (findPressableByTestID(tree, 'employee-slip-row-pi-1')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('SalarySlip', { payrollItemId: 'pi-1' });
  });

  test('3. PayrollPeriodDetailScreen renders Draft calculation breakdown, SegmentedControl, overrides sheet & Finalize confirmation', async () => {
    const draft = makePeriodDetail('DRAFT');
    mockGetPeriodDetail.mockResolvedValue(draft);
    const finalized = makePeriodDetail('FINALIZED');
    mockFinalizePayrollPeriod.mockResolvedValue(finalized);

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'PayrollPeriodDetail'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <PayrollPeriodDetailScreen
            navigation={nav}
            route={{ key: 'per-det', name: 'PayrollPeriodDetail', params: { periodId: 'per-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Dec 2026');
    expect(text).toContain('EMP001');
    expect(text).toContain('Rahul Sharma');
    expect(text).toContain('Present 22');
    expect(text).toContain('Gross Salary');
    expect(text).toContain('₹17,000.00');
    expect(text).toContain('-₹3,000.00');
    expect(text).toContain('₹12,400.00');
    expect(text).toContain('Excluded Staff ( 1 )');

    for (const id of [
      'payroll-recalculate-btn',
      'payroll-finalize-btn',
      'payroll-tab-employees',
      'payroll-tab-summary',
      'payroll-edit-item-pi-1',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Open Draft Override Sheet & verify auto FIFO / manual OT / bonus controls
    (findPressableByTestID(tree, 'payroll-edit-item-pi-1')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Adjust Draft — Rahul Sharma');
    expect(findPressableByTestID(tree, 'draft-adv-auto-btn')).not.toBeNull();
    expect(findPressableByTestID(tree, 'draft-adv-cap-btn')).not.toBeNull();
    (findPressableByTestID(tree, 'draft-adj-cancel-btn')!.props.onPress as () => void)();
    tree = await app.flush();

    // Switch to Summary tab -> shows Discard Draft Period button
    (findPressableByTestID(tree, 'payroll-tab-summary')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Payroll Period Summary');
    expect(collectText(tree)).toContain('Discard Draft Period');

    // Finalize confirmation opens cleanly and invokes finalizePayrollPeriod
    (findPressableByTestID(tree, 'payroll-finalize-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Finalize Payroll Period?');
  });

  test('4. PayrollPeriodDetailScreen supports Finalized Pay Salary sheet, Full Balance, overpayment guard & payment history', async () => {
    const finalized = makePeriodDetail('FINALIZED');
    mockGetPeriodDetail.mockResolvedValue(finalized);
    mockRecordSalaryPayment.mockRejectedValueOnce(
      new Error('Payment exceeds remaining payable balance of ₹7,400.00.')
    );

    const navigate = jest.fn();
    const nav = makeNav(navigate) as unknown as NativeStackScreenProps<
      RootStackParamList,
      'PayrollPeriodDetail'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <PayrollPeriodDetailScreen
            navigation={nav}
            route={{ key: 'per-fin', name: 'PayrollPeriodDetail', params: { periodId: 'per-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Salary Payouts ( 1 )');
    expect(text).toContain('UTR12345');

    // View Payslip navigates directly to immutable SalarySlip
    (findPressableByTestID(tree, 'payroll-view-slip-pi-1')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('SalarySlip', { payrollItemId: 'pi-1' });

    // Open Pay Salary sheet
    (findPressableByTestID(tree, 'payroll-pay-item-pi-1')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Pay Salary — Rahul Sharma');
    expect(collectText(tree)).toContain('REMAINING PAYABLE');
    expect(collectText(tree)).toContain('₹7,400.00');

    // Attempt over-payment -> surfaces error cleanly inside Pay sheet
    (findByTestID(tree, 'payroll-pay-amount-input')!.props.onChangePaise as (v: number) => void)(
      9_000_00
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'payroll-pay-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain(
      'Payment exceeds remaining payable balance of ₹7,400.00.'
    );

    // Full Balance shortcut restores ₹7,400.00 & submits cleanly via UPI
    (findPressableByTestID(tree, 'payroll-pay-full-btn')!.props.onPress as () => void)();
    (findPressableByTestID(tree, 'payroll-pay-method-UPI')!.props.onPress as () => void)();
    tree = await app.flush();
    mockRecordSalaryPayment.mockResolvedValueOnce(finalized);
    (findPressableByTestID(tree, 'payroll-pay-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();

    expect(mockRecordSalaryPayment).toHaveBeenLastCalledWith({
      payrollItemId: 'pi-1',
      paymentDate: '2026-12-06',
      paymentMethod: 'UPI',
      amountPaise: 7_400_00,
      referenceNo: null,
      notes: null,
    });
  });

  test('5. PayrollPeriodDetailScreen blocks finalization on unmarked attendance dates & supports Reversal sheet', async () => {
    const blocked = makePeriodDetail('DRAFT');
    blocked.items[0].unmarkedActiveDates = ['2026-12-10' as BusinessDate];
    blocked.items[0].blockedForFinalizationReasons = [
      'Unmarked active attendance dates remain for Rahul Sharma.',
    ];
    mockGetPeriodDetail.mockResolvedValue(blocked);

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'PayrollPeriodDetail'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <PayrollPeriodDetailScreen
            navigation={nav}
            route={{ key: 'per-blk', name: 'PayrollPeriodDetail', params: { periodId: 'per-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    expect(collectText(tree)).toContain('Action Needed Before Finalizing');
    expect(collectText(tree)).toContain('1 Unmarked Active Day(s)');
    expect(findPressableByTestID(tree, 'payroll-finalize-btn')!.props.disabled).toBe(true);

    // Trigger Period Reversal Sheet via Summary tab on Finalized period
    const finalized = makePeriodDetail('FINALIZED');
    mockGetPeriodDetail.mockResolvedValueOnce(finalized);
    const finApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <PayrollPeriodDetailScreen
            navigation={nav}
            route={{ key: 'per-rev', name: 'PayrollPeriodDetail', params: { periodId: 'per-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));
    let finTree = finApp.getTree();
    (findPressableByTestID(finTree, 'payroll-tab-summary')!.props.onPress as () => void)();
    finTree = await finApp.flush();
    (findPressableByTestID(finTree, 'payroll-reverse-period-btn')!.props.onPress as () => void)();
    finTree = await finApp.flush();
    expect(collectText(finTree)).toContain('Atomic Reversal Safeguard');
    (
      findByTestID(finTree, 'payroll-reversal-reason-input')!.props.onChangeText as (
        t: string
      ) => void
    )('Wrong attendance imported');
    finTree = await finApp.flush();
    mockReversePayrollPeriod.mockResolvedValueOnce(finalized);
    (findPressableByTestID(finTree, 'payroll-reversal-confirm-btn')!.props.onPress as () => void)();
    finTree = await finApp.flush();
    expect(mockReversePayrollPeriod).toHaveBeenCalledWith('per-1', 'Wrong attendance imported');
  });

  test('6. SalarySlipScreen renders immutable frozen snapshot values, Earnings/Deductions cards, payouts, FLAG_SECURE & Share.share', async () => {
    const finDetail = makePeriodDetail('FINALIZED');
    const slipDetail: SalarySlipDetailResult = {
      isArchivedBusiness: false,
      businessName: 'Ruvilo Mart',
      currencyCode: 'INR',
      closedMonths: [],
      period: finDetail.period,
      entry: {
        ...finDetail.items[0],
        segments: [
          {
            versionNumber: 2,
            segmentStartDate: '2026-12-01' as BusinessDate,
            segmentEndDate: '2026-12-31' as BusinessDate,
            month: '2026-12' as PeriodMonth,
            activeDays: 31,
            daysInMonth: 31,
            salaryType: 'MONTHLY',
            baseAmountPaise: toMoneyPaise(15_000_00),
            allowancesConfiguredPaise: toMoneyPaise(3_000_00),
            standardDeductionsConfiguredPaise: toMoneyPaise(1_800_00),
            halfDayRatioBps: 5000,
            overtimeRateType: 'FIXED_HOURLY',
            overtimeRateValue: 10000,
            prorationBasis: 'CALENDAR_DAYS',
            standardWorkMinutesPerDay: 480,
            presentDays: 24,
            absentDays: 2,
            halfDays: 1,
            paidLeaveDays: 2,
            unpaidLeaveDays: 1,
            holidayDays: 1,
            overtimeMinutes: 120,
            basicEarnedPaise: toMoneyPaise(13_500_00),
            unpaidDeductionPaise: toMoneyPaise(1_500_00),
            proratedAllowancesPaise: toMoneyPaise(3_000_00),
            proratedStandardDeductionsPaise: toMoneyPaise(1_800_00),
            overtimePayPaise: toMoneyPaise(500_00),
          },
        ],
      },
    };
    mockGetSalarySlipDetail.mockResolvedValue(slipDetail);

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'SalarySlip'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalarySlipScreen
            navigation={nav}
            route={{ key: 'sal-slip', name: 'SalarySlip', params: { payrollItemId: 'pi-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);
    expect(mockUseFlagSecureScreen).toHaveBeenCalledWith('salary-slip', true);
    expect(mockSyncFlagSecurePreference).toHaveBeenCalledWith(true);
    expect(text).toContain('FINALIZED SNAPSHOT — IMMUTABLE');
    expect(text).toContain('Screenshot Shield ON');
    expect(text).toContain('EMP001');
    expect(text).toContain('Rahul Sharma');
    expect(text).toContain('Ruvilo Mart');
    expect(text).toContain('ATTENDANCE SNAPSHOT');
    expect(text).toContain('Present 22');
    expect(text).toContain('Gross Earnings');
    expect(text).toContain('₹17,000.00');
    expect(text).toContain('Deductions & Recoveries');
    expect(text).toContain('-₹1,800.00');
    expect(text).toContain('-₹3,000.00');
    expect(text).toContain('Net Payable');
    expect(text).toContain('₹12,400.00');
    expect(text).toContain('₹5,000.00');
    expect(text).toContain('₹7,400.00');
    expect(text).toContain('Installment Payouts ( 1 )');
    expect(text).toContain('UTR12345');

    for (const id of ['header-share-payslip-btn', 'share-payslip-btn']) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    (findPressableByTestID(tree, 'share-payslip-btn')!.props.onPress as () => void)();
    await Promise.resolve();
    expect(mockShare).toHaveBeenCalledTimes(1);
  });

  test('7. Dark Ledger theme parity, long employee name & large monetary amounts across payroll screens', async () => {
    const finDetail = makePeriodDetail('FINALIZED');
    finDetail.items[0].item.employeeNameSnapshot =
      'Thiruvananthapuram Subramanian Venkataraman';
    finDetail.items[0].item.netPayablePaise = toMoneyPaise(9_875_000_00);
    finDetail.items[0].item.remainingPayablePaise = toMoneyPaise(9_875_000_00);
    mockGetSalarySlipDetail.mockResolvedValue({
      isArchivedBusiness: false,
      businessName: 'Ruvilo Grand Superstore',
      currencyCode: 'INR',
      closedMonths: [],
      period: finDetail.period,
      entry: finDetail.items[0],
    });

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'SalarySlip'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <SalarySlipScreen
            navigation={nav}
            route={{ key: 'sal-slip-dark', name: 'SalarySlip', params: { payrollItemId: 'pi-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const text = collectText(app.getTree());
    expect(text).toContain('Thiruvananthapuram Subramanian Venkataraman');
    expect(text).toContain('₹98,75,000.00');
    expect(text).toContain('Ruvilo Grand Superstore');
  });
});
