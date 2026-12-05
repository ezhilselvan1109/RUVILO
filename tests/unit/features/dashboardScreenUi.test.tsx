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
  if (prevDeps === undefined || nextDeps === undefined) {
    return true;
  }
  if (prevDeps.length !== nextDeps.length) {
    return true;
  }
  for (let i = 0; i < prevDeps.length; i += 1) {
    if (!Object.is(prevDeps[i], nextDeps[i])) {
      return true;
    }
  }
  return false;
}

function getNextHookSlot(): { instance: ComponentInstance; index: number } {
  if (!currentInstance) {
    throw new Error('Hooks can only be called inside a rendered component.');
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
        instance.hooks[index] = {
          kind: 'ref',
          value: { current: initial },
        };
      }
      return instance.hooks[index].value as { current: T };
    },
    useMemo: <T,>(factory: () => T, deps?: readonly unknown[]): T => {
      const { instance, index } = getNextHookSlot();
      const prev = instance.hooks[index];
      if (!prev || depsChanged(prev.deps, deps)) {
        instance.hooks[index] = {
          kind: 'memo',
          value: factory(),
          deps,
        };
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
        instance.hooks[index] = {
          kind: 'memo',
          value: fn,
          deps,
        };
      }
      return instance.hooks[index].value as T;
    },
    useEffect: (create: () => void | (() => void), deps?: readonly unknown[]) => {
      const { instance, index } = getNextHookSlot();
      const prev = instance.hooks[index];
      if (!prev || depsChanged(prev.deps, deps)) {
        instance.hooks[index] = {
          kind: 'effect',
          deps,
          cleanup: prev?.cleanup,
        };
        pendingEffects.push({ instance, slotIndex: index, create });
      }
    },
    useId: (): string => {
      const { instance, index } = getNextHookSlot();
      if (!instance.hooks[index]) {
        idCounter += 1;
        instance.hooks[index] = {
          kind: 'id',
          value: `:ruvilo-${idCounter}:`,
        };
      }
      return instance.hooks[index].value as string;
    },
    useSyncExternalStore: <T,>(
      subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T
    ): T => {
      const { instance, index } = getNextHookSlot();
      const currentSnap = getSnapshot();
      if (!instance.hooks[index]) {
        const slot: HookSlot = {
          kind: 'syncStore',
          value: currentSnap,
        };
        slot.unsub = subscribe(() => {
          const latest = getSnapshot();
          if (!Object.is(slot.value, latest)) {
            slot.value = latest;
            treeDirty = true;
          }
        });
        instance.hooks[index] = slot;
      } else {
        instance.hooks[index].value = currentSnap;
      }
      return currentSnap;
    },
    useDebugValue: () => undefined,
  };
});

jest.mock('react-native', () => {
  const ReactLocal = require('react') as typeof import('react');
  const mk = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      ReactLocal.createElement(name, props, props?.children as React.ReactNode);
    Comp.displayName = name;
    return Comp;
  };
  const Modal = (props: Record<string, unknown>) =>
    props.visible
      ? ReactLocal.createElement('Modal', props, props.children as React.ReactNode)
      : null;
  Modal.displayName = 'Modal';

  return {
    View: mk('View'),
    Text: mk('Text'),
    TextInput: mk('TextInput'),
    Pressable: mk('Pressable'),
    ScrollView: mk('ScrollView'),
    Modal,
    ActivityIndicator: mk('ActivityIndicator'),
    KeyboardAvoidingView: mk('KeyboardAvoidingView'),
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
    SafeAreaInsetsContext: ReactLocal.createContext({ top: 0, bottom: 0, left: 0, right: 0 }),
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

const mockGetDashboardSnapshotExecute = jest.fn();
const mockIsAppLockEnabled = jest.fn();
const mockListBusinessCategories = jest.fn();
const mockLoadPreferences = jest.fn();
const mockGetBiometricCapability = jest.fn();
const mockListOwnersWithCounts = jest.fn();
const mockSwitchActiveOwner = jest.fn();
const mockListBusinesses = jest.fn();
const mockSwitchActiveBusiness = jest.fn();
const mockGetCryptoProviderName = jest.fn();
const mockCryptoProvider = { tag: 'mock-crypto-provider' };

const mockAppContainer = {
  getDashboardSnapshot: {
    execute: mockGetDashboardSnapshotExecute,
  },
  securityUseCases: {
    isAppLockEnabled: mockIsAppLockEnabled,
    listBusinessCategories: mockListBusinessCategories,
    loadPreferences: mockLoadPreferences,
    getBiometricCapability: mockGetBiometricCapability,
    setupOrChangePin: jest.fn(),
    disableAppLock: jest.fn(),
    updateSecurityPreferences: jest.fn(),
    saveThemeMode: jest.fn(),
    createCustomCategory: jest.fn(),
    toggleCategoryStatus: jest.fn(),
    resetLocalWorkspaceData: jest.fn(),
  },
  ownerUseCases: {
    listOwnersWithCounts: mockListOwnersWithCounts,
    switchActiveOwner: mockSwitchActiveOwner,
  },
  businessUseCases: {
    listBusinesses: mockListBusinesses,
    switchActiveBusiness: mockSwitchActiveBusiness,
  },
  backupCoordinator: {
    getCryptoProviderName: mockGetCryptoProviderName,
  },
  cryptoProvider: mockCryptoProvider,
};

jest.mock('@app/container', () => ({
  getAppContainer: () => mockAppContainer,
}));

const mockRunProductionCryptoVerification = jest.fn();
jest.mock('@infra/crypto/NativeCryptoSelfTest', () => ({
  runProductionCryptoVerification: (...args: unknown[]) =>
    mockRunProductionCryptoVerification(...args),
}));

jest.mock('@infra/security/FlagSecureService', () => ({
  syncFlagSecurePreference: jest.fn(async () => true),
  useFlagSecureScreen: jest.fn(),
}));

jest.mock('@features/employees/screens/EmployeeDirectoryScreen', () => {
  const ReactLocal = require('react') as typeof import('react');
  return {
    EmployeeDirectoryScreen: (props: Record<string, unknown>) =>
      ReactLocal.createElement('EmployeeDirectoryScreen', props),
  };
});

jest.mock('@features/income/screens/MoneyOverviewScreen', () => {
  const ReactLocal = require('react') as typeof import('react');
  return {
    MoneyOverviewScreen: (props: Record<string, unknown>) =>
      ReactLocal.createElement('MoneyOverviewScreen', props),
  };
});

jest.mock('@features/settings/screens/AppLockScreen', () => {
  const ReactLocal = require('react') as typeof import('react');
  return {
    AppLockScreen: (props: Record<string, unknown>) =>
      props.visible ? ReactLocal.createElement('AppLockScreen', props) : null,
  };
});

import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BusinessDate } from '@core/domain/BusinessDate';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import {
  computeDashboardSnapshot,
  type DashboardRecentActivityInput,
  type DashboardTodayAttendanceInput,
} from '@features/dashboard/domain/dashboardPolicy';
import type { DashboardSnapshotQueryResult } from '@features/dashboard/use-cases/GetDashboardSnapshotUseCase';
import { DashboardScreen } from '@features/dashboard/screens/DashboardScreen';
import { SettingsHubScreen } from '@features/settings/screens/SettingsHubScreen';
import { WorkspaceShellScreen } from '@navigation/WorkspaceShellScreen';
import type { RootStackParamList } from '@navigation/types';
import { DarkLedgerTokens, DaylightLightTokens, ThemeProvider } from '@theme/theme';

interface RenderedNode {
  type: unknown;
  props: Record<string, unknown>;
  children: RenderedNode[];
}

function cleanupInstance(instance: ComponentInstance): void {
  for (const slot of instance.hooks) {
    if (slot.kind === 'effect' && typeof slot.cleanup === 'function') {
      slot.cleanup();
    }
    if (slot.kind === 'syncStore' && typeof slot.unsub === 'function') {
      slot.unsub();
    }
  }
}

function resetAllInstances(): void {
  for (const instance of instanceMap.values()) {
    cleanupInstance(instance);
  }
  instanceMap.clear();
  visitedPaths.clear();
  pendingEffects.length = 0;
  contextStack.clear();
  currentInstance = null;
  currentPath = 'root';
  treeDirty = false;
}

function isContextProviderType(typeVal: unknown): boolean {
  if (typeof typeVal !== 'object' || typeVal === null) {
    return false;
  }
  const rec = typeVal as Record<string, unknown>;
  return '_currentValue' in rec || rec.$$typeof === Symbol.for('react.context');
}

function renderElement(node: unknown, path: string): RenderedNode | null {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return null;
  }
  if (typeof node === 'string' || typeof node === 'number') {
    return { type: '#text', props: { value: String(node) }, children: [] };
  }
  if (Array.isArray(node)) {
    const children: RenderedNode[] = [];
    for (let i = 0; i < node.length; i += 1) {
      const child = renderElement(node[i], `${path}[${i}]`);
      if (child) {
        children.push(child);
      }
    }
    return { type: 'Fragment', props: {}, children };
  }
  if (!React.isValidElement(node)) {
    return null;
  }

  const el = node as React.ReactElement<Record<string, unknown>>;
  if (el.type === React.Fragment) {
    const rawChildren = Array.isArray(el.props.children)
      ? el.props.children
      : [el.props.children];
    const children: RenderedNode[] = [];
    rawChildren.forEach((child, idx) => {
      const childKey =
        React.isValidElement(child) && child.key !== null ? `k:${String(child.key)}` : `i:${idx}`;
      const rendered = renderElement(child, `${path}.frag.${childKey}`);
      if (rendered) {
        children.push(rendered);
      }
    });
    return { type: 'Fragment', props: {}, children };
  }

  if (isContextProviderType(el.type)) {
    const ctx = el.type;
    const stack = contextStack.get(ctx) ?? [];
    stack.push(el.props.value);
    contextStack.set(ctx, stack);
    try {
      return renderElement(el.props.children, `${path}.ctx`);
    } finally {
      stack.pop();
    }
  }

  if (typeof el.type === 'function') {
    const fn = el.type as (p: Record<string, unknown>) => unknown;
    let instance = instanceMap.get(path);
    if (!instance || instance.type !== fn) {
      if (instance) {
        cleanupInstance(instance);
      }
      instance = { type: fn, hooks: [], cursor: 0 };
      instanceMap.set(path, instance);
    }
    visitedPaths.add(path);

    const prevInstance = currentInstance;
    const prevPath = currentPath;
    currentInstance = instance;
    currentPath = path;
    instance.cursor = 0;

    let output: unknown;
    try {
      output = fn(el.props);
    } finally {
      currentInstance = prevInstance;
      currentPath = prevPath;
    }
    return renderElement(output, `${path}.c`);
  }

  const rawChildren = Array.isArray(el.props.children)
    ? el.props.children
    : [el.props.children];
  const children: RenderedNode[] = [];
  rawChildren.forEach((child, idx) => {
    const childKey =
      React.isValidElement(child) && child.key !== null ? `k:${String(child.key)}` : `i:${idx}`;
    const rendered = renderElement(child, `${path}.${String(el.type)}.${childKey}`);
    if (rendered) {
      children.push(rendered);
    }
  });
  return { type: el.type, props: el.props, children };
}

function runRenderAndEffects(elementFactory: () => React.ReactElement): RenderedNode | null {
  let tree: RenderedNode | null = null;
  for (let pass = 0; pass < 25; pass += 1) {
    treeDirty = false;
    visitedPaths.clear();
    pendingEffects.length = 0;

    tree = renderElement(elementFactory(), 'root');

    for (const [path, inst] of Array.from(instanceMap.entries())) {
      if (!visitedPaths.has(path)) {
        cleanupInstance(inst);
        instanceMap.delete(path);
      }
    }

    const effectsToRun = pendingEffects.splice(0, pendingEffects.length);
    for (const eff of effectsToRun) {
      const slot = eff.instance.hooks[eff.slotIndex];
      if (slot && typeof slot.cleanup === 'function') {
        slot.cleanup();
      }
      const nextCleanup = eff.create();
      if (slot) {
        slot.cleanup = nextCleanup;
      }
    }

    if (!treeDirty) {
      return tree;
    }
  }
  throw new Error('Exceeded max render passes while flushing updates.');
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
}

interface MountedHarness {
  getTree: () => RenderedNode | null;
  rerender: (nextElementFactory?: () => React.ReactElement) => RenderedNode | null;
  flush: () => Promise<RenderedNode | null>;
  unmount: () => void;
}

const activeHarnesses: MountedHarness[] = [];

function mountSync(initialFactory: () => React.ReactElement): MountedHarness {
  resetAllInstances();
  let currentFactory = initialFactory;
  let latestTree = runRenderAndEffects(currentFactory);

  const harness: MountedHarness = {
    getTree: () => latestTree,
    rerender: (nextFactory) => {
      if (nextFactory) {
        currentFactory = nextFactory;
      }
      latestTree = runRenderAndEffects(currentFactory);
      return latestTree;
    },
    flush: async () => {
      for (let i = 0; i < 6; i += 1) {
        await flushMicrotasks();
        if (treeDirty || pendingEffects.length > 0) {
          latestTree = runRenderAndEffects(currentFactory);
        }
      }
      return latestTree;
    },
    unmount: () => {
      resetAllInstances();
    },
  };
  activeHarnesses.push(harness);
  return harness;
}

async function mountAndFlush(factory: () => React.ReactElement): Promise<MountedHarness> {
  const harness = mountSync(factory);
  await harness.flush();
  return harness;
}

function findNodes(
  root: RenderedNode | null,
  predicate: (node: RenderedNode) => boolean
): RenderedNode[] {
  if (!root) return [];
  const matches: RenderedNode[] = predicate(root) ? [root] : [];
  for (const child of root.children) {
    matches.push(...findNodes(child, predicate));
  }
  return matches;
}

function findByTestID(root: RenderedNode | null, testID: string): RenderedNode | null {
  const found = findNodes(root, (node) => node.props.testID === testID);
  return found.length > 0 ? found[0] : null;
}

function findByType(root: RenderedNode | null, typeName: string): RenderedNode[] {
  return findNodes(root, (node) => node.type === typeName);
}

function collectText(root: RenderedNode | null): string {
  if (!root) return '';
  if (root.type === '#text') {
    return String(root.props.value ?? '');
  }
  if (root.type === 'Text') {
    return root.children.map((child) => collectText(child)).join('');
  }
  return root.children
    .map((child) => collectText(child))
    .filter((s) => s.length > 0)
    .join(' ');
}

function flattenStyle(styleProp: unknown): Record<string, unknown> {
  const resolved = typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp;
  const list = Array.isArray(resolved) ? resolved.flat(Infinity) : [resolved];
  const merged: Record<string, unknown> = {};
  for (const item of list) {
    if (item && typeof item === 'object') {
      Object.assign(merged, item as Record<string, unknown>);
    }
  }
  return merged;
}

function extractTouchDimensions(node: RenderedNode): {
  minHeight: number | null;
  minWidth: number | null;
} {
  const style = flattenStyle(node.props.style);
  return {
    minHeight: typeof style.minHeight === 'number' ? style.minHeight : null,
    minWidth: typeof style.minWidth === 'number' ? style.minWidth : null,
  };
}

function makeDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeActivity(
  index: number,
  overrides: Partial<DashboardRecentActivityInput> = {}
): DashboardRecentActivityInput {
  const day = String(Math.max(1, 20 - index)).padStart(2, '0');
  return {
    id: `act-${String(index).padStart(2, '0')}`,
    activityType: 'INCOME',
    direction: 'INFLOW',
    title: `Activity Item ${index}`,
    subtitle: `Note ${index}`,
    paymentMethod: 'UPI',
    amountPaise: 100_00 + index * 5_00,
    transactionDate: `2026-12-${day}` as BusinessDate,
    createdAtUtc: `2026-12-${day}T10:00:00.000Z`,
    status: 'ACTIVE',
    ...overrides,
  };
}

function buildEmptySnapshot(
  referenceToday: BusinessDate = '2026-12-05' as BusinessDate,
  isArchivedBusiness = false
): DashboardSnapshotQueryResult {
  const snapshot = computeDashboardSnapshot({
    referenceToday,
    activeEmployeeCount: 0,
    todayAttendanceRows: [],
    cumulativeNetByMethod: {},
    todayTotals: {
      paymentAggregates: [],
      activeIncomePaise: 0,
      nonSalaryExpensePaise: 0,
      paidSalaryExpensePaise: 0,
    },
    monthTotals: {
      paymentAggregates: [],
      activeIncomePaise: 0,
      nonSalaryExpensePaise: 0,
      paidSalaryExpensePaise: 0,
    },
    payableSalariesPaise: 0,
    openAdvanceCount: 0,
    openAdvanceOutstandingPaise: 0,
    recentActivities: [],
  });
  return {
    ...snapshot,
    isArchivedBusiness,
  };
}

function buildPopulatedSnapshot(
  options: {
    referenceToday?: BusinessDate;
    cumulativeCashPaise?: number;
    isArchivedBusiness?: boolean;
    recentActivities?: readonly DashboardRecentActivityInput[];
  } = {}
): DashboardSnapshotQueryResult {
  const referenceToday = options.referenceToday ?? ('2026-12-05' as BusinessDate);
  const cumulativeCashPaise = options.cumulativeCashPaise ?? 500_000;
  const todayAttendanceRows: DashboardTodayAttendanceInput[] = [
    { status: 'PRESENT', isPaid: true },
    { status: 'PRESENT', isPaid: true },
    { status: 'PRESENT', isPaid: true },
    { status: 'ABSENT', isPaid: false },
    { status: 'HALF_DAY', isPaid: true },
    { status: 'LEAVE', isPaid: true },
    { status: 'LEAVE', isPaid: false },
  ];

  const recentActivities: readonly DashboardRecentActivityInput[] = options.recentActivities ?? [
    makeActivity(1, {
      activityType: 'INCOME',
      direction: 'INFLOW',
      title: 'Counter Sale',
      subtitle: 'Morning shift',
      paymentMethod: 'UPI',
      amountPaise: 150_000,
      transactionDate: '2026-12-05' as BusinessDate,
      createdAtUtc: '2026-12-05T11:30:00.000Z',
    }),
    makeActivity(2, {
      activityType: 'EXPENSE',
      direction: 'OUTFLOW',
      title: 'Milk & Supplies',
      subtitle: 'Fresh Mart',
      paymentMethod: 'CASH',
      amountPaise: 45_000,
      transactionDate: '2026-12-05' as BusinessDate,
      createdAtUtc: '2026-12-05T09:15:00.000Z',
    }),
  ];

  const snapshot = computeDashboardSnapshot({
    referenceToday,
    activeEmployeeCount: 10,
    todayAttendanceRows,
    cumulativeNetByMethod: {
      CASH: cumulativeCashPaise,
      UPI: 275_000,
      BANK: 890_000,
      CARD: 120_000,
    },
    todayTotals: {
      paymentAggregates: [
        { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 80_000 },
        { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 45_000 },
        { paymentMethod: 'UPI', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 150_000 },
      ],
      activeIncomePaise: 230_000,
      nonSalaryExpensePaise: 45_000,
      paidSalaryExpensePaise: 0,
    },
    monthTotals: {
      paymentAggregates: [
        { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 400_000 },
        { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 120_000 },
        { paymentMethod: 'UPI', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 320_000 },
        { paymentMethod: 'UPI', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 45_000 },
        { paymentMethod: 'BANK', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 500_000 },
        { paymentMethod: 'BANK', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 150_000 },
        { paymentMethod: 'CARD', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 120_000 },
      ],
      activeIncomePaise: 1_340_000,
      nonSalaryExpensePaise: 215_000,
      paidSalaryExpensePaise: 100_000,
    },
    payableSalariesPaise: 185_000,
    openAdvanceCount: 2,
    openAdvanceOutstandingPaise: 75_000,
    recentActivities,
  });

  return {
    ...snapshot,
    isArchivedBusiness: options.isArchivedBusiness ?? false,
  };
}

function makeDashboardCallbacks() {
  return {
    onOpenOwnerSwitcher: jest.fn(),
    onOpenBusinessSwitcher: jest.fn(),
    onCreateBusiness: jest.fn(),
    onEditActiveBusiness: jest.fn(),
    onOpenSecuritySettings: jest.fn(),
    onMarkAttendance: jest.fn(),
    onAddEmployee: jest.fn(),
    onRecordIncome: jest.fn(),
    onRecordExpense: jest.fn(),
    onOpenCashDrawer: jest.fn(),
    onOpenAdvances: jest.fn(),
    onOpenPayroll: jest.fn(),
    onOpenMoneyTab: jest.fn(),
  };
}

type WorkspaceShellNavProp = NativeStackScreenProps<
  RootStackParamList,
  'WorkspaceShell'
>['navigation'];

function createMockNavigation() {
  const navigate = jest.fn();
  const addListener = jest.fn(() => () => undefined);
  return {
    navigate,
    addListener,
    navigation: {
      navigate,
      addListener,
    } as unknown as WorkspaceShellNavProp,
  };
}

describe('W4-F2 / F2-T04 DashboardScreen, SettingsHubScreen & WorkspaceShellScreen UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSessionStore.getState().resetSessionState();
    useSessionStore.getState().setDatabaseReady(9, '4.7.0 community');
    useSessionStore.getState().setActiveOwner('own-1', 'Ezhil Selvan');
    useSessionStore.getState().setActiveBusiness('biz-1', 'Ruvilo Mart', 'INR');

    mockGetDashboardSnapshotExecute.mockResolvedValue(buildPopulatedSnapshot());
    mockIsAppLockEnabled.mockResolvedValue(true);
    mockListBusinessCategories.mockImplementation(async (kind: 'INCOME' | 'EXPENSE') =>
      kind === 'INCOME'
        ? [
            { id: 'ic-1', name: 'Sales', systemCode: null, isSystemDefault: true, status: 'ACTIVE' },
            { id: 'ic-2', name: 'Services', systemCode: null, isSystemDefault: true, status: 'ACTIVE' },
            { id: 'ic-3', name: 'Scrap', systemCode: null, isSystemDefault: false, status: 'ACTIVE' },
          ]
        : [
            { id: 'ec-1', name: 'Rent', systemCode: null, isSystemDefault: true, status: 'ACTIVE' },
            { id: 'ec-2', name: 'Utilities', systemCode: null, isSystemDefault: true, status: 'ACTIVE' },
            { id: 'ec-3', name: 'Supplies', systemCode: null, isSystemDefault: true, status: 'ACTIVE' },
            { id: 'ec-4', name: 'Salary', systemCode: 'SALARY_PAYMENTS', isSystemDefault: true, status: 'ACTIVE' },
          ]
    );
    mockLoadPreferences.mockResolvedValue({
      themeMode: 'dark',
      security: {
        biometricEnabled: false,
        autoLockSeconds: 30,
        flagSecureEnabled: true,
      },
    });
    mockGetBiometricCapability.mockResolvedValue({ available: true });
    mockListOwnersWithCounts.mockResolvedValue([
      { id: 'own-1', displayName: 'Ezhil Selvan', businessCount: 2 },
    ]);
    mockListBusinesses.mockResolvedValue([
      { id: 'biz-1', name: 'Ruvilo Mart', currencyCode: 'INR', status: 'ACTIVE' },
    ]);
    mockGetCryptoProviderName.mockReturnValue('react-native-quick-crypto');
    mockRunProductionCryptoVerification.mockResolvedValue({
      passed: true,
      pbkdf2RunsMs: [12, 12.5, 13, 12.5, 12],
      pbkdf2MedianMs: 12.5,
      aes1MbMbps: '140.0/160.0 MB/s',
      aes10MbMbps: '135.0/155.0 MB/s',
      streamingPassed: true,
      vectorParityPassed: true,
    });
  });

  afterEach(() => {
    while (activeHarnesses.length > 0) {
      activeHarnesses.pop()?.unmount();
    }
    jest.restoreAllMocks();
  });

  test('1. Loading state renders Loading dashboard and LoadingSkeleton while snapshot query is pending', async () => {
    const deferred = makeDeferred<DashboardSnapshotQueryResult>();
    mockGetDashboardSnapshotExecute.mockReturnValueOnce(deferred.promise);
    const cbs = makeDashboardCallbacks();

    const app = mountSync(() => React.createElement(DashboardScreen, cbs));
    const tree = app.getTree();

    const loadingContainer = findByTestID(tree, 'home-loading-skeleton');
    expect(loadingContainer).not.toBeNull();
    expect(loadingContainer?.props.accessibilityLabel).toBe('Loading dashboard');

    const skeletonViews = findNodes(
      loadingContainer,
      (n) =>
        n.props.accessibilityLabel === 'Loading content' &&
        (n.props.accessibilityState as { busy?: boolean } | undefined)?.busy === true
    );
    expect(skeletonViews).toHaveLength(2);
    expect(findByTestID(tree, 'home-error-banner')).toBeNull();
    expect(findByTestID(tree, 'home-physical-cash-card')).toBeNull();

    deferred.resolve(buildPopulatedSnapshot());
    await app.flush();
    expect(findByTestID(app.getTree(), 'home-loading-skeleton')).toBeNull();
    expect(findByTestID(app.getTree(), 'home-physical-cash-card')).not.toBeNull();
  });

  test('2. Error state renders home-error-banner + >=48dp home-retry-btn and retries snapshot fetch on press', async () => {
    const errorSpy = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);
    mockGetDashboardSnapshotExecute
      .mockRejectedValueOnce(new Error('SQLite snapshot timeout'))
      .mockResolvedValueOnce(buildPopulatedSnapshot());

    const cbs = makeDashboardCallbacks();
    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));

    const errorTree = app.getTree();
    const errorBanner = findByTestID(errorTree, 'home-error-banner');
    expect(errorBanner).not.toBeNull();
    expect(collectText(errorBanner)).toContain('Unable to Load Dashboard');
    expect(collectText(errorBanner)).toContain('SQLite snapshot timeout');

    const retryBtn = findByTestID(errorTree, 'home-retry-btn');
    expect(retryBtn).not.toBeNull();
    expect(retryBtn?.props.accessibilityRole).toBe('button');
    expect(retryBtn?.props.accessibilityLabel).toBe('Retry');
    const retryDims = extractTouchDimensions(retryBtn!);
    expect(retryDims.minHeight).toBeGreaterThanOrEqual(48);
    expect(retryDims.minWidth).toBeGreaterThanOrEqual(48);

    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(1);

    (retryBtn!.props.onPress as () => void)();
    await app.flush();

    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(2);
    expect(findByTestID(app.getTree(), 'home-error-banner')).toBeNull();
    expect(findByTestID(app.getTree(), 'home-physical-cash-card')).not.toBeNull();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  test('3. Empty workspace (!activeBusinessId) renders No Active Business Workspace EmptyState without fetching snapshot', async () => {
    useSessionStore.getState().setActiveBusiness(null, null, 'INR');
    const cbs = makeDashboardCallbacks();

    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));
    const tree = app.getTree();

    const allText = collectText(tree);
    expect(allText).toContain('No Active Business Workspace');
    expect(allText).toContain('Ezhil Selvan');
    expect(mockGetDashboardSnapshotExecute).not.toHaveBeenCalled();
    expect(mockListBusinessCategories).not.toHaveBeenCalled();

    const buttons = findByType(tree, 'Pressable');
    const createBtn = buttons.find((b) => b.props.accessibilityLabel === '+ Create First Business');
    const switchBtn = buttons.find((b) => b.props.accessibilityLabel === 'Open Business Switcher');
    expect(createBtn).toBeDefined();
    expect(switchBtn).toBeDefined();

    (createBtn!.props.onPress as () => void)();
    (switchBtn!.props.onPress as () => void)();
    expect(cbs.onCreateBusiness).toHaveBeenCalledTimes(1);
    expect(cbs.onOpenBusinessSwitcher).toHaveBeenCalledTimes(1);
  });

  test('4. Empty business onboarding (hasEmptyBusinessData) renders onboarding card, action buttons, and zeroed cards', async () => {
    mockGetDashboardSnapshotExecute.mockResolvedValueOnce(buildEmptySnapshot());
    const cbs = makeDashboardCallbacks();

    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));
    const tree = app.getTree();

    const onboardingCard = findByTestID(tree, 'home-empty-onboarding-card');
    expect(onboardingCard).not.toBeNull();
    expect(collectText(onboardingCard)).toContain('Workspace Ready — Start Offline Tracking');

    const recordFirstIncomeBtn = findByTestID(tree, 'home-onboarding-record-income-btn');
    const addEmployeeBtn = findByTestID(tree, 'home-add-employee-btn');
    expect(recordFirstIncomeBtn).not.toBeNull();
    expect(recordFirstIncomeBtn?.props.accessibilityLabel).toBe('+ Record First Income');
    expect(addEmployeeBtn).not.toBeNull();
    expect(addEmployeeBtn?.props.accessibilityLabel).toBe('+ Add Employee');

    (recordFirstIncomeBtn!.props.onPress as () => void)();
    (addEmployeeBtn!.props.onPress as () => void)();
    expect(cbs.onRecordIncome).toHaveBeenCalledTimes(1);
    expect(cbs.onAddEmployee).toHaveBeenCalledTimes(1);

    expect(collectText(findByTestID(tree, 'home-physical-cash-card'))).toContain('₹0.00');
    expect(collectText(findByTestID(tree, 'home-attendance-card'))).toContain('0 / 0 Marked');
    expect(collectText(findByTestID(tree, 'home-open-advances-card'))).toContain('0 Active');
    expect(collectText(findByTestID(tree, 'home-open-advances-card'))).toContain('₹0.00');
    expect(collectText(findByTestID(tree, 'home-recent-activity-card'))).toContain(
      'No recorded activity yet.'
    );
  });

  test('5. Success state renders Physical Cash hero, Negative Cash warning, channels, FIN-REC-001 summaries, attendance, advances, and Offline Ready badge', async () => {
    const cbs = makeDashboardCallbacks();
    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));
    let tree = app.getTree();
    let fullText = collectText(tree);

    // Header badges & categories
    expect(fullText).toContain('Ruvilo Mart');
    expect(fullText).toContain('Owner: Ezhil Selvan · Currency: INR');
    expect(fullText).toContain('Offline Ready · Encrypted');
    expect(fullText).toContain('App Lock: Enabled');
    expect(fullText).toContain('Categories: 3 Income · 4 Expense');

    // Cash Balance hero card (non-negative)
    const heroText = collectText(findByTestID(tree, 'home-physical-cash-card'));
    expect(heroText).toContain('Cash Balance');
    expect(heroText).not.toContain('Physical Cash Balance');
    expect(heroText).toContain('₹5,000.00');
    expect(heroText).toContain('Cash Drawer');
    expect(fullText).not.toContain('Negative Physical Cash Balance');

    // Cumulative Channel Balances
    const cumChannels = findByTestID(tree, 'home-cumulative-channels-card');
    const cumText = collectText(cumChannels);
    expect(cumText).toContain('Cumulative Channel Balances');
    expect(cumText).toContain('Cash');
    expect(cumText).toContain('₹5,000.00');
    expect(cumText).toContain('UPI');
    expect(cumText).toContain('₹2,750.00');
    expect(cumText).toContain('Bank');
    expect(cumText).toContain('₹8,900.00');
    expect(cumText).toContain('Card');
    expect(cumText).toContain('₹1,200.00');

    // Today's Financial Snapshot
    expect(fullText).toContain("Today's Financial Snapshot");
    expect(fullText).toContain('Today Income');
    expect(fullText).toContain('₹2,300.00');
    expect(fullText).toContain('Today Paid Exp.');
    expect(fullText).toContain('₹450.00');
    expect(fullText).toContain('Today Cash Net');
    expect(fullText).toContain('+₹350.00');
    expect(fullText).toContain('Today Op. Surplus');
    expect(fullText).toContain('₹1,850.00');

    // This Month Financial Summary (FIN-REC-001)
    expect(fullText).toContain('This Month Financial Summary');
    expect(fullText).toContain('Operating Surplus');
    expect(fullText).toContain('₹10,250.00');
    expect(fullText).toContain('Cash-Basis Net Profit');
    expect(fullText).toContain('Payable Salaries (Shown Separately)');
    expect(fullText).toContain('₹1,850.00');
    const monthChannelText = collectText(findByTestID(tree, 'home-month-channels-card'));
    expect(monthChannelText).toContain('This Month Channel Movement');
    expect(monthChannelText).toContain('In ₹4,000.00 · Out ₹1,200.00');
    expect(monthChannelText).toContain('In ₹3,200.00 · Out ₹450.00');
    expect(monthChannelText).toContain('In ₹5,000.00 · Out ₹1,500.00');
    expect(monthChannelText).toContain('In ₹1,200.00 · Out ₹0.00');

    // Today's Attendance breakdown
    const attCard = findByTestID(tree, 'home-attendance-card');
    const attText = collectText(attCard);
    expect(attText).toContain("Today's Attendance");
    expect(attText).toContain('Active Staff: 10');
    expect(attText).toContain('7 / 10 Marked');
    const attTiles = findNodes(attCard, (n) => n.props.accessibilityRole === 'text');
    const attLabels = attTiles.map((n) => String(n.props.accessibilityLabel ?? ''));
    expect(attLabels).toContain('Present: 3');
    expect(attLabels).toContain('Absent: 1');
    expect(attLabels).toContain('Half-Day: 1');
    expect(attLabels).toContain('Leave: 2, Paid 1, Unpaid 1');
    expect(attLabels).toContain('Holiday: 0');
    expect(attLabels).toContain('Unmarked: 3');

    // Open Salary Advances
    const advText = collectText(findByTestID(tree, 'home-open-advances-card'));
    expect(advText).toContain('Open Salary Advances');
    expect(advText).toContain('2 Active');
    expect(advText).toContain('₹750.00');

    // Negative Physical Cash warning banner when hasNegativeCashBalance === true
    mockGetDashboardSnapshotExecute.mockResolvedValueOnce(
      buildPopulatedSnapshot({ cumulativeCashPaise: -25_000 })
    );
    app.rerender(() => React.createElement(DashboardScreen, { ...cbs, refreshTrigger: 1 }));
    await app.flush();

    tree = app.getTree();
    fullText = collectText(tree);
    expect(collectText(findByTestID(tree, 'home-physical-cash-card'))).toContain('Negative Cash');
    expect(fullText).toContain('Negative Physical Cash Balance');
    expect(fullText).toContain(
      'Cash outflows exceed recorded cash inflows. Record Opening Cash or Owner Deposit in Cash Drawer if cash is on hand.'
    );
  });

  test('6. Quick actions meet >=48dp accessibility rules and WorkspaceShellScreen wires Dashboard navigation cleanly', async () => {
    const cbs = makeDashboardCallbacks();
    const dashApp = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));
    const dashTree = dashApp.getTree();

    const quickActionSpecs: Array<{
      testID: string;
      label: string;
      callback: jest.Mock;
    }> = [
      { testID: 'home-mark-attendance-btn', label: 'Mark Attendance', callback: cbs.onMarkAttendance },
      { testID: 'home-record-income-btn', label: '+ Record Income', callback: cbs.onRecordIncome },
      { testID: 'home-record-expense-btn', label: '+ Record Expense', callback: cbs.onRecordExpense },
      { testID: 'home-salary-advances-btn', label: 'Issue Advance', callback: cbs.onOpenAdvances },
      { testID: 'home-payroll-runs-btn', label: 'Run Payroll', callback: cbs.onOpenPayroll },
      { testID: 'home-cash-drawer-btn', label: 'Cash Drawer', callback: cbs.onOpenCashDrawer },
      { testID: 'home-open-money-btn', label: 'Money & Cash', callback: cbs.onOpenMoneyTab },
    ];

    for (const spec of quickActionSpecs) {
      const btn = findByTestID(dashTree, spec.testID);
      expect(btn).not.toBeNull();
      expect(btn?.props.accessibilityRole).toBe('button');
      expect(btn?.props.accessibilityLabel).toBe(spec.label);
      const dims = extractTouchDimensions(btn!);
      expect(dims.minHeight).toBeGreaterThanOrEqual(48);
      expect(dims.minWidth).toBeGreaterThanOrEqual(48);
      (btn!.props.onPress as () => void)();
      expect(spec.callback).toHaveBeenCalledTimes(1);
    }

    dashApp.unmount();

    // WorkspaceShellScreen integration wiring
    const { navigate, navigation } = createMockNavigation();
    mockGetDashboardSnapshotExecute.mockResolvedValue(buildEmptySnapshot());
    const shellApp = await mountAndFlush(() =>
      React.createElement(WorkspaceShellScreen, {
        navigation,
        route: { key: 'WorkspaceShell-1', name: 'WorkspaceShell', params: undefined },
        onWorkspaceReset: jest.fn(),
      })
    );

    const shellTree = shellApp.getTree();
    (findByTestID(shellTree, 'home-mark-attendance-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('AttendanceBoard', {});

    (findByTestID(shellTree, 'home-add-employee-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('EmployeeProfile', { mode: 'create' });

    (findByTestID(shellTree, 'home-salary-advances-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('SalaryAdvanceLedger', { initialOpenIssue: true });

    (findByTestID(shellTree, 'home-record-income-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('IncomeLedger', { initialOpenAdd: true });

    (findByTestID(shellTree, 'home-record-expense-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('ExpenseLedger', { initialOpenAdd: true });

    (findByTestID(shellTree, 'home-cash-drawer-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('CashAdjustment');

    (findByTestID(shellTree, 'home-payroll-runs-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('PayrollPeriods', {});
  });

  test('7. Owner / Business switching clears stale snapshot before reload and renders new scope metrics', async () => {
    const cbs = makeDashboardCallbacks();
    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));

    expect(collectText(app.getTree())).toContain('Ruvilo Mart');
    expect(collectText(app.getTree())).toContain('₹5,000.00');
    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(1);

    // Switch business while new fetch is pending -> stale snapshot must disappear immediately
    const biz2Deferred = makeDeferred<DashboardSnapshotQueryResult>();
    mockGetDashboardSnapshotExecute.mockReturnValueOnce(biz2Deferred.promise);

    useSessionStore.getState().setActiveBusiness('biz-2', 'Ruvilo Cafe', 'USD');
    app.rerender();

    const reloadingTree = app.getTree();
    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(2);
    expect(findByTestID(reloadingTree, 'home-loading-skeleton')).not.toBeNull();
    expect(findByTestID(reloadingTree, 'home-physical-cash-card')).toBeNull();
    expect(collectText(reloadingTree)).not.toContain('₹5,000.00');

    biz2Deferred.resolve(buildPopulatedSnapshot({ cumulativeCashPaise: 125_000 }));
    await app.flush();

    const biz2Text = collectText(app.getTree());
    expect(biz2Text).toContain('Ruvilo Cafe');
    expect(biz2Text).toContain('Currency: USD');
    expect(biz2Text).toContain('USD 1,250.00');

    // Switch owner & business -> clears stale USD snapshot and loads Owner 2 workspace
    const owner2Deferred = makeDeferred<DashboardSnapshotQueryResult>();
    mockGetDashboardSnapshotExecute.mockReturnValueOnce(owner2Deferred.promise);

    useSessionStore.getState().setActiveOwner('own-2', 'Ananya Rao');
    useSessionStore.getState().setActiveBusiness('biz-3', 'Apex Studio', 'EUR');
    app.rerender();

    const owner2PendingTree = app.getTree();
    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(3);
    expect(findByTestID(owner2PendingTree, 'home-physical-cash-card')).toBeNull();
    expect(collectText(owner2PendingTree)).not.toContain('USD 1,250.00');

    owner2Deferred.resolve(buildPopulatedSnapshot({ cumulativeCashPaise: 910_000 }));
    await app.flush();

    const owner2Text = collectText(app.getTree());
    expect(owner2Text).toContain('Owner: Ananya Rao · Currency: EUR');
    expect(owner2Text).toContain('Apex Studio');
    expect(owner2Text).toContain('EUR 9,100.00');
  });

  test('8. Locked-session fetch prevention (Owner Decision 3) blocks queries while locked, hides data, and fetches upon unlock', async () => {
    useSessionStore.getState().setLocked(true);
    const cbs = makeDashboardCallbacks();

    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));

    // Locked on mount -> zero snapshot or category queries
    expect(mockGetDashboardSnapshotExecute).not.toHaveBeenCalled();
    expect(mockListBusinessCategories).not.toHaveBeenCalled();
    expect(mockIsAppLockEnabled).not.toHaveBeenCalled();
    expect(findByTestID(app.getTree(), 'home-physical-cash-card')).toBeNull();
    expect(collectText(app.getTree())).not.toContain('₹5,000.00');

    // Unlock -> triggers snapshot & category queries cleanly
    useSessionStore.getState().setLocked(false);
    app.rerender();
    await app.flush();

    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(1);
    expect(mockListBusinessCategories).toHaveBeenCalledTimes(2);
    expect(findByTestID(app.getTree(), 'home-physical-cash-card')).not.toBeNull();
    expect(collectText(app.getTree())).toContain('₹5,000.00');

    // Re-lock -> clears visible snapshot immediately and performs no additional queries
    useSessionStore.getState().setLocked(true);
    app.rerender();
    await app.flush();

    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(1);
    expect(mockListBusinessCategories).toHaveBeenCalledTimes(2);
    expect(findByTestID(app.getTree(), 'home-physical-cash-card')).toBeNull();
    expect(collectText(app.getTree())).not.toContain('₹5,000.00');
  });

  test('9. Archived business renders Archived pill + banner, disables mutations, and keeps read-only Payroll Runs & Money & Cash enabled', async () => {
    mockGetDashboardSnapshotExecute.mockResolvedValueOnce(
      buildPopulatedSnapshot({ isArchivedBusiness: true })
    );
    const cbs = makeDashboardCallbacks();

    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));
    const tree = app.getTree();

    expect(collectText(tree)).toContain('Archived');
    const archivedBanner = findByTestID(tree, 'home-archived-banner');
    expect(archivedBanner).not.toBeNull();
    expect(collectText(archivedBanner)).toContain('Archived Business (Read-Only)');
    expect(findByTestID(tree, 'home-empty-onboarding-card')).toBeNull();

    const disabledMutationIds = [
      'home-mark-attendance-btn',
      'home-record-income-btn',
      'home-record-expense-btn',
      'home-salary-advances-btn',
      'home-cash-drawer-btn',
    ];
    for (const id of disabledMutationIds) {
      const btn = findByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(btn?.props.disabled).toBe(true);
      expect((btn?.props.accessibilityState as { disabled?: boolean }).disabled).toBe(true);
    }

    const payrollBtn = findByTestID(tree, 'home-payroll-runs-btn');
    const moneyBtn = findByTestID(tree, 'home-open-money-btn');
    expect(payrollBtn).not.toBeNull();
    expect(payrollBtn?.props.accessibilityLabel).toBe('Payroll Runs');
    expect(payrollBtn?.props.disabled).toBe(false);
    expect(moneyBtn).not.toBeNull();
    expect(moneyBtn?.props.disabled).toBe(false);

    (payrollBtn!.props.onPress as () => void)();
    (moneyBtn!.props.onPress as () => void)();
    expect(cbs.onOpenPayroll).toHaveBeenCalledTimes(1);
    expect(cbs.onOpenMoneyTab).toHaveBeenCalledTimes(1);
  });

  test('10. Recent Activity (Owner Decision 2) renders strictly read-only up to 10 items with Latest 10 pill, no All >, readable a11y labels, and empty state', async () => {
    const twelveActivities = Array.from({ length: 12 }, (_, idx) => makeActivity(idx + 1));
    mockGetDashboardSnapshotExecute.mockResolvedValueOnce(
      buildPopulatedSnapshot({ recentActivities: twelveActivities })
    );
    const cbs = makeDashboardCallbacks();

    const app = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));
    let tree = app.getTree();
    let activityCard = findByTestID(tree, 'home-recent-activity-card');
    expect(activityCard).not.toBeNull();

    const cardText = collectText(activityCard);
    expect(cardText).toContain('Recent Activity');
    expect(cardText).toContain('Latest 10');
    expect(cardText).not.toContain('All >');
    expect(cardText).not.toContain('All');

    // No Pressable / button role / onPress inside Recent Activity card
    expect(findByType(activityCard, 'Pressable')).toHaveLength(0);
    expect(
      findNodes(activityCard, (n) => n.props.accessibilityRole === 'button' || Boolean(n.props.onPress))
    ).toHaveLength(0);

    // Strictly up to 10 rendered activity rows with readable accessibilityLabel
    const activityRows = findNodes(
      activityCard,
      (n) =>
        n.type === 'View' &&
        n.props.accessible === true &&
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityLabel.startsWith('Income:')
    );
    expect(activityRows).toHaveLength(10);
    expect(activityRows[0].props.accessibilityLabel).toContain('Activity Item 1');
    expect(activityRows[0].props.accessibilityLabel).toContain('UPI');
    expect(activityRows[0].props.accessibilityLabel).toContain('19 Dec 2026');
    expect(cardText).not.toContain('Activity Item 11');
    expect(cardText).not.toContain('Activity Item 12');

    // Empty activities state
    mockGetDashboardSnapshotExecute.mockResolvedValueOnce(
      buildPopulatedSnapshot({ recentActivities: [] })
    );
    app.rerender(() => React.createElement(DashboardScreen, { ...cbs, refreshTrigger: 1 }));
    await app.flush();

    tree = app.getTree();
    activityCard = findByTestID(tree, 'home-recent-activity-card');
    expect(collectText(activityCard)).toContain('No recorded activity yet.');
  });

  test('11. Verify Crypto is absent from DashboardScreen and lives on SettingsHubScreen while respecting !isLocked (Owner Decisions 1 & 3)', async () => {
    const cbs = makeDashboardCallbacks();
    const dashApp = await mountAndFlush(() => React.createElement(DashboardScreen, cbs));
    const dashText = collectText(dashApp.getTree());
    expect(dashText).not.toContain('Verify Crypto');
    expect(dashText).not.toContain('Offline Encrypted Workspace Health');
    expect(findByTestID(dashApp.getTree(), 'settings-verify-crypto-btn')).toBeNull();
    dashApp.unmount();

    // Locked SettingsHubScreen must not fetch workspace/security state
    useSessionStore.getState().setLocked(true);
    const lockedSettings = await mountAndFlush(() =>
      React.createElement(SettingsHubScreen, {
        onOpenOwnerSwitcher: jest.fn(),
        onOpenBusinessSwitcher: jest.fn(),
        onEditActiveOwner: jest.fn(),
        onEditActiveBusiness: jest.fn(),
        onWorkspaceReset: jest.fn(),
      })
    );
    expect(mockLoadPreferences).not.toHaveBeenCalled();
    expect(mockListOwnersWithCounts).not.toHaveBeenCalled();
    expect(mockListBusinesses).not.toHaveBeenCalled();
    expect(collectText(lockedSettings.getTree())).toContain(
      'Owners: 0 · Active Businesses for Owner: 0'
    );
    lockedSettings.unmount();

    // Unlocked SettingsHubScreen renders Verify Crypto and triggers runProductionCryptoVerification
    useSessionStore.getState().setLocked(false);
    const settingsApp = await mountAndFlush(() =>
      React.createElement(SettingsHubScreen, {
        onOpenOwnerSwitcher: jest.fn(),
        onOpenBusinessSwitcher: jest.fn(),
        onEditActiveOwner: jest.fn(),
        onEditActiveBusiness: jest.fn(),
        onWorkspaceReset: jest.fn(),
      })
    );

    const beforeText = collectText(settingsApp.getTree());
    expect(beforeText).toContain('Offline Encrypted Workspace Health');
    expect(beforeText).toContain('Owners: 1 · Active Businesses for Owner: 1');

    const verifyBtn = findByTestID(settingsApp.getTree(), 'settings-verify-crypto-btn');
    expect(verifyBtn).not.toBeNull();
    expect(verifyBtn?.props.accessibilityRole).toBe('button');
    expect(verifyBtn?.props.accessibilityLabel).toBe('Verify Crypto');
    expect(extractTouchDimensions(verifyBtn!).minHeight).toBeGreaterThanOrEqual(48);

    (verifyBtn!.props.onPress as () => void)();
    await settingsApp.flush();

    expect(mockRunProductionCryptoVerification).toHaveBeenCalledTimes(1);
    expect(mockRunProductionCryptoVerification).toHaveBeenCalledWith(mockCryptoProvider);
    const afterText = collectText(settingsApp.getTree());
    expect(afterText).toContain('PBKDF2 600k median 12.5 ms · RVBAK2 PASS');
  });

  test('12. Dual-theme compatibility renders DashboardScreen cleanly under Dark Ledger and Daylight Light', async () => {
    const cbs = makeDashboardCallbacks();

    const darkApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <DashboardScreen {...cbs} />
      </ThemeProvider>
    ));
    const darkTree = darkApp.getTree();
    const darkHeroCard = findByTestID(darkTree, 'home-physical-cash-card');
    expect(darkHeroCard).not.toBeNull();
    expect(flattenStyle(darkHeroCard!.props.style).backgroundColor).toBe(
      DarkLedgerTokens.colors.surface
    );
    darkApp.unmount();

    const lightApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <DashboardScreen {...cbs} />
      </ThemeProvider>
    ));
    const lightTree = lightApp.getTree();
    const lightHeroCard = findByTestID(lightTree, 'home-physical-cash-card');
    expect(lightHeroCard).not.toBeNull();
    expect(flattenStyle(lightHeroCard!.props.style).backgroundColor).toBe(
      DaylightLightTokens.colors.surface
    );
    const lightText = collectText(lightTree);
    expect(lightText).toContain('Cash Balance');
    expect(lightText).not.toContain('Physical Cash Balance');
    expect(lightText).toContain('₹5,000.00');
  });

  test('13. RED-006 layout: FIN-REC-001 explainer modal KeyValueRows, Quick Actions SectionHeader, large currency values & 360dp responsive header buttons', async () => {
    const largeSnapshot = computeDashboardSnapshot({
      referenceToday: '2026-12-05' as BusinessDate,
      activeEmployeeCount: 15,
      todayAttendanceRows: [
        { status: 'PRESENT', isPaid: true },
        { status: 'ABSENT', isPaid: false },
      ],
      cumulativeNetByMethod: {
        CASH: 1_234_567_89,
        UPI: 2_345_678_90,
        BANK: 3_456_789_01,
        CARD: 120_000,
      },
      todayTotals: {
        paymentAggregates: [
          { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 800_000 },
        ],
        activeIncomePaise: 800_000,
        nonSalaryExpensePaise: 150_000,
        paidSalaryExpensePaise: 0,
      },
      monthTotals: {
        paymentAggregates: [
          { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 9_876_543_21 },
          { paymentMethod: 'BANK', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 4_567_890_12 },
        ],
        activeIncomePaise: 9_876_543_21,
        nonSalaryExpensePaise: 4_567_890_12,
        paidSalaryExpensePaise: 1_234_567_89,
      },
      payableSalariesPaise: 987_654_32,
      openAdvanceCount: 3,
      openAdvanceOutstandingPaise: 250_000,
      recentActivities: [makeActivity(1, { amountPaise: 1_234_567_89 })],
    });
    mockGetDashboardSnapshotExecute.mockResolvedValue({
      ...largeSnapshot,
      isArchivedBusiness: false,
    });

    const app = await mountAndFlush(() => <DashboardScreen {...makeDashboardCallbacks()} />);
    const tree = app.getTree();
    const text = collectText(tree);

    // 1. All 4 FIN-REC-001 metrics remain independent and visible
    expect(text).toContain('Cash Balance');
    expect(text).not.toContain('Physical Cash Balance');
    expect(text).toContain('₹12,34,567.89');
    expect(text).toContain('Operating Surplus');
    expect(text).toContain('₹40,74,085.20');
    expect(text).toContain('Cash-Basis Net Profit');
    expect(text).toContain('Payable Salaries (Shown Separately)');
    expect(text).toContain('₹9,87,654.32');
    expect(text).toContain('Quick Actions');

    // 2. Monetary figures use single-line auto-fit + tabular-nums to prevent overflow on 360dp viewports
    const tabularAmountTexts = findNodes(tree, (node) => {
      if (node.type !== 'Text') return false;
      const style = flattenStyle(node.props.style);
      return (
        Array.isArray(style.fontVariant) &&
        style.fontVariant.includes('tabular-nums') &&
        node.props.adjustsFontSizeToFit === true &&
        node.props.numberOfLines === 1
      );
    });
    expect(tabularAmountTexts.length).toBeGreaterThanOrEqual(4);

    // 3. Workspace header buttons use responsive wrapping (minWidth >= 180) and >=48dp targets
    const editBusinessBtn = findNodes(
      tree,
      (node) => node.type === 'Pressable' && collectText(node).includes('Edit / Archive Business')
    )[0];
    const securityPinBtn = findNodes(
      tree,
      (node) => node.type === 'Pressable' && collectText(node).includes('Security & PIN')
    )[0];
    expect(editBusinessBtn).toBeDefined();
    expect(securityPinBtn).toBeDefined();
    expect(extractTouchDimensions(editBusinessBtn).minHeight).toBeGreaterThanOrEqual(48);
    expect(extractTouchDimensions(securityPinBtn).minHeight).toBeGreaterThanOrEqual(48);

    const responsiveButtonContainers = findNodes(tree, (node) => {
      if (node.type !== 'View') return false;
      const style = flattenStyle(node.props.style);
      return (
        typeof style.minWidth === 'number' &&
        style.minWidth >= 180 &&
        collectText(node).includes('Edit / Archive Business')
      );
    });
    expect(responsiveButtonContainers.length).toBeGreaterThan(0);

    // 4. Pressing hero info icon opens FIN-REC-001 explainer BottomSheetModal with structured KeyValueRows
    const infoBtn = findNodes(
      tree,
      (node) =>
        node.type === 'Pressable' &&
        node.props.accessibilityLabel === 'Explain Cash Balance'
    )[0];
    expect(infoBtn).toBeDefined();
    expect(extractTouchDimensions(infoBtn).minHeight).toBeGreaterThanOrEqual(48);
    expect(extractTouchDimensions(infoBtn).minWidth).toBeGreaterThanOrEqual(48);

    (infoBtn.props.onPress as () => void)();
    const modalTree = await app.flush();
    const modalText = collectText(modalTree);
    expect(modalText).toContain('Financial Metrics Policy (FIN-REC-001)');
    expect(modalText).toContain('1. Cash Balance');
    expect(modalText).toContain('2. Operating Surplus');
    expect(modalText).toContain('3. Cash-Basis Net Profit');
    expect(modalText).toContain('4. Payable Salaries');
  });
});
