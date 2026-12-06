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
  lastProps?: Record<string, unknown>;
  lastOutput?: unknown;
}

interface PendingEffect {
  instance: ComponentInstance;
  slotIndex: number;
  create: () => void | (() => void);
}

const instanceMap = new Map<string, ComponentInstance>();
const visitedPaths = new Set<string>();
const pendingEffects: PendingEffect[] = [];
const dirtyInstances = new Set<ComponentInstance>();
const contextStack = new Map<unknown, unknown[]>();
let currentInstance: ComponentInstance | null = null;
let currentPath = 'root';
let treeDirty = false;
let bailoutEligible = false;
let idCounter = 0;

function shallowEqualProps(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown>
): boolean {
  if (!a) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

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
      const ownerInstance = instance;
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
          dirtyInstances.add(ownerInstance);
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
        instance.hooks[index] = { kind: 'id', value: `:red004-${idCounter}:` };
      }
      return instance.hooks[index].value as string;
    },
    useSyncExternalStore: <T,>(
      subscribe: (onStoreChange: () => void) => () => void,
      getSnapshot: () => T
    ): T => {
      const { instance, index } = getNextHookSlot();
      const ownerInstance = instance;
      const currentSnap = getSnapshot();
      if (!instance.hooks[index]) {
        const slot: HookSlot = { kind: 'syncStore', value: currentSnap };
        slot.unsub = subscribe(() => {
          const latest = getSnapshot();
          if (!Object.is(slot.value, latest)) {
            slot.value = latest;
            dirtyInstances.add(ownerInstance);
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

const mockBackListeners: Array<() => boolean> = [];
const mockBackHandlerExitApp = jest.fn();
const mockKeyboardDismiss = jest.fn();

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
    StatusBar: mk('StatusBar'),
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
    BackHandler: {
      addEventListener: (_event: string, listener: () => boolean) => {
        mockBackListeners.push(listener);
        return {
          remove: () => {
            const idx = mockBackListeners.lastIndexOf(listener);
            if (idx >= 0) mockBackListeners.splice(idx, 1);
          },
        };
      },
      exitApp: mockBackHandlerExitApp,
    },
    AccessibilityInfo: { isReduceMotionEnabled: async () => false },
    Keyboard: {
      dismiss: mockKeyboardDismiss,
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

const mockNavNavigate = jest.fn();
const mockNavAddListener = jest.fn((_ev: string, _cb: () => void) => () => undefined);

jest.mock('@react-navigation/native', () => {
  const ReactLocal = require('react') as typeof import('react');
  return {
    NavigationContainer: (props: Record<string, unknown>) =>
      ReactLocal.createElement('NavigationContainer', props, props.children as React.ReactNode),
    useIsFocused: () => true,
  };
});

jest.mock('@react-navigation/native-stack', () => {
  const ReactLocal = require('react') as typeof import('react');
  const mockNav = { navigate: mockNavNavigate, addListener: mockNavAddListener };
  return {
    createNativeStackNavigator: () => ({
      Navigator: (props: Record<string, unknown>) => {
        const list = ReactLocal.Children.toArray(props.children as React.ReactNode);
        return ReactLocal.createElement('StackNavigator', props, list[0] ?? null);
      },
      Screen: (props: Record<string, unknown>) => {
        const route = { key: `${String(props.name)}-1`, name: props.name, params: undefined };
        if (typeof props.children === 'function') {
          return (props.children as (p: unknown) => React.ReactNode)({ navigation: mockNav, route });
        }
        if (props.component) {
          const Comp = props.component as React.ComponentType<Record<string, unknown>>;
          return ReactLocal.createElement(Comp, {
            navigation: mockNav,
            route,
          });
        }
        return null;
      },
    }),
  };
});

jest.mock('@infra/security/FlagSecureService', () => ({
  syncFlagSecurePreference: jest.fn(async () => true),
  useFlagSecureScreen: jest.fn(),
}));

const mockListOwnersWithCounts = jest.fn();
const mockSwitchActiveOwner = jest.fn();
const mockListBusinesses = jest.fn();
const mockSwitchActiveBusiness = jest.fn();
const mockIsAppLockEnabled = jest.fn();
const mockGetLockoutState = jest.fn();
const mockLoadPreferences = jest.fn();
const mockGetBiometricCapability = jest.fn();
const mockVerifyPin = jest.fn();
const mockAttemptBiometricUnlock = jest.fn();

jest.mock('@app/container', () => ({
  getAppContainer: () => ({
    ownerUseCases: {
      listOwnersWithCounts: (...args: unknown[]) => mockListOwnersWithCounts(...args),
      switchActiveOwner: (...args: unknown[]) => mockSwitchActiveOwner(...args),
    },
    businessUseCases: {
      listBusinesses: (...args: unknown[]) => mockListBusinesses(...args),
      switchActiveBusiness: (...args: unknown[]) => mockSwitchActiveBusiness(...args),
    },
    securityUseCases: {
      isAppLockEnabled: (...args: unknown[]) => mockIsAppLockEnabled(...args),
      getLockoutState: (...args: unknown[]) => mockGetLockoutState(...args),
      loadPreferences: (...args: unknown[]) => mockLoadPreferences(...args),
      getBiometricCapability: (...args: unknown[]) => mockGetBiometricCapability(...args),
      verifyPin: (...args: unknown[]) => mockVerifyPin(...args),
      attemptBiometricUnlock: (...args: unknown[]) => mockAttemptBiometricUnlock(...args),
    },
  }),
}));

const mkScreenStub = (name: string) => () => {
  const ReactLocal = require('react') as typeof import('react');
  return { [name]: (props: Record<string, unknown>) => ReactLocal.createElement(name, props) };
};

jest.mock('@features/dashboard/screens/DashboardScreen', () => mkScreenStub('DashboardScreen')());
jest.mock('@features/income/screens/MoneyOverviewScreen', () => mkScreenStub('MoneyOverviewScreen')());
jest.mock('@features/employees/screens/EmployeeDirectoryScreen', () => mkScreenStub('EmployeeDirectoryScreen')());
jest.mock('@features/reports/screens/BusinessReportsScreen', () => mkScreenStub('BusinessReportsScreen')());
jest.mock('@features/reports/screens/ConsolidatedReportsScreen', () => mkScreenStub('ConsolidatedReportsScreen')());
jest.mock('@features/settings/screens/SettingsHubScreen', () => mkScreenStub('SettingsHubScreen')());
jest.mock('@features/owner/screens/OnboardingScreen', () => mkScreenStub('OnboardingScreen')());
jest.mock('@features/owner/screens/OwnerFormScreen', () => mkScreenStub('OwnerFormScreen')());
jest.mock('@features/business/screens/BusinessFormScreen', () => mkScreenStub('BusinessFormScreen')());
jest.mock('@features/employees/screens/EmployeeProfileScreen', () => mkScreenStub('EmployeeProfileScreen')());
jest.mock('@features/attendance/screens/AttendanceBoardScreen', () => mkScreenStub('AttendanceBoardScreen')());
jest.mock('@features/attendance/screens/AttendanceHistoryScreen', () => mkScreenStub('AttendanceHistoryScreen')());
jest.mock('@features/salary/screens/SalaryStructureScreen', () => mkScreenStub('SalaryStructureScreen')());
jest.mock('@features/salary/screens/SalaryManagementScreen', () => mkScreenStub('SalaryManagementScreen')());
jest.mock('@features/salary/screens/SalaryTemplateListScreen', () => mkScreenStub('SalaryTemplateListScreen')());
jest.mock('@features/salary/screens/SalaryTemplateFormScreen', () => mkScreenStub('SalaryTemplateFormScreen')());
jest.mock('@features/salary/screens/SalaryTemplateDetailsScreen', () => mkScreenStub('SalaryTemplateDetailsScreen')());
jest.mock('@features/salary/screens/AssignSalaryTemplateScreen', () => mkScreenStub('AssignSalaryTemplateScreen')());
jest.mock('@features/advances/screens/SalaryAdvanceLedgerScreen', () => mkScreenStub('SalaryAdvanceLedgerScreen')());
jest.mock('@features/payroll/screens/PayrollPeriodsScreen', () => mkScreenStub('PayrollPeriodsScreen')());
jest.mock('@features/payroll/screens/PayrollPeriodDetailScreen', () => mkScreenStub('PayrollPeriodDetailScreen')());
jest.mock('@features/payroll/screens/SalarySlipScreen', () => mkScreenStub('SalarySlipScreen')());
jest.mock('@features/income/screens/IncomeLedgerScreen', () => mkScreenStub('IncomeLedgerScreen')());
jest.mock('@features/income/screens/IncomeDetailScreen', () => mkScreenStub('IncomeDetailScreen')());
jest.mock('@features/expenses/screens/ExpenseLedgerScreen', () => mkScreenStub('ExpenseLedgerScreen')());
jest.mock('@features/expenses/screens/ExpenseDetailScreen', () => mkScreenStub('ExpenseDetailScreen')());
jest.mock('@features/expenses/screens/ClosedPeriodsScreen', () => mkScreenStub('ClosedPeriodsScreen')());
jest.mock('@features/cash/screens/CashAdjustmentScreen', () => mkScreenStub('CashAdjustmentScreen')());

import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSessionStore } from '@core/session/SessionStore';
import { RootNavigator } from '@navigation/RootNavigator';
import { WorkspaceShellScreen } from '@navigation/WorkspaceShellScreen';
import type { MainTabKey, RootStackParamList } from '@navigation/types';
import {
  BottomSheetModal,
  BusinessSwitcherModal,
  OwnerSwitcherModal,
} from '@shared/components';
import { BottomSheetPortalProvider } from '@shared/components/BottomSheetModal';
import { DarkLedgerTokens, ThemeProvider, VioletLightTokens } from '@theme/theme';

interface RenderedNode {
  type: unknown;
  props: Record<string, unknown>;
  children: RenderedNode[];
}

function cleanupInstance(instance: ComponentInstance): void {
  for (const slot of instance.hooks) {
    if (slot.kind === 'effect' && typeof slot.cleanup === 'function') slot.cleanup();
    if (slot.kind === 'syncStore' && typeof slot.unsub === 'function') slot.unsub();
  }
}

function resetAllInstances(): void {
  for (const inst of instanceMap.values()) cleanupInstance(inst);
  instanceMap.clear();
  visitedPaths.clear();
  pendingEffects.length = 0;
  dirtyInstances.clear();
  contextStack.clear();
  currentInstance = null;
  currentPath = 'root';
  treeDirty = false;
  bailoutEligible = false;
  mockBackListeners.length = 0;
}

function isContextProviderType(typeVal: unknown): boolean {
  if (typeof typeVal !== 'object' || typeVal === null) return false;
  const rec = typeVal as Record<string, unknown>;
  return '_currentValue' in rec || rec.$$typeof === Symbol.for('react.context');
}

function renderElement(node: unknown, path: string): RenderedNode | null {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (typeof node === 'string' || typeof node === 'number') {
    return { type: '#text', props: { value: String(node) }, children: [] };
  }
  if (Array.isArray(node)) {
    const children: RenderedNode[] = [];
    for (let i = 0; i < node.length; i += 1) {
      const child = renderElement(node[i], `${path}[${i}]`);
      if (child) children.push(child);
    }
    return { type: 'Fragment', props: {}, children };
  }
  if (!React.isValidElement(node)) return null;

  const el = node as React.ReactElement<Record<string, unknown>>;
  if (el.type === React.Fragment) {
    const rawChildren = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
    const children: RenderedNode[] = [];
    rawChildren.forEach((child, idx) => {
      const childKey =
        React.isValidElement(child) && child.key !== null ? `k:${String(child.key)}` : `i:${idx}`;
      const rendered = renderElement(child, `${path}.frag.${childKey}`);
      if (rendered) children.push(rendered);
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
      if (instance) cleanupInstance(instance);
      instance = { type: fn, hooks: [], cursor: 0 };
      instanceMap.set(path, instance);
    }
    visitedPaths.add(path);

    if (
      bailoutEligible &&
      !dirtyInstances.has(instance) &&
      shallowEqualProps(instance.lastProps, el.props)
    ) {
      return renderElement(instance.lastOutput, `${path}.c`);
    }
    dirtyInstances.delete(instance);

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
    instance.lastProps = el.props;
    instance.lastOutput = output;
    return renderElement(output, `${path}.c`);
  }

  const rawChildren = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
  const children: RenderedNode[] = [];
  rawChildren.forEach((child, idx) => {
    const childKey =
      React.isValidElement(child) && child.key !== null ? `k:${String(child.key)}` : `i:${idx}`;
    const rendered = renderElement(child, `${path}.${String(el.type)}.${childKey}`);
    if (rendered) children.push(rendered);
  });
  return { type: el.type, props: el.props, children };
}

function runRenderAndEffects(factory: () => React.ReactElement): RenderedNode | null {
  let tree: RenderedNode | null = null;
  const rootEl = factory();
  for (let pass = 0; pass < 25; pass += 1) {
    treeDirty = false;
    bailoutEligible = pass > 0;
    visitedPaths.clear();
    pendingEffects.length = 0;
    tree = renderElement(rootEl, 'root');
    for (const [path, inst] of Array.from(instanceMap.entries())) {
      if (!visitedPaths.has(path)) {
        cleanupInstance(inst);
        instanceMap.delete(path);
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
  throw new Error('Exceeded max render passes.');
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function mountAndFlush(factory: () => React.ReactElement) {
  resetAllInstances();
  let tree = runRenderAndEffects(factory);
  await flushMicrotasks();
  tree = runRenderAndEffects(factory);
  await flushMicrotasks();
  tree = runRenderAndEffects(factory);
  return {
    getTree: () => tree,
    flush: async () => {
      tree = runRenderAndEffects(factory);
      await flushMicrotasks();
      tree = runRenderAndEffects(factory);
      await flushMicrotasks();
      tree = runRenderAndEffects(factory);
      return tree;
    },
    unmount: () => resetAllInstances(),
  };
}

function findNodes(root: RenderedNode | null, predicate: (n: RenderedNode) => boolean): RenderedNode[] {
  if (!root) return [];
  const matches: RenderedNode[] = predicate(root) ? [root] : [];
  for (const child of root.children) matches.push(...findNodes(child, predicate));
  return matches;
}

function findByType(root: RenderedNode | null, typeName: string): RenderedNode[] {
  return findNodes(root, (n) => n.type === typeName);
}

function collectText(root: RenderedNode | null): string[] {
  if (!root) return [];
  if (root.type === '#text') return [String(root.props.value)];
  return root.children.flatMap(collectText);
}

function flattenStyle(styleProp: unknown): Record<string, unknown> {
  const resolved = typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp;
  const list = Array.isArray(resolved) ? resolved.flat(Infinity) : [resolved];
  const merged: Record<string, unknown> = {};
  for (const item of list) {
    if (item && typeof item === 'object') Object.assign(merged, item);
  }
  return merged;
}

function fireHardwareBack(): boolean {
  for (let i = mockBackListeners.length - 1; i >= 0; i -= 1) {
    if (mockBackListeners[i]()) return true;
  }
  return false;
}

type ShellNavProp = NativeStackScreenProps<RootStackParamList, 'WorkspaceShell'>['navigation'];

function makeNavProp() {
  return {
    navigate: mockNavNavigate,
    addListener: mockNavAddListener,
  } as unknown as ShellNavProp;
}

describe('RED-004 App Shell, Context Switchers, Canonical Tabs & AppLock Ownership', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAllInstances();
    useSessionStore.getState().resetSessionState();
    useSessionStore.getState().setDatabaseReady(3, '4.7.0 community');
    useSessionStore.getState().setActiveOwner('o1', 'Ezhil Owner');
    useSessionStore.getState().setActiveBusiness('b1', 'Beta Store', 'INR');

    mockListOwnersWithCounts.mockResolvedValue([
      { id: 'o1', displayName: 'Ezhil Owner', businessCount: 2 },
      { id: 'o2', displayName: 'Kumar Partner', businessCount: 1 },
    ]);
    mockListBusinesses.mockResolvedValue([
      { id: 'b1', name: 'Beta Store', currencyCode: 'INR', status: 'ACTIVE' },
      { id: 'b2', name: 'Old Mart', currencyCode: 'USD', status: 'ARCHIVED' },
    ]);
    mockIsAppLockEnabled.mockResolvedValue(true);
    mockGetLockoutState.mockResolvedValue({ consecutiveFailures: 0, remainingLockoutMs: 0 });
    mockLoadPreferences.mockResolvedValue({
      themeMode: 'light',
      security: { biometricEnabled: false, autoLockTimeoutSec: 0, flagSecureEnabled: true },
    });
    mockGetBiometricCapability.mockResolvedValue({ available: false });
    mockVerifyPin.mockResolvedValue({ valid: true, remainingLockoutMs: 0, consecutiveFailures: 0 });
    mockSwitchActiveOwner.mockResolvedValue({
      status: 'PIN_REQUIRED',
      targetOwner: { id: 'o2', displayName: 'Kumar Partner' },
    });
    mockSwitchActiveBusiness.mockResolvedValue(undefined);
  });

  it('renders purple gradient header, curved surface, canonical 5 BottomTabBar tabs, initialTab support, and Light/Dark themes', async () => {
    const renderShell = (mode: 'light' | 'dark', initialTab?: MainTabKey) =>
      React.createElement(ThemeProvider, {
        initialMode: mode,
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(WorkspaceShellScreen, {
            navigation: makeNavProp(),
            route: {
              key: 'WorkspaceShell-1',
              name: 'WorkspaceShell',
              params: initialTab ? { initialTab } : undefined,
            },
            onWorkspaceReset: jest.fn(),
          }),
        }),
      });

    const app = await mountAndFlush(() => renderShell('light', 'Team'));
    const tree = app.getTree();

    expect(findByType(tree, 'EmployeeDirectoryScreen')).toHaveLength(1);
    expect(findByType(tree, 'LinearGradient').length).toBeGreaterThanOrEqual(1);
    expect(collectText(tree)).toContain('RUVILO');
    expect(collectText(tree)).toContain('Offline · Encrypted');
    expect(collectText(tree)).toContain('Ezhil Owner');
    expect(collectText(tree)).toContain('Beta Store (INR)');

    const tabBar = findNodes(tree, (n) => n.props.testID === 'workspace-bottom-tab-bar')[0];
    expect(tabBar).toBeTruthy();
    const tabs = findByType(tabBar, 'Pressable');
    expect(tabs).toHaveLength(5);
    expect(tabs.map((t) => t.props.accessibilityLabel)).toEqual([
      'Home tab',
      'Money tab',
      'Team tab',
      'Reports tab',
      'More tab',
    ]);
    expect(tabs[2].props.accessibilityState).toEqual({ selected: true });
    for (const t of tabs) {
      expect(flattenStyle(t.props.style).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Legacy Unicode glyphs must no longer appear in WorkspaceShellScreen tab bar
    const tabTexts = collectText(tabBar);
    expect(tabTexts).not.toContain('⌂');
    expect(tabTexts).not.toContain('◎');

    // Switch to Reports tab -> mounts BusinessReportsScreen and supports Business | Consolidated mode inside Reports tab without new RootStack route
    (tabs[3].props.onPress as () => void)();
    const reportsTree = await app.flush();
    expect(findByType(reportsTree, 'BusinessReportsScreen')).toHaveLength(1);
    const consolidatedModeBtn = findNodes(
      reportsTree,
      (n) => n.props.testID === 'reports-mode-consolidated'
    )[0];
    expect(consolidatedModeBtn).toBeTruthy();
    (consolidatedModeBtn.props.onPress as () => void)();
    const consolidatedTree = await app.flush();
    expect(findByType(consolidatedTree, 'ConsolidatedReportsScreen')).toHaveLength(1);
    app.unmount();

    // Verify Dark Ledger token propagation on shell
    const darkApp = await mountAndFlush(() => renderShell('dark'));
    const darkGradient = findByType(darkApp.getTree(), 'LinearGradient')[0];
    expect(darkGradient.props.colors).toEqual(DarkLedgerTokens.colors.primaryGradient);
    expect(VioletLightTokens.colors.primaryGradient).toEqual(['#4C1D95', '#6D28D9', '#7C3AED']);
    darkApp.unmount();
  });

  it('deduplicates global AppLockScreen: RootNavigator owns global lock while WorkspaceShell mounts only pending owner-switch challenge', async () => {
    useSessionStore.getState().setLocked(true);

    const rootApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(RootNavigator),
      })
    );

    const tree = rootApp.getTree();
    expect(mockKeyboardDismiss).toHaveBeenCalled();

    // Only ONE global lock modal/title ("RUVILO Locked") is mounted; owner-switch challenge stays hidden
    const textAll = collectText(tree);
    expect(textAll.filter((t) => t === 'RUVILO Locked')).toHaveLength(1);
    expect(textAll).not.toContain('Verify Owner Switch');
    expect(findNodes(tree, (n) => n.props.testID === 'owner-switch-lock-challenge')).toHaveLength(0);

    // Hardware Back under global RootNavigator lock must invoke BackHandler.exitApp()
    expect(fireHardwareBack()).toBe(true);
    expect(mockBackHandlerExitApp).toHaveBeenCalledTimes(1);

    // Enter 4-digit PIN -> unlocks session with { unlockSession: true }
    const digits = findNodes(
      tree,
      (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).startsWith('Digit ')
    );
    (digits[0].props.onPress as () => void)();
    (digits[1].props.onPress as () => void)();
    (digits[2].props.onPress as () => void)();
    (digits[3].props.onPress as () => void)();
    const unlockedTree = await rootApp.flush();
    const unlockBtn = findNodes(
      unlockedTree,
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Unlock Workspace'
    )[0];
    (unlockBtn.props.onPress as () => void)();
    await flushMicrotasks();
    expect(mockVerifyPin).toHaveBeenCalledWith('1234', { unlockSession: true });
    rootApp.unmount();
  });

  it('handles pending owner-switch PIN challenge cleanly without affecting global lock or exiting app on Back', async () => {
    useSessionStore.getState().setLocked(false);

    const shellApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(WorkspaceShellScreen, {
            navigation: makeNavProp(),
            route: { key: 'WorkspaceShell-1', name: 'WorkspaceShell', params: undefined },
            onWorkspaceReset: jest.fn(),
          }),
        }),
      })
    );

    // Open Owner Switcher & tap Kumar Partner (PIN protected)
    const ownerTrigger = findNodes(
      shellApp.getTree(),
      (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).startsWith('Switch owner,')
    )[0];
    (ownerTrigger.props.onPress as () => void)();
    const withSheet = await shellApp.flush();

    const kumarCard = findNodes(
      withSheet,
      (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).startsWith('Kumar Partner')
    )[0];
    (kumarCard.props.onPress as () => void)();
    const challengeTree = await shellApp.flush();

    expect(findNodes(challengeTree, (n) => n.props.testID === 'owner-switch-lock-challenge')).toHaveLength(1);
    expect(collectText(challengeTree)).toContain('Verify Owner Switch');
    expect(collectText(challengeTree)).toContain('Verify App PIN to switch to Kumar Partner');

    // Hardware Back cancels owner switch without exiting app
    expect(fireHardwareBack()).toBe(true);
    const cancelledTree = await shellApp.flush();
    expect(mockBackHandlerExitApp).not.toHaveBeenCalled();
    expect(findNodes(cancelledTree, (n) => n.props.testID === 'owner-switch-lock-challenge')).toHaveLength(0);

    // Re-trigger challenge and complete PIN unlock -> calls verifyPin with { unlockSession: false } & switches owner
    const ownerTriggerAgain = findNodes(
      cancelledTree,
      (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).startsWith('Switch owner,')
    )[0];
    (ownerTriggerAgain.props.onPress as () => void)();
    const sheet2 = await shellApp.flush();
    (
      findNodes(
        sheet2,
        (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).startsWith('Kumar Partner')
      )[0].props.onPress as () => void
    )();
    const challenge2 = await shellApp.flush();

    const digits = findNodes(
      challenge2,
      (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).startsWith('Digit ')
    );
    (digits[0].props.onPress as () => void)();
    (digits[1].props.onPress as () => void)();
    (digits[2].props.onPress as () => void)();
    (digits[3].props.onPress as () => void)();
    const readyChallenge = await shellApp.flush();

    const unlockBtn = findNodes(
      readyChallenge,
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Unlock Workspace'
    )[0];
    (unlockBtn.props.onPress as () => void)();
    await flushMicrotasks();
    await shellApp.flush();

    expect(mockVerifyPin).toHaveBeenCalledWith('1234', { unlockSession: false });
    expect(mockSwitchActiveOwner).toHaveBeenCalledWith('o2', { pinVerified: true });
    shellApp.unmount();
  });

  it('filters owners/businesses cleanly in switcher modals, preserves archived read-only guard, and pops stacked sheets LIFO on Back', async () => {
    const ownerSearchApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(OwnerSwitcherModal, {
          visible: true,
          onClose: jest.fn(),
          onCreateOwner: jest.fn(),
          onRequirePinChallenge: jest.fn(),
          owners: [
            { id: 'o1', displayName: 'Ezhil Owner', businessCount: 2, isPinProtected: false },
            { id: 'o2', displayName: 'Kumar Partner', businessCount: 1, isPinProtected: true },
            { id: 'o3', displayName: 'Suresh', businessCount: 3, isPinProtected: false },
            { id: 'o4', displayName: 'Anitha', businessCount: 1, isPinProtected: false },
          ],
        }),
      })
    );
    const ownerInputs = findByType(ownerSearchApp.getTree(), 'TextInput');
    expect(ownerInputs).toHaveLength(1);
    (ownerInputs[0].props.onChangeText as (t: string) => void)('ani');
    const filteredOwnersTree = await ownerSearchApp.flush();
    expect(collectText(filteredOwnersTree)).toContain('Anitha');
    expect(collectText(filteredOwnersTree)).not.toContain('Kumar Partner');
    ownerSearchApp.unmount();

    const bizApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BusinessSwitcherModal, {
          visible: true,
          onClose: jest.fn(),
          onCreateBusiness: jest.fn(),
          businesses: [
            { id: 'b1', name: 'Beta Store', currencyCode: 'INR', status: 'ACTIVE' },
            { id: 'b2', name: 'Old Branch', currencyCode: 'INR', status: 'ARCHIVED' },
          ],
        }),
      })
    );
    expect(collectText(bizApp.getTree())).not.toContain('Old Branch');
    const archivedSwitch = findNodes(
      bizApp.getTree(),
      (n) => n.type === 'Pressable' && n.props.accessibilityRole === 'switch'
    )[0];
    (archivedSwitch.props.onPress as () => void)();
    const bizWithArchived = await bizApp.flush();
    expect(collectText(bizWithArchived)).toContain('Old Branch');
    expect(collectText(bizWithArchived)).toContain('Read-only archived workspace');
    const archivedPressables = findNodes(
      bizWithArchived,
      (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).includes('Old Branch')
    );
    expect(archivedPressables).toHaveLength(0);
    bizApp.unmount();

    // Nested BottomSheetModal stacking: inline onClose re-renders must still dismiss topmost inner sheet first
    const onCloseOuter = jest.fn();
    const onCloseInner = jest.fn();
    let tick = 0;
    const stackedApp = await mountAndFlush(() => {
      tick += 1;
      const outerClose = () => onCloseOuter(tick);
      const innerClose = () => onCloseInner(tick);
      return React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(
            React.Fragment,
            null,
            React.createElement(BottomSheetModal, {
              visible: true,
              title: 'Outer Sheet',
              onClose: outerClose,
              children: React.createElement('Text', null, `Tick ${tick}`),
            }),
            React.createElement(BottomSheetModal, {
              visible: true,
              title: 'Inner Picker',
              onClose: innerClose,
              children: React.createElement('Text', null, 'Option A'),
            })
          ),
        }),
      });
    });
    // Force a parent re-render with fresh inline onClose closures
    await stackedApp.flush();
    expect(fireHardwareBack()).toBe(true);
    expect(onCloseInner).toHaveBeenCalledTimes(1);
    expect(onCloseOuter).not.toHaveBeenCalled();
    stackedApp.unmount();
  });
});
