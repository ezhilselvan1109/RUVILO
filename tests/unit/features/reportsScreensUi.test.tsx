/* eslint-disable @typescript-eslint/no-require-imports */
import fs from 'node:fs';
import path from 'node:path';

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
let bailoutEligible = false;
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
      if (!ctx) return undefined as T;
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
    useMemo: <T,>(factory: () => T, deps: readonly unknown[]): T => {
      const { instance, index } = getNextHookSlot();
      const slot = instance.hooks[index];
      if (!slot || depsChanged(slot.deps, deps)) {
        instance.hooks[index] = { kind: 'memo', value: factory(), deps };
      }
      return instance.hooks[index].value as T;
    },
    useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T => {
      const { instance, index } = getNextHookSlot();
      const slot = instance.hooks[index];
      if (!slot || depsChanged(slot.deps, deps)) {
        instance.hooks[index] = { kind: 'memo', value: fn, deps };
      }
      return instance.hooks[index].value as T;
    },
    useEffect: (create: () => void | (() => void), deps?: readonly unknown[]): void => {
      const { instance, index } = getNextHookSlot();
      const slot = instance.hooks[index];
      if (!slot || depsChanged(slot.deps, deps)) {
        instance.hooks[index] = {
          kind: 'effect',
          deps,
          cleanup: slot?.cleanup,
        };
        pendingEffects.push({ instance, slotIndex: index, create });
      }
    },
    useId: (): string => {
      const { instance, index } = getNextHookSlot();
      if (!instance.hooks[index]) {
        idCounter += 1;
        instance.hooks[index] = { kind: 'id', value: `rid-${idCounter}` };
      }
      return instance.hooks[index].value as string;
    },
    useSyncExternalStore: <T,>(
      subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T
    ): T => {
      const { instance, index } = getNextHookSlot();
      const snap = getSnapshot();
      const prev = instance.hooks[index];
      if (!prev) {
        const unsub = subscribe(() => {
          treeDirty = true;
        });
        instance.hooks[index] = { kind: 'syncStore', value: snap, unsub };
      } else {
        prev.value = snap;
      }
      return snap;
    },
    useDebugValue: (): void => undefined,
  };
});

jest.mock('react-native', () => {
  const ReactLocal = require('react') as typeof import('react');
  const mkHost = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      ReactLocal.createElement(name, props, props?.children as React.ReactNode);
    Comp.displayName = name;
    return Comp;
  };
  const animatedValue = (v: number) => ({
    setValue: jest.fn(),
    interpolate: jest.fn(() => 0),
    __value: v,
  });
  return {
    Platform: { OS: 'android', select: (spec: Record<string, unknown>) => spec.android ?? spec.default },
    Dimensions: {
      get: () => ({ width: 360, height: 780, scale: 2, fontScale: 1 }),
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    PixelRatio: { get: () => 2, getFontScale: () => 1 },
    Keyboard: {
      dismiss: jest.fn(),
      addListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: jest.fn(async () => true),
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Animated: {
      Value: jest.fn((v: number) => animatedValue(v)),
      View: mkHost('AnimatedView'),
      Text: mkHost('AnimatedText'),
      timing: jest.fn(() => ({ start: (cb?: () => void) => cb?.() })),
      sequence: jest.fn(() => ({ start: (cb?: () => void) => cb?.(), stop: jest.fn() })),
      loop: jest.fn(() => ({ start: jest.fn(), stop: jest.fn() })),
    },
    StatusBar: mkHost('StatusBar'),
    StyleSheet: {
      create: <T,>(s: T): T => s,
      flatten: (styleProp: unknown) => styleProp,
    },
    BackHandler: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    View: mkHost('View'),
    Text: mkHost('Text'),
    TextInput: mkHost('TextInput'),
    Pressable: mkHost('Pressable'),
    ScrollView: mkHost('ScrollView'),
    Modal: mkHost('Modal'),
    Switch: mkHost('Switch'),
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
const mockSyncFlagSecurePreference = jest.fn(async (_enabled: boolean) => true);

jest.mock('@infra/security/FlagSecureService', () => ({
  useFlagSecureScreen: (...args: unknown[]) => mockUseFlagSecureScreen(...args),
  syncFlagSecurePreference: (enabled: boolean) => mockSyncFlagSecurePreference(enabled),
}));

const mockGenerateBusinessReport = jest.fn();
const mockGenerateConsolidatedOwnerReport = jest.fn();
const mockListBusinesses = jest.fn();
const mockExportReport = jest.fn();
const mockLoadPreferences = jest.fn();
const mockSaveThemeMode = jest.fn(async () => undefined);

jest.mock('@app/container', () => ({
  getAppContainer: () => ({
    generateBusinessReport: {
      execute: (...args: unknown[]) => mockGenerateBusinessReport(...args),
    },
    generateConsolidatedOwnerReport: {
      execute: (...args: unknown[]) => mockGenerateConsolidatedOwnerReport(...args),
    },
    businessUseCases: {
      listBusinesses: (...args: unknown[]) => mockListBusinesses(...args),
    },
    exportReport: {
      execute: (...args: unknown[]) => mockExportReport(...args),
    },
    securityUseCases: {
      loadPreferences: (...args: unknown[]) => mockLoadPreferences(...args),
      saveThemeMode: () => mockSaveThemeMode(),
    },
  }),
}));

import React from 'react';
import { parseBusinessDate, parsePeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  buildAttendanceReport,
  buildCashFlowReport,
  buildConsolidatedOwnerReport,
  buildEmployeeReport,
  buildExpenseReport,
  buildIncomeReport,
  buildSalaryAdvanceReport,
  buildSalaryPayrollReport,
  REPORT_NOTICES,
  type ReportScopeMetadata,
} from '@features/reports/domain/reportPolicy';
import { BusinessReportsScreen } from '@features/reports/screens/BusinessReportsScreen';
import { ConsolidatedReportsScreen } from '@features/reports/screens/ConsolidatedReportsScreen';
import { BottomSheetPortalProvider } from '@shared/components/BottomSheetModal';
import { DarkLedgerTokens, ThemeProvider, VioletLightTokens } from '@theme/theme';

interface RenderedNode {
  type: unknown;
  props: Record<string, unknown>;
  children: RenderedNode[];
}

function cleanupInstance(inst: ComponentInstance): void {
  for (const slot of inst.hooks) {
    if (slot.kind === 'effect' && typeof slot.cleanup === 'function') slot.cleanup();
    if (slot.kind === 'syncStore' && typeof slot.unsub === 'function') slot.unsub();
  }
}

function resetAllInstances(): void {
  for (const inst of instanceMap.values()) cleanupInstance(inst);
  instanceMap.clear();
  visitedPaths.clear();
  pendingEffects.length = 0;
  idCounter = 0;
}

function renderElement(node: unknown, pathKey: string): RenderedNode | null {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (typeof node === 'string' || typeof node === 'number') {
    return { type: '#text', props: { value: String(node) }, children: [] };
  }
  if (Array.isArray(node)) {
    return {
      type: 'Fragment',
      props: {},
      children: node
        .map((c, idx) => renderElement(c, `${pathKey}[${idx}]`))
        .filter((x): x is RenderedNode => x !== null),
    };
  }
  if (!React.isValidElement(node)) return null;
  const el = node as React.ReactElement<Record<string, unknown>>;

  if (typeof el.type === 'symbol') {
    return renderElement(el.props.children, `${pathKey}.frag`);
  }

  if (el.type && typeof el.type === 'object' && '$$typeof' in (el.type as Record<string, unknown>)) {
    // React 19 Context / Provider (<Context value={...}> or <Context.Provider value={...}>)
    const rawType = el.type as unknown as Record<string, unknown>;
    const ctxObj = rawType._context ?? rawType;
    const stack = contextStack.get(ctxObj) ?? [];
    stack.push(el.props.value);
    contextStack.set(ctxObj, stack);
    try {
      return renderElement(el.props.children, `${pathKey}.ctxp`);
    } finally {
      stack.pop();
    }
  }

  if (typeof el.type === 'function') {
    let inst = instanceMap.get(pathKey);
    if (!inst || inst.type !== el.type) {
      if (inst) cleanupInstance(inst);
      inst = { type: el.type, hooks: [], cursor: 0 };
      instanceMap.set(pathKey, inst);
    }
    visitedPaths.add(pathKey);
    const prevInst = currentInstance;
    const prevPath = currentPath;
    currentInstance = inst;
    currentPath = pathKey;
    inst.cursor = 0;
    let out: unknown;
    try {
      out = (el.type as (p: Record<string, unknown>) => unknown)(el.props);
    } finally {
      currentInstance = prevInst;
      currentPath = prevPath;
    }
    return renderElement(out, `${pathKey}.c`);
  }

  const childList = React.Children.toArray(el.props.children as React.ReactNode);
  const children = childList
    .map((c, idx) => renderElement(c, `${pathKey}.${String(el.type)}[${idx}]`))
    .filter((x): x is RenderedNode => x !== null);
  return { type: el.type, props: el.props, children };
}

function runPass(factory: () => React.ReactElement): RenderedNode | null {
  let tree: RenderedNode | null = null;
  for (let i = 0; i < 20; i += 1) {
    treeDirty = false;
    bailoutEligible = i > 0;
    void bailoutEligible;
    visitedPaths.clear();
    pendingEffects.length = 0;
    tree = renderElement(factory(), 'root');
    for (const [k, inst] of Array.from(instanceMap.entries())) {
      if (!visitedPaths.has(k)) {
        cleanupInstance(inst);
        instanceMap.delete(k);
      }
    }
    const effects = pendingEffects.splice(0, pendingEffects.length);
    for (const eff of effects) {
      const slot = eff.instance.hooks[eff.slotIndex];
      if (slot && typeof slot.cleanup === 'function') slot.cleanup();
      const cleanup = eff.create();
      if (slot) slot.cleanup = cleanup;
    }
    if (!treeDirty) return tree;
  }
  return tree;
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

async function mountScreen(factory: () => React.ReactElement) {
  resetAllInstances();
  let tree = runPass(factory);
  await flushMicrotasks();
  tree = runPass(factory);
  await flushMicrotasks();
  tree = runPass(factory);
  return {
    getTree: () => tree,
    flush: async () => {
      tree = runPass(factory);
      await flushMicrotasks();
      tree = runPass(factory);
      await flushMicrotasks();
      tree = runPass(factory);
      return tree;
    },
    unmount: () => resetAllInstances(),
  };
}

function findNodes(root: RenderedNode | null, pred: (n: RenderedNode) => boolean): RenderedNode[] {
  if (!root) return [];
  const res: RenderedNode[] = pred(root) ? [root] : [];
  for (const ch of root.children) res.push(...findNodes(ch, pred));
  return res;
}

function findByTestID(root: RenderedNode | null, id: string): RenderedNode | null {
  return findNodes(root, (n) => n.props.testID === id)[0] ?? null;
}

function collectText(root: RenderedNode | null): string[] {
  if (!root) return [];
  if (root.type === '#text') return [String(root.props.value)];
  return root.children.flatMap(collectText);
}

function flattenStyle(styleProp: unknown): Record<string, unknown> {
  const resolved = typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp;
  const arr = Array.isArray(resolved) ? resolved.flat(Infinity) : [resolved];
  return arr.reduce<Record<string, unknown>>(
    (acc, item) => (item && typeof item === 'object' ? { ...acc, ...item } : acc),
    {}
  );
}

function makeScope(status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE'): ReportScopeMetadata {
  return {
    ownerId: 'owner-1',
    businessId: 'biz-1',
    businessName: status === 'ARCHIVED' ? 'Archived Bakery' : 'Beta Bakery',
    businessStatus: status,
    currencyCode: 'INR',
    dateRange: {
      preset: 'MONTHLY',
      startDate: parseBusinessDate('2026-06-01'),
      endDate: parseBusinessDate('2026-06-30'),
      periodMonth: parsePeriodMonth('2026-06'),
    },
  };
}

function makeAllSampleReports(status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE') {
  const scope = makeScope(status);
  return {
    INCOME: buildIncomeReport({
      scope,
      totalActiveIncomePaise: 150_000,
      activeEntryCount: 1,
      reversedCount: 1,
      categories: [{ key: 'cat-inc', label: 'Counter Sales', amountPaise: 150_000, count: 1 }],
      channels: [{ method: 'CASH', amountPaise: 150_000, count: 1 }],
      entries: [
        {
          id: 'inc-entry-1',
          transactionDate: parseBusinessDate('2026-06-10'),
          categoryName: 'Counter Sales',
          paymentMethod: 'CASH',
          description: 'Morning Cash Sales',
          amountPaise: toMoneyPaise(150_000),
        },
      ],
    }),
    EXPENSE: buildExpenseReport({
      scope,
      expenseScope: 'ALL',
      nonSalaryExpensePaise: 40_000,
      paidSalaryExpensePaise: 25_000,
      activeEntryCount: 2,
      reversedCount: 0,
      categories: [
        { key: 'cat-exp', label: 'Supplies', amountPaise: 40_000, count: 1 },
        { key: 'cat-sal', label: 'Salary Payments', amountPaise: 25_000, count: 1 },
      ],
      channels: [
        { method: 'UPI', amountPaise: 40_000, count: 1 },
        { method: 'BANK', amountPaise: 25_000, count: 1 },
      ],
      entries: [
        {
          id: 'exp-entry-1',
          transactionDate: parseBusinessDate('2026-06-11'),
          categoryName: 'Supplies',
          paymentMethod: 'UPI',
          description: 'Flour Bag',
          amountPaise: toMoneyPaise(40_000),
          salaryPaymentId: null,
          isSalaryLinked: false,
        },
        {
          id: 'exp-entry-2',
          transactionDate: parseBusinessDate('2026-06-12'),
          categoryName: 'Salary Payments',
          paymentMethod: 'BANK',
          description: 'Staff Salary Payout',
          amountPaise: toMoneyPaise(25_000),
          salaryPaymentId: 'sal-pay-1',
          isSalaryLinked: true,
        },
      ],
    }),
    CASH_FLOW: buildCashFlowReport({
      scope,
      openingCashBalancePaise: 50_000,
      cumulativeNetByMethod: { CASH: 160_000, UPI: -40_000, BANK: 0, CARD: 0 },
      periodPaymentAggregates: [
        { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 150_000 },
        { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 40_000 },
      ],
      activeIncomePaise: 150_000,
      nonSalaryExpensePaise: 40_000,
      paidSalaryExpensePaise: 25_000,
      payableSalariesPaise: 30_000,
      dailyMovements: [
        { date: parseBusinessDate('2026-06-10'), cashInflowPaise: 150_000, cashOutflowPaise: 40_000 },
      ],
    }),
    EMPLOYEE: buildEmployeeReport({
      scope,
      rows: [
        {
          employeeId: 'emp-1',
          employeeCode: 'EMP01',
          fullName: 'Karthik Rajan',
          roleTitle: 'Baker',
          status: 'ACTIVE',
          joiningDate: parseBusinessDate('2026-06-01'),
          exitDate: null,
          salaryType: 'DAILY',
          openAdvanceCount: 1,
          openAdvanceOutstandingPaise: 10_000,
        },
      ],
    }),
    ATTENDANCE: buildAttendanceReport({
      scope,
      rows: [
        {
          employeeId: 'emp-1',
          employeeCode: 'EMP01',
          fullName: 'Karthik Rajan',
          employeeStatus: 'ACTIVE',
          presentCount: 20,
          absentCount: 1,
          halfDayCount: 1,
          paidLeaveCount: 2,
          unpaidLeaveCount: 0,
          holidayCount: 2,
          overtimeMinutes: 120,
          unmarkedDaysCount: 0,
          correctionCount: 1,
        },
      ],
    }),
    SALARY_PAYROLL: buildSalaryPayrollReport({
      scope,
      rows: [
        {
          payrollItemId: 'pi-100',
          payrollPeriodId: 'pp-10',
          periodLabel: 'June Cycle',
          periodStartDate: parseBusinessDate('2026-06-01'),
          periodEndDate: parseBusinessDate('2026-06-15'),
          periodStatus: 'PARTIALLY_PAID',
          employeeId: 'emp-1',
          employeeCodeSnapshot: 'EMP01',
          employeeNameSnapshot: 'Karthik Rajan',
          status: 'PARTIALLY_PAID',
          finalizedAtUtc: '2026-06-16T08:00:00Z',
          basicEarnedPaise: 60_000,
          overtimePayPaise: 0,
          grossPayPaise: 60_000,
          unpaidDeductionPaise: 0,
          standardDeductionPaise: 0,
          controlledAdjustmentPaise: 0,
          manualAdjustmentPaise: 0,
          advanceDeductionPaise: 5_000,
          netPayablePaise: 55_000,
          paidPaise: 25_000,
          remainingPayablePaise: 30_000,
        },
      ],
    }),
    SALARY_ADVANCE: buildSalaryAdvanceReport({
      scope,
      rows: [
        {
          advanceId: 'adv-1',
          employeeId: 'emp-1',
          employeeCode: 'EMP01',
          employeeName: 'Karthik Rajan',
          issueDate: parseBusinessDate('2026-06-05'),
          paymentMethod: 'CASH',
          status: 'PARTIALLY_REPAID',
          principalPaise: 15_000,
          manualRepaidPaise: 5_000,
          payrollDeductedPaise: 0,
          repaidPaise: 5_000,
          outstandingPaise: 10_000,
        },
      ],
    }),
  };
}

describe('W4-F11 F11-T06 — BusinessReportsScreen UI (SCR-22)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAllInstances();
    useSessionStore.getState().resetSessionState();
    useSessionStore.getState().setDatabaseReady(3, '4.7.0');
    useSessionStore.getState().setActiveOwner('owner-1', 'Ezhil');
    useSessionStore.getState().setActiveBusiness('biz-1', 'Beta Bakery', 'INR');
    useSessionStore.getState().setLocked(false);

    mockLoadPreferences.mockResolvedValue({
      themeMode: 'light',
      security: { biometricEnabled: false, autoLockTimeoutSec: 0, flagSecureEnabled: true },
    });

    const fixtures = makeAllSampleReports('ACTIVE');
    mockGenerateBusinessReport.mockImplementation(async (req: { reportType: keyof typeof fixtures }) => {
      return fixtures[req.reportType];
    });
    mockExportReport.mockResolvedValue({
      status: 'SHARED',
      format: 'PDF',
      delivery: 'SHARE_SHEET',
      fileName: 'RUVILO_Beta_Bakery_INCOME.pdf',
      staleCleanedCount: 0,
    });
  });

  test('renders all 7 SCR-22 report types, date presets, Option B drilldown routes, Export modal, FLAG_SECURE on Salary mode, and Light/Dark tokens with >= 48 dp targets', async () => {
    const onOpenIncome = jest.fn();
    const onOpenExpense = jest.fn();
    const onOpenSlip = jest.fn();

    const app = await mountScreen(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(BusinessReportsScreen, {
            onOpenIncomeDetail: onOpenIncome,
            onOpenExpenseDetail: onOpenExpense,
            onOpenSalarySlip: onOpenSlip,
          }),
        }),
      })
    );

    // 1. Income Report + IncomeDetail drilldown
    let tree = app.getTree();
    expect(findByTestID(tree, 'report-section-income')).toBeTruthy();
    expect(collectText(tree).join(' ')).toContain('Morning Cash Sales');
    expect(mockUseFlagSecureScreen).toHaveBeenLastCalledWith('reports-salary-payroll', false);

    // Check touch targets (>= 48 dp) on report type chips
    const typeChipsGroup = findByTestID(tree, 'business-report-type-chips');
    for (const p of findNodes(typeChipsGroup, (n) => n.type === 'Pressable')) {
      expect(flattenStyle(p.props.style).minHeight).toBeGreaterThanOrEqual(48);
    }

    const incomeRow = findByTestID(tree, 'income-report-entry-inc-entry-1')!;
    expect(incomeRow).toBeTruthy();
    (incomeRow.props.onPress as () => void)();
    expect(onOpenIncome).toHaveBeenCalledWith('inc-entry-1');

    // 2. Expense Report + ExpenseDetail drilldown
    (findByTestID(tree, 'report-type-chip-EXPENSE')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-section-expense')).toBeTruthy();
    expect(collectText(tree).join(' ')).toContain('Flour Bag');
    (findByTestID(tree, 'expense-report-entry-exp-entry-1')!.props.onPress as () => void)();
    expect(onOpenExpense).toHaveBeenCalledWith('exp-entry-1');

    // 3. Cash Flow Report + FIN-REC-001 separation labels
    (findByTestID(tree, 'report-type-chip-CASH_FLOW')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-section-cash-flow')).toBeTruthy();
    const cashFlowText = collectText(tree).join(' ');
    expect(cashFlowText).toContain('Opening Cash');
    expect(cashFlowText).toContain('Closing Cash');
    expect(cashFlowText).toContain('Operating Surplus');
    expect(cashFlowText).toContain('Cash-Basis Net Profit');
    expect(cashFlowText).toContain('Payable Salaries');

    // 4. Employee Report (strictly text-only CodeBadge, zero avatars)
    (findByTestID(tree, 'report-type-chip-EMPLOYEE')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-section-employee')).toBeTruthy();
    expect(collectText(tree).join(' ')).toContain('Karthik Rajan');
    expect(collectText(tree).join(' ')).toContain('EMP01');

    // 5. Attendance Report
    (findByTestID(tree, 'report-type-chip-ATTENDANCE')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-section-attendance')).toBeTruthy();
    expect(collectText(tree).join(' ')).toContain('1 Corrections');

    // 6. Salary & Payroll Report -> activates FLAG_SECURE + opens SalarySlip Option B
    (findByTestID(tree, 'report-type-chip-SALARY_PAYROLL')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-section-salary-payroll')).toBeTruthy();
    expect(mockUseFlagSecureScreen).toHaveBeenLastCalledWith('reports-salary-payroll', true);
    expect(mockSyncFlagSecurePreference).toHaveBeenCalledWith(true);

    const slipRow = findByTestID(tree, 'salary-report-slip-pi-100')!;
    expect(flattenStyle(slipRow.props.style).minHeight).toBeGreaterThanOrEqual(48);
    (slipRow.props.onPress as () => void)();
    expect(onOpenSlip).toHaveBeenCalledWith('pi-100');

    // 7. Salary Advance Report -> deactivates FLAG_SECURE
    (findByTestID(tree, 'report-type-chip-SALARY_ADVANCE')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-section-salary-advance')).toBeTruthy();
    expect(mockUseFlagSecureScreen).toHaveBeenLastCalledWith('reports-salary-payroll', false);

    // Date presets: switch to CUSTOM -> verify GenerateBusinessReportUseCase receives CUSTOM range
    (findByTestID(tree, 'report-preset-custom')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-custom-start-picker')).toBeTruthy();
    expect(findByTestID(tree, 'report-custom-end-picker')).toBeTruthy();
    expect(mockGenerateBusinessReport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dateRange: expect.objectContaining({ preset: 'CUSTOM' }),
      })
    );

    // Export modal flow (PDF/CSV + Share/Downloads)
    (findByTestID(tree, 'business-reports-export-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-export-sheet')).toBeTruthy();
    (findByTestID(tree, 'report-export-format-csv')!.props.onPress as () => void)();
    (findByTestID(tree, 'report-export-delivery-save')!.props.onPress as () => void)();
    tree = await app.flush();
    (findByTestID(tree, 'report-export-confirm-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockExportReport).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'CSV',
        delivery: 'SAVE_TO_DOWNLOADS',
      })
    );
    app.unmount();

    // Verify Dark Ledger theme renders cleanly
    const darkApp = await mountScreen(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(BusinessReportsScreen, {
            onOpenIncomeDetail: jest.fn(),
            onOpenExpenseDetail: jest.fn(),
            onOpenSalarySlip: jest.fn(),
          }),
        }),
      })
    );
    const darkPage = findByTestID(darkApp.getTree(), 'business-reports-screen');
    expect(flattenStyle(darkPage?.props.style).backgroundColor).toBe(
      DarkLedgerTokens.colors.background
    );
    expect(VioletLightTokens.colors.background).not.toBe(DarkLedgerTokens.colors.background);
    darkApp.unmount();
  });

  test('enforces !isLocked guard, archived business banner, invalid-date/error retry state, and static UI hygiene rules', async () => {
    // Locked state must never invoke GenerateBusinessReportUseCase
    useSessionStore.getState().setLocked(true);
    const lockedApp = await mountScreen(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(BusinessReportsScreen, {
            onOpenIncomeDetail: jest.fn(),
            onOpenExpenseDetail: jest.fn(),
            onOpenSalarySlip: jest.fn(),
          }),
        }),
      })
    );
    expect(mockGenerateBusinessReport).not.toHaveBeenCalled();
    expect(findByTestID(lockedApp.getTree(), 'business-reports-locked-state')).toBeTruthy();
    lockedApp.unmount();

    // Unlocked Archived Business state (OD-001) + error retry recovery
    useSessionStore.getState().setLocked(false);
    const archivedFixtures = makeAllSampleReports('ARCHIVED');
    mockGenerateBusinessReport.mockRejectedValueOnce(
      new Error('Report endDate cannot be earlier than startDate.')
    );
    mockGenerateBusinessReport.mockResolvedValueOnce(archivedFixtures.INCOME);

    const errApp = await mountScreen(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(BusinessReportsScreen, {
            onOpenIncomeDetail: jest.fn(),
            onOpenExpenseDetail: jest.fn(),
            onOpenSalarySlip: jest.fn(),
          }),
        }),
      })
    );
    expect(findByTestID(errApp.getTree(), 'business-reports-error-banner')).toBeTruthy();
    expect(collectText(errApp.getTree()).join(' ')).toContain(
      'Report endDate cannot be earlier than startDate.'
    );

    (findByTestID(errApp.getTree(), 'business-reports-retry-btn')!.props.onPress as () => void)();
    const recoveredTree = await errApp.flush();
    expect(findByTestID(recoveredTree, 'business-reports-archived-banner')).toBeTruthy();
    expect(findByTestID(recoveredTree, 'reports-archived-pill')).toBeTruthy();
    errApp.unmount();

    // Verify zero hardcoded hex/rgba colors & zero repository imports inside reports screens/components
    const repoRoot = path.resolve(__dirname, '../../..');
    const scanDirs = [
      path.join(repoRoot, 'src/features/reports/components'),
      path.join(repoRoot, 'src/features/reports/screens'),
    ];
    for (const dir of scanDirs) {
      for (const file of fs.readdirSync(dir)) {
        const src = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}|rgba?\(/);
        expect(src).not.toMatch(/\b(getInitials|profilePic)\b/);
        expect(src).not.toMatch(/from\s+['"][^'"]*repositories/);
      }
    }
  });
});

describe('W4-F11 F11-T07 — ConsolidatedReportsScreen UI (SCR-23)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAllInstances();
    useSessionStore.getState().resetSessionState();
    useSessionStore.getState().setDatabaseReady(3, '4.7.0');
    useSessionStore.getState().setActiveOwner('owner-A', 'Arjun Owner');
    useSessionStore.getState().setActiveBusiness('biz-inr-1', 'Alpha Mart', 'INR');
    useSessionStore.getState().setLocked(false);

    mockLoadPreferences.mockResolvedValue({
      themeMode: 'light',
      security: { biometricEnabled: false, autoLockTimeoutSec: 0, flagSecureEnabled: true },
    });

    mockListBusinesses.mockResolvedValue([
      { id: 'biz-inr-1', name: 'Alpha Mart', currencyCode: 'INR', status: 'ACTIVE' },
      { id: 'biz-inr-arch', name: 'Legacy Shop', currencyCode: 'INR', status: 'ARCHIVED' },
      { id: 'biz-usd-1', name: 'Global US Desk', currencyCode: 'USD', status: 'ACTIVE' },
    ]);

    const baseBusinesses = [
      {
        ownerId: 'owner-A',
        businessId: 'biz-inr-1',
        businessName: 'Alpha Mart',
        businessStatus: 'ACTIVE' as const,
        currencyCode: 'INR',
        activeIncomePaise: 500_000,
        nonSalaryExpensePaise: 100_000,
        paidSalaryExpensePaise: 50_000,
        endingCashBalancePaise: 400_000,
        payableSalariesPaise: 20_000,
        payrollNetPayablePaise: 70_000,
        openAdvanceOutstandingPaise: 10_000,
      },
      {
        ownerId: 'owner-A',
        businessId: 'biz-inr-arch',
        businessName: 'Legacy Shop',
        businessStatus: 'ARCHIVED' as const,
        currencyCode: 'INR',
        activeIncomePaise: 100_000,
        nonSalaryExpensePaise: 40_000,
        paidSalaryExpensePaise: 0,
        endingCashBalancePaise: 60_000,
        payableSalariesPaise: 0,
        payrollNetPayablePaise: 0,
        openAdvanceOutstandingPaise: 0,
      },
      {
        ownerId: 'owner-A',
        businessId: 'biz-usd-1',
        businessName: 'Global US Desk',
        businessStatus: 'ACTIVE' as const,
        currencyCode: 'USD',
        activeIncomePaise: 200_000,
        nonSalaryExpensePaise: 50_000,
        paidSalaryExpensePaise: 25_000,
        endingCashBalancePaise: 125_000,
        payableSalariesPaise: 10_000,
        payrollNetPayablePaise: 35_000,
        openAdvanceOutstandingPaise: 0,
      },
    ];

    mockGenerateConsolidatedOwnerReport.mockImplementation(
      async (req: { selectedBusinessIds?: string[] }) =>
        buildConsolidatedOwnerReport({
          ownerId: 'owner-A',
          ownerName: 'Arjun Owner',
          dateRange: {
            preset: 'MONTHLY',
            startDate: parseBusinessDate('2026-06-01'),
            endDate: parseBusinessDate('2026-06-30'),
            periodMonth: parsePeriodMonth('2026-06'),
          },
          businesses: baseBusinesses,
          selectedBusinessIds: req.selectedBusinessIds,
        })
    );

    mockExportReport.mockResolvedValue({
      status: 'SHARED',
      format: 'PDF',
      delivery: 'SHARE_SHEET',
      fileName: 'RUVILO_Arjun_Owner_OWNER_CONSOLIDATED.pdf',
      staleCleanedCount: 0,
    });
  });

  test('renders separate INR/USD cards without cross-currency mixing, Archived badge, subset filtering, owner-switch selection reset, FLAG_SECURE, export, Dark Ledger parity, and zero RootStack routes', async () => {
    const app = await mountScreen(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(ConsolidatedReportsScreen, {}),
        }),
      })
    );

    let tree = app.getTree();
    expect(findByTestID(tree, 'consolidated-reports-screen')).toBeTruthy();
    expect(findByTestID(tree, 'consolidated-multi-currency-banner')).toBeTruthy();
    expect(collectText(tree).join(' ')).toContain(REPORT_NOTICES.OD_010_MULTI_CURRENCY);
    expect(findByTestID(tree, 'consolidated-currency-group-INR')).toBeTruthy();
    expect(findByTestID(tree, 'consolidated-currency-group-USD')).toBeTruthy();
    expect(findByTestID(tree, 'consolidated-biz-status-biz-inr-arch')).toBeTruthy();
    expect(collectText(findByTestID(tree, 'consolidated-biz-status-biz-inr-arch')).join(' ')).toBe(
      'Archived'
    );
    expect(mockUseFlagSecureScreen).toHaveBeenLastCalledWith('reports-consolidated-salary', true);
    expect(mockSyncFlagSecurePreference).toHaveBeenCalledWith(true);

    // INR & USD stay strictly separated (INR income = ₹6,000.00; USD income = $2,000.00; never 8,000 combined)
    const inrText = collectText(findByTestID(tree, 'consolidated-currency-group-INR')).join(' ');
    const usdText = collectText(findByTestID(tree, 'consolidated-currency-group-USD')).join(' ');
    expect(inrText).toContain('6,000.00');
    expect(usdText).toContain('2,000.00');
    expect(collectText(tree).join(' ')).not.toContain('8,000.00');

    // Touch targets >= 48 dp on selector chips
    const selector = findByTestID(tree, 'consolidated-business-selector');
    for (const p of findNodes(selector, (n) => n.type === 'Pressable')) {
      expect(flattenStyle(p.props.style).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Subset selection: pick only USD business -> hides INR group and clears OD-010 banner
    (findByTestID(tree, 'consolidated-biz-chip-biz-usd-1')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockGenerateConsolidatedOwnerReport).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectedBusinessIds: ['biz-usd-1'] })
    );
    expect(findByTestID(tree, 'consolidated-currency-group-USD')).toBeTruthy();
    expect(findByTestID(tree, 'consolidated-currency-group-INR')).toBeNull();
    expect(findByTestID(tree, 'consolidated-multi-currency-banner')).toBeNull();

    // Owner switch resets selectedBusinessIds cleanly before querying for Owner B
    mockListBusinesses.mockResolvedValueOnce([
      { id: 'biz-b-1', name: 'Owner B Store', currencyCode: 'INR', status: 'ACTIVE' },
    ]);
    mockGenerateConsolidatedOwnerReport.mockResolvedValueOnce(
      buildConsolidatedOwnerReport({
        ownerId: 'owner-B',
        ownerName: 'Vikram Owner',
        dateRange: {
          preset: 'MONTHLY',
          startDate: parseBusinessDate('2026-06-01'),
          endDate: parseBusinessDate('2026-06-30'),
          periodMonth: parsePeriodMonth('2026-06'),
        },
        businesses: [
          {
            ownerId: 'owner-B',
            businessId: 'biz-b-1',
            businessName: 'Owner B Store',
            businessStatus: 'ACTIVE',
            currencyCode: 'INR',
            activeIncomePaise: 90_000,
            nonSalaryExpensePaise: 10_000,
            paidSalaryExpensePaise: 0,
            endingCashBalancePaise: 80_000,
            payableSalariesPaise: 0,
            payrollNetPayablePaise: 0,
            openAdvanceOutstandingPaise: 0,
          },
        ],
      })
    );
    useSessionStore.getState().setActiveOwner('owner-B', 'Vikram Owner');
    tree = await app.flush();
    expect(mockGenerateConsolidatedOwnerReport).toHaveBeenLastCalledWith(
      expect.objectContaining({ selectedBusinessIds: undefined })
    );
    expect(collectText(tree).join(' ')).toContain('Owner B Store');

    // Export sheet works on consolidated report
    (findByTestID(tree, 'consolidated-reports-export-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'report-export-sheet')).toBeTruthy();
    (findByTestID(tree, 'report-export-confirm-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockExportReport).toHaveBeenCalledWith(
      expect.objectContaining({
        report: expect.objectContaining({ reportType: 'OWNER_CONSOLIDATED' }),
      })
    );
    app.unmount();

    // Empty owner workspace + Dark Ledger parity + zero RootStack ConsolidatedReports route
    mockListBusinesses.mockResolvedValueOnce([]);
    mockGenerateConsolidatedOwnerReport.mockResolvedValueOnce(
      buildConsolidatedOwnerReport({
        ownerId: 'owner-empty',
        ownerName: 'Empty Owner',
        dateRange: {
          preset: 'MONTHLY',
          startDate: parseBusinessDate('2026-06-01'),
          endDate: parseBusinessDate('2026-06-30'),
          periodMonth: parsePeriodMonth('2026-06'),
        },
        businesses: [],
      })
    );
    useSessionStore.getState().setActiveOwner('owner-empty', 'Empty Owner');
    const emptyDarkApp = await mountScreen(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(ConsolidatedReportsScreen, {}),
        }),
      })
    );
    const darkScreen = findByTestID(emptyDarkApp.getTree(), 'consolidated-reports-screen');
    expect(flattenStyle(darkScreen?.props.style).backgroundColor).toBe(
      DarkLedgerTokens.colors.background
    );
    expect(findByTestID(emptyDarkApp.getTree(), 'consolidated-reports-empty')).toBeTruthy();
    emptyDarkApp.unmount();

    const navTypes = fs.readFileSync(
      path.resolve(__dirname, '../../../src/navigation/types.ts'),
      'utf8'
    );
    expect(navTypes).not.toContain('ConsolidatedReports');
  });
});
