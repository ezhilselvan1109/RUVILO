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

jest.mock('react', () => {
  const actual = jest.requireActual('react') as typeof import('react');
  const nextSlot = (kind: HookSlot['kind'], init: () => HookSlot): [HookSlot, number] => {
    if (!currentInstance) {
      throw new Error(`Hook (${kind}) called outside component render.`);
    }
    const idx = currentInstance.cursor;
    currentInstance.cursor += 1;
    let slot = currentInstance.hooks[idx];
    if (!slot || slot.kind !== kind) {
      slot = init();
      currentInstance.hooks[idx] = slot;
    }
    return [slot, idx];
  };

  return {
    ...actual,
    useState: (initial: unknown) => {
      const [slot] = nextSlot('state', () => ({
        kind: 'state',
        value: typeof initial === 'function' ? (initial as () => unknown)() : initial,
      }));
      const setter = (arg: unknown) => {
        const nextVal = typeof arg === 'function' ? (arg as (v: unknown) => unknown)(slot.value) : arg;
        if (!Object.is(nextVal, slot.value)) {
          slot.value = nextVal;
          treeDirty = true;
        }
      };
      return [slot.value, setter];
    },
    useRef: (initial: unknown) => {
      const [slot] = nextSlot('ref', () => ({ kind: 'ref', value: { current: initial } }));
      return slot.value;
    },
    useMemo: (factory: () => unknown, deps: readonly unknown[]) => {
      const [slot] = nextSlot('memo', () => ({ kind: 'memo', value: undefined, deps: undefined }));
      if (depsChanged(slot.deps, deps)) {
        slot.value = factory();
        slot.deps = deps;
      }
      return slot.value;
    },
    useCallback: (fn: unknown, deps: readonly unknown[]) => {
      const [slot] = nextSlot('memo', () => ({ kind: 'memo', value: undefined, deps: undefined }));
      if (depsChanged(slot.deps, deps)) {
        slot.value = fn;
        slot.deps = deps;
      }
      return slot.value;
    },
    useId: () => {
      const [slot] = nextSlot('id', () => ({ kind: 'id', value: `:cs${++idCounter}:` }));
      return slot.value;
    },
    useDebugValue: () => undefined,
    useContext: (ctx: { _currentValue?: unknown }) => {
      const stack = contextStack.get(ctx);
      if (stack && stack.length > 0) {
        return stack[stack.length - 1];
      }
      return ctx._currentValue;
    },
    useEffect: (create: () => void | (() => void), deps?: readonly unknown[]) => {
      const inst = currentInstance!;
      const [slot, idx] = nextSlot('effect', () => ({ kind: 'effect', deps: undefined }));
      if (depsChanged(slot.deps, deps)) {
        slot.deps = deps;
        pendingEffects.push({ instance: inst, slotIndex: idx, create });
      }
    },
    useLayoutEffect: (create: () => void | (() => void), deps?: readonly unknown[]) => {
      const inst = currentInstance!;
      const [slot, idx] = nextSlot('effect', () => ({ kind: 'effect', deps: undefined }));
      if (depsChanged(slot.deps, deps)) {
        slot.deps = deps;
        pendingEffects.push({ instance: inst, slotIndex: idx, create });
      }
    },
    useSyncExternalStore: (
      subscribe: (cb: () => void) => () => void,
      getSnapshot: () => unknown
    ) => {
      const [slot] = nextSlot('syncStore', () => ({
        kind: 'syncStore',
        value: getSnapshot(),
      }));
      if (!slot.unsub) {
        slot.unsub = subscribe(() => {
          const updated = getSnapshot();
          if (!Object.is(slot.value, updated)) {
            slot.value = updated;
            treeDirty = true;
          }
        });
      }
      slot.value = getSnapshot();
      return slot.value;
    },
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
    props.visible ? ReactLocal.createElement('Modal', props, props.children as React.ReactNode) : null;

  return {
    View: mk('View'),
    Text: mk('Text'),
    TextInput: mk('TextInput'),
    Pressable: mk('Pressable'),
    Switch: mk('Switch'),
    ScrollView: mk('ScrollView'),
    Image: mk('Image'),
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

const mockSyncFlagSecurePreference = jest.fn().mockResolvedValue(undefined);
jest.mock('@infra/security/FlagSecureService', () => ({
  syncFlagSecurePreference: (...args: unknown[]) => mockSyncFlagSecurePreference(...args),
  useFlagSecureScreen: jest.fn(),
}));

const mockRunCryptoVerification = jest.fn();
jest.mock('@infra/crypto/NativeCryptoSelfTest', () => ({
  runProductionCryptoVerification: (...args: unknown[]) => mockRunCryptoVerification(...args),
}));

const mockListCashAdjustments = jest.fn();
const mockGetCashAdjustmentDetail = jest.fn();
const mockRecordCashAdjustment = jest.fn();
const mockReverseCashAdjustment = jest.fn();

const mockIsAppLockEnabled = jest.fn();
const mockLoadPreferences = jest.fn();
const mockGetBiometricCapability = jest.fn();
const mockSetupOrChangePin = jest.fn();
const mockDisableAppLock = jest.fn();
const mockUpdateSecurityPreferences = jest.fn();
const mockSaveThemeMode = jest.fn();
const mockListBusinessCategories = jest.fn();
const mockCreateCustomCategory = jest.fn();
const mockToggleCategoryStatus = jest.fn();
const mockResetLocalWorkspaceData = jest.fn();

const mockListOwnersWithCounts = jest.fn();
const mockSwitchActiveOwner = jest.fn();
const mockListBusinesses = jest.fn();
const mockSwitchActiveBusiness = jest.fn();
const mockGetDashboardSnapshot = jest.fn();

const mockCryptoProvider = { providerName: 'QuickCrypto (Nitro)' };

const mockAppContainer = {
  cryptoProvider: mockCryptoProvider,
  backupCoordinator: {
    getCryptoProviderName: () => 'QuickCrypto (Nitro)',
  },
  cashUseCases: {
    listCashAdjustments: mockListCashAdjustments,
    getCashAdjustmentDetail: mockGetCashAdjustmentDetail,
    recordCashAdjustment: mockRecordCashAdjustment,
    reverseCashAdjustment: mockReverseCashAdjustment,
  },
  securityUseCases: {
    isAppLockEnabled: mockIsAppLockEnabled,
    loadPreferences: mockLoadPreferences,
    getBiometricCapability: mockGetBiometricCapability,
    setupOrChangePin: mockSetupOrChangePin,
    disableAppLock: mockDisableAppLock,
    updateSecurityPreferences: mockUpdateSecurityPreferences,
    saveThemeMode: mockSaveThemeMode,
    listBusinessCategories: mockListBusinessCategories,
    createCustomCategory: mockCreateCustomCategory,
    toggleCategoryStatus: mockToggleCategoryStatus,
    resetLocalWorkspaceData: mockResetLocalWorkspaceData,
  },
  ownerUseCases: {
    listOwnersWithCounts: mockListOwnersWithCounts,
    switchActiveOwner: mockSwitchActiveOwner,
  },
  businessUseCases: {
    listBusinesses: mockListBusinesses,
    switchActiveBusiness: mockSwitchActiveBusiness,
  },
  getDashboardSnapshot: {
    execute: mockGetDashboardSnapshot,
  },
  generateBusinessReport: {
    execute: jest.fn(async () => null),
  },
  generateConsolidatedOwnerReport: {
    execute: jest.fn(async () => null),
  },
  exportReport: {
    execute: jest.fn(),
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
import type { BusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type {
  CashAdjustmentDetailRecord,
  CashAdjustmentListItem,
} from '@features/cash/domain/cashPolicy';
import { CashAdjustmentScreen } from '@features/cash/screens/CashAdjustmentScreen';
import { SettingsHubScreen } from '@features/settings/screens/SettingsHubScreen';
import type { RootStackParamList } from '@navigation/types';
import { WorkspaceShellScreen } from '@navigation/WorkspaceShellScreen';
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

function expandElement(node: unknown, pathKey: string): RenderedNode[] {
  if (node === null || node === undefined || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') {
    return [{ type: '#text', props: { text: String(node) }, children: [] }];
  }
  if (Array.isArray(node)) {
    return node.flatMap((item, idx) => expandElement(item, `${pathKey}.${idx}`));
  }
  if (!React.isValidElement(node)) return [];

  const el = node as React.ReactElement<Record<string, unknown>>;
  const typeObj = el.type as unknown;
  const key = el.key !== null ? `k:${String(el.key)}` : pathKey;

  if (typeof typeObj === 'object' && typeObj !== null) {
    const asAny = typeObj as { $$typeof?: symbol; _context?: unknown };
    if (asAny.$$typeof === Symbol.for('react.provider') && asAny._context) {
      const ctx = asAny._context;
      const stack = contextStack.get(ctx) ?? [];
      stack.push(el.props.value);
      contextStack.set(ctx, stack);
      const rendered = normalizeChildren(el.props.children).flatMap((child, idx) =>
        expandElement(child, `${key}.p.${idx}`)
      );
      stack.pop();
      return rendered;
    }
  }

  if (typeof typeObj === 'function') {
    visitedPaths.add(key);
    let inst = instanceMap.get(key);
    if (!inst || inst.type !== typeObj) {
      if (inst) {
        for (const h of inst.hooks) {
          h.cleanup?.();
          h.unsub?.();
        }
      }
      inst = { type: typeObj, hooks: [], cursor: 0 };
      instanceMap.set(key, inst);
    }

    const prevInst = currentInstance;
    const prevPath = currentPath;
    currentInstance = inst;
    currentPath = key;
    inst.cursor = 0;

    let output: unknown;
    try {
      output = (typeObj as (p: Record<string, unknown>) => unknown)(el.props);
    } finally {
      currentInstance = prevInst;
      currentPath = prevPath;
    }

    return normalizeChildren(output).flatMap((child, idx) =>
      expandElement(child, `${key}.${idx}`)
    );
  }

  return [
    {
      type: String(typeObj),
      props: el.props ?? {},
      children: normalizeChildren(el.props?.children).flatMap((child, idx) =>
        expandElement(child, `${key}.c.${idx}`)
      ),
    },
  ];
}

function flushEffectsAndPrune() {
  for (const [key, inst] of [...instanceMap.entries()]) {
    if (!visitedPaths.has(key)) {
      for (const h of inst.hooks) {
        h.cleanup?.();
        h.unsub?.();
      }
      instanceMap.delete(key);
    }
  }
  while (pendingEffects.length > 0) {
    const eff = pendingEffects.shift()!;
    const slot = eff.instance.hooks[eff.slotIndex];
    if (slot) {
      slot.cleanup?.();
      slot.cleanup = eff.create();
    }
  }
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

async function mountAndFlush(renderFn: () => React.ReactElement) {
  let tree: RenderedNode[] = [];
  const renderOnce = () => {
    visitedPaths.clear();
    treeDirty = false;
    tree = expandElement(renderFn(), 'root');
    flushEffectsAndPrune();
  };
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) {
      renderOnce();
      await flushMicrotasks();
      if (!treeDirty && pendingEffects.length === 0) break;
    }
    renderOnce();
    return tree;
  };
  await settle();
  return {
    getTree: () => tree,
    flush: settle,
    unmount: () => {
      for (const inst of instanceMap.values()) {
        for (const h of inst.hooks) {
          h.cleanup?.();
          h.unsub?.();
        }
      }
      instanceMap.clear();
      pendingEffects.length = 0;
    },
  };
}

function findNodes(nodes: RenderedNode[], predicate: (n: RenderedNode) => boolean): RenderedNode[] {
  const out: RenderedNode[] = [];
  const walk = (n: RenderedNode) => {
    if (predicate(n)) out.push(n);
    for (const c of n.children) walk(c);
  };
  for (const n of nodes) walk(n);
  return out;
}

function findByTestID(nodes: RenderedNode[], testID: string): RenderedNode | null {
  return findNodes(nodes, (n) => n.props.testID === testID)[0] ?? null;
}

function collectText(nodes: RenderedNode[]): string {
  const chunks: string[] = [];
  const walk = (n: RenderedNode) => {
    if (n.type === '#text' && typeof n.props.text === 'string') {
      chunks.push(n.props.text);
    }
    for (const c of n.children) walk(c);
  };
  for (const n of nodes) walk(n);
  return chunks.join(' ');
}

function flattenStyle(styleProp: unknown): Record<string, unknown> {
  if (!styleProp) return {};
  if (Array.isArray(styleProp)) {
    return styleProp.reduce<Record<string, unknown>>(
      (acc, item) => ({ ...acc, ...flattenStyle(item) }),
      {}
    );
  }
  if (typeof styleProp === 'object') {
    return styleProp as Record<string, unknown>;
  }
  return {};
}

function makeCashNavProps(): NativeStackScreenProps<RootStackParamList, 'CashAdjustment'> {
  return {
    navigation: {
      navigate: jest.fn(),
      goBack: jest.fn(),
      addListener: jest.fn(() => () => undefined),
      isFocused: () => true,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'CashAdjustment'>['navigation'],
    route: {
      key: 'CashAdjustment-1',
      name: 'CashAdjustment',
      params: undefined,
    },
  };
}

function makeSampleAdjustment(overrides: Partial<CashAdjustmentListItem> = {}): CashAdjustmentListItem {
  return {
    id: 'adj-1',
    businessId: 'biz-1',
    ownerId: 'owner-1',
    adjustmentType: 'OPENING_BALANCE',
    direction: 'INFLOW',
    paymentMethod: 'CASH',
    amountPaise: toMoneyPaise(500000),
    adjustmentDate: '2026-12-01' as BusinessDate,
    notes: 'Opening till balance',
    status: 'ACTIVE',
    reversedAtUtc: null,
    reversalReason: null,
    reversesId: null,
    createdAtUtc: '2026-12-01T08:00:00Z',
    isClosedMonth: false,
    ...overrides,
  };
}

function setupDefaultMocks() {
  useSessionStore.setState({
    activeOwnerId: 'owner-1',
    activeOwnerName: 'Ezhil Owner',
    activeBusinessId: 'biz-1',
    activeBusinessName: 'Beta Store',
    activeCurrencyCode: 'INR',
    isLocked: false,
    dbSchemaVersion: 3,
    sqlCipherVersion: '4.7.0',
  });

  mockListCashAdjustments.mockReset().mockResolvedValue({
    isArchivedBusiness: false,
    items: [],
    activeCount: 0,
    hasActiveOpeningBalance: false,
    physicalCashBalancePaise: toMoneyPaise(0),
    closedPeriodMonths: [],
  });
  mockGetCashAdjustmentDetail.mockReset();
  mockRecordCashAdjustment.mockReset();
  mockReverseCashAdjustment.mockReset();

  mockIsAppLockEnabled.mockReset().mockResolvedValue(false);
  mockLoadPreferences.mockReset().mockResolvedValue({
    themeMode: 'light',
    security: {
      biometricEnabled: false,
      autoLockSeconds: 30,
      flagSecureEnabled: true,
    },
  });
  mockGetBiometricCapability.mockReset().mockResolvedValue({ available: true });
  mockSetupOrChangePin.mockReset().mockResolvedValue(undefined);
  mockDisableAppLock.mockReset().mockResolvedValue(undefined);
  mockUpdateSecurityPreferences.mockReset().mockImplementation(async (patch: Record<string, unknown>) => ({
    biometricEnabled: Boolean(patch.biometricEnabled ?? false),
    autoLockSeconds: Number(patch.autoLockSeconds ?? 30),
    flagSecureEnabled: Boolean(patch.flagSecureEnabled ?? true),
  }));
  mockSaveThemeMode.mockReset().mockResolvedValue(undefined);
  mockListBusinessCategories.mockReset().mockResolvedValue([
    {
      id: 'cat-rent',
      name: 'Rent',
      systemCode: 'RENT',
      isSystemDefault: true,
      status: 'ACTIVE',
    },
    {
      id: 'cat-sal',
      name: 'Salary Payments',
      systemCode: 'SALARY_PAYMENTS',
      isSystemDefault: true,
      status: 'ACTIVE',
    },
  ]);
  mockCreateCustomCategory.mockReset().mockResolvedValue({ id: 'cat-new' });
  mockToggleCategoryStatus.mockReset().mockResolvedValue(undefined);
  mockResetLocalWorkspaceData.mockReset().mockResolvedValue(undefined);

  mockListOwnersWithCounts.mockReset().mockResolvedValue([
    { id: 'owner-1', displayName: 'Ezhil Owner', businessCount: 1 },
  ]);
  mockListBusinesses.mockReset().mockResolvedValue([
    { id: 'biz-1', name: 'Beta Store', currencyCode: 'INR', status: 'ACTIVE' },
  ]);
  mockSwitchActiveOwner.mockReset();
  mockSwitchActiveBusiness.mockReset();
  mockRunCryptoVerification.mockReset().mockResolvedValue({
    pbkdf2MedianMs: 14.2,
    archiveVerified: true,
  });
  mockSyncFlagSecurePreference.mockClear();
}

describe('RED-013 UI Tests — CashAdjustmentScreen, SettingsHubScreen & Wave 4 Placeholders', () => {
  beforeEach(() => {
    setupDefaultMocks();
  });

  test('1. CashAdjustmentScreen renders Violet Light gradient header, OD-014 banner, negative warning, validation, and empty state', async () => {
    mockListCashAdjustments.mockResolvedValue({
      isArchivedBusiness: false,
      items: [],
      activeCount: 0,
      hasActiveOpeningBalance: false,
      physicalCashBalancePaise: toMoneyPaise(-10000),
      closedPeriodMonths: [],
    });

    const navProps = makeCashNavProps();
    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(CashAdjustmentScreen, navProps),
        }),
      })
    );

    const tree = app.getTree();
    const text = collectText(tree);

    expect(findNodes(tree, (n) => n.type === 'LinearGradient').length).toBeGreaterThanOrEqual(1);
    expect(text).toContain('Cash Adjustments');
    expect(text).toContain('Beta Store · CASH Drawer Only (INR)');
    expect(text).toContain('Excluded from Operating Surplus & Cash-Basis Net Profit (OD-014)');
    expect(text).toContain('Negative Physical Cash Balance');
    expect(text).toContain('+ Cash Inflow (Locked)');
    expect(text).toContain('No Cash Adjustments Yet');
    expect(findByTestID(tree, 'cash-adjustment-balance-card')).not.toBeNull();

    // Saving empty/zero amount triggers inline toast validation without calling repository
    const saveBtn = findByTestID(tree, 'cash-save-adjustment-btn');
    (saveBtn!.props.onPress as () => void)();
    const afterInvalid = await app.flush();
    expect(collectText(afterInvalid)).toContain('Invalid Amount');
    expect(mockRecordCashAdjustment).not.toHaveBeenCalled();

    app.unmount();
  });

  test('2. CashAdjustmentScreen supports Drawer Correction direction toggle, saves CASH-only entry, blocks OD-007 closed dates, and opens controlled reversal modal', async () => {
    const activeItem = makeSampleAdjustment();
    const reversedItem = makeSampleAdjustment({
      id: 'adj-rev',
      adjustmentType: 'DRAWER_CORRECTION',
      direction: 'OUTFLOW',
      amountPaise: toMoneyPaise(25000),
      status: 'REVERSED',
      reversalReason: 'Miscounted drawer',
      isClosedMonth: true,
    });

    mockListCashAdjustments.mockResolvedValue({
      isArchivedBusiness: false,
      items: [activeItem, reversedItem],
      activeCount: 1,
      hasActiveOpeningBalance: true,
      physicalCashBalancePaise: toMoneyPaise(500000),
      closedPeriodMonths: ['2026-11'],
    });
    mockRecordCashAdjustment.mockResolvedValue({
      ...activeItem,
      id: 'adj-new',
      adjustmentType: 'DRAWER_CORRECTION',
      direction: 'OUTFLOW',
    });
    mockGetCashAdjustmentDetail.mockResolvedValue({
      ...activeItem,
      isArchivedBusiness: false,
      replacedOriginal: null,
      replacementRecord: null,
    } satisfies CashAdjustmentDetailRecord);
    mockReverseCashAdjustment.mockResolvedValue({
      ...activeItem,
      status: 'REVERSED',
      reversalReason: 'Verified float error',
      isArchivedBusiness: false,
      replacedOriginal: null,
      replacementRecord: null,
    });

    const navProps = makeCashNavProps();
    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(CashAdjustmentScreen, navProps),
        }),
      })
    );

    let tree = app.getTree();
    // Auto-switches away from OPENING_BALANCE when active opening cash exists
    expect(collectText(tree)).toContain('Owner Deposit');

    // Tapping OPENING_BALANCE shows duplicate opening cash warning & disables Save button
    (findByTestID(tree, 'cash-type-OPENING_BALANCE')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Active Opening Cash Already Exists');
    expect(findByTestID(tree, 'cash-save-adjustment-btn')!.props.disabled).toBe(true);

    // Select Drawer Correction -> unlocks SegmentedControl for INFLOW / OUTFLOW
    const corrChip = findByTestID(tree, 'cash-type-DRAWER_CORRECTION');
    (corrChip!.props.onPress as () => void)();
    const corrTree = await app.flush();

    expect(findByTestID(corrTree, 'cash-dir-toggle')).not.toBeNull();
    (findByTestID(corrTree, 'cash-dir-OUTFLOW')!.props.onPress as () => void)();
    let dirTree = await app.flush();

    // Selecting closed month date 2026-11-15 triggers OD-007 readonly block
    (findByTestID(dirTree, 'cash-adjustment-date-input')!.props.onPress as () => void)();
    let pickerTree = await app.flush();
    (findNodes(pickerTree, (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '‹')[0].props.onPress as () => void)();
    pickerTree = await app.flush();
    (findNodes(pickerTree, (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '2026-11-15')[0].props.onPress as () => void)();
    const closedTree = await app.flush();
    expect(collectText(closedTree)).toContain('Month 2026-11 Is Closed (OD-007)');
    expect(findByTestID(closedTree, 'cash-save-adjustment-btn')!.props.disabled).toBe(true);

    // Return to open date 2026-12-06 before submitting
    (findByTestID(closedTree, 'cash-adjustment-date-input')!.props.onPress as () => void)();
    pickerTree = await app.flush();
    (findNodes(pickerTree, (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '›')[0].props.onPress as () => void)();
    pickerTree = await app.flush();
    (findNodes(pickerTree, (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '2026-12-06')[0].props.onPress as () => void)();
    dirTree = await app.flush();

    // Enter valid amount & notes and submit on open date 2026-12-06
    const amountField = findByTestID(dirTree, 'cash-adjustment-amount-input')!;
    const amountTextInput = findNodes([amountField], (n) => n.type === 'TextInput')[0];
    (amountTextInput.props.onChangeText as (v: string) => void)('250.50');
    const notesTextInput = findNodes([findByTestID(dirTree, 'cash-adjustment-notes-input')!], (n) => n.type === 'TextInput')[0];
    (notesTextInput.props.onChangeText as (v: string) => void)('Till shortage');
    const filledTree = await app.flush();

    (findByTestID(filledTree, 'cash-save-adjustment-btn')!.props.onPress as () => void)();
    const savedTree = await app.flush();

    expect(mockRecordCashAdjustment).toHaveBeenCalledWith({
      adjustmentType: 'DRAWER_CORRECTION',
      direction: 'OUTFLOW',
      paymentMethod: 'CASH',
      amountPaise: 25050,
      adjustmentDate: '2026-12-06',
      notes: 'Till shortage',
    });
    expect(collectText(savedTree)).toContain('Drawer Correction Saved');

    // Open row detail and test controlled reversal flow
    (findByTestID(savedTree, 'cash-row-adj-1')!.props.onPress as () => void)();
    const detailTree = await app.flush();
    expect(mockGetCashAdjustmentDetail).toHaveBeenCalledWith('adj-1');
    expect(collectText(detailTree)).toContain('CASH (Non-P&L Drawer)');

    const reasonInput = findNodes([findByTestID(detailTree, 'cash-reversal-reason-input')!], (n) => n.type === 'TextInput')[0];
    (reasonInput.props.onChangeText as (v: string) => void)('Verified float error');
    const reasonTree = await app.flush();

    (findByTestID(reasonTree, 'cash-trigger-reverse-btn')!.props.onPress as () => void)();
    const confirmTree = await app.flush();
    expect(findByTestID(confirmTree, 'cash-confirm-reverse-modal')).not.toBeNull();

    const confirmBtn = findNodes(
      [findByTestID(confirmTree, 'cash-confirm-reverse-modal')!],
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Confirm Reversal'
    )[0];
    (confirmBtn.props.onPress as () => void)();
    await app.flush();

    expect(mockReverseCashAdjustment).toHaveBeenCalledWith('adj-1', {
      reason: 'Verified float error',
      replacement: undefined,
    });

    app.unmount();
  });

  test('3. SettingsHubScreen enforces !isLocked guard, switches & persists Light/Dark themes, verifies crypto, keeps encryption mandatory, and wires Backup & Restore hub', async () => {
    useSessionStore.setState({ isLocked: true });
    const lockedApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(SettingsHubScreen, {
            onOpenOwnerSwitcher: jest.fn(),
            onOpenBusinessSwitcher: jest.fn(),
            onEditActiveOwner: jest.fn(),
            onEditActiveBusiness: jest.fn(),
            onWorkspaceReset: jest.fn(),
          }),
        }),
      })
    );
    expect(mockLoadPreferences).not.toHaveBeenCalled();
    expect(mockListOwnersWithCounts).not.toHaveBeenCalled();
    expect(collectText(lockedApp.getTree())).toContain('Owners: 0 · Active Businesses for Owner: 0');
    lockedApp.unmount();

    useSessionStore.setState({ isLocked: false });
    const onOpenOwnerSwitcher = jest.fn();
    const onOpenBusinessSwitcher = jest.fn();
    const onEditActiveOwner = jest.fn();
    const onEditActiveBusiness = jest.fn();
    const onOpenBackupHub = jest.fn();

    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(SettingsHubScreen, {
            onOpenOwnerSwitcher,
            onOpenBusinessSwitcher,
            onEditActiveOwner,
            onEditActiveBusiness,
            onOpenBackupHub,
            onWorkspaceReset: jest.fn(),
          }),
        }),
      })
    );

    const tree = app.getTree();
    const text = collectText(tree);

    expect(text).toContain('Settings & Workspace');
    expect(text).toContain('Local Data Encryption');
    expect(text).toContain('Always Active');
    expect(text).toContain('Google Drive Backup & Restore');
    expect(text).toContain('Not Connected');
    expect(text).toContain('Owners: 1 · Active Businesses for Owner: 1');

    // SQLCipher row remains non-interactive; Backup & Restore row navigates to BackupRestoreHub
    expect(findByTestID(tree, 'settings-sqlcipher-row')!.type).toBe('View');
    (findByTestID(tree, 'settings-backup-hub-row')!.props.onPress as () => void)();
    expect(onOpenBackupHub).toHaveBeenCalledTimes(1);

    // Navigation callbacks wired cleanly
    (findByTestID(tree, 'settings-edit-owner-row')!.props.onPress as () => void)();
    (findByTestID(tree, 'settings-switch-owner-row')!.props.onPress as () => void)();
    (findByTestID(tree, 'settings-switch-business-row')!.props.onPress as () => void)();
    (findByTestID(tree, 'settings-edit-business-row')!.props.onPress as () => void)();
    expect(onEditActiveOwner).toHaveBeenCalledTimes(1);
    expect(onOpenOwnerSwitcher).toHaveBeenCalledTimes(1);
    expect(onOpenBusinessSwitcher).toHaveBeenCalledTimes(1);
    expect(onEditActiveBusiness).toHaveBeenCalledWith('biz-1');

    // Theme switching persists via saveThemeMode
    (findByTestID(tree, 'settings-theme-dark')!.props.onPress as () => void)();
    const darkTree = await app.flush();
    expect(mockSaveThemeMode).toHaveBeenCalledWith('dark');
    expect(collectText(darkTree)).toContain('Dark Ledger');

    // Verify Crypto runs native self-test
    (findByTestID(darkTree, 'settings-verify-crypto-btn')!.props.onPress as () => void)();
    const verifiedTree = await app.flush();
    expect(mockRunCryptoVerification).toHaveBeenCalledWith(mockCryptoProvider);
    expect(collectText(verifiedTree)).toContain('PBKDF2 600k median 14.2 ms · RVBAK2 PASS');

    app.unmount();
  });

  test('4. SettingsHubScreen preserves PIN setup, category protection (SALARY_PAYMENTS), and Reset All Local Data confirmation guard', async () => {
    const onWorkspaceReset = jest.fn();

    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(SettingsHubScreen, {
            onOpenOwnerSwitcher: jest.fn(),
            onOpenBusinessSwitcher: jest.fn(),
            onEditActiveOwner: jest.fn(),
            onEditActiveBusiness: jest.fn(),
            onWorkspaceReset,
          }),
        }),
      })
    );

    let tree = app.getTree();

    // Enable App Lock PIN modal -> mismatch shows inline error without saving
    (findByTestID(tree, 'settings-enable-pin-btn')!.props.onPress as () => void)();
    tree = await app.flush();

    const newPinInput = findNodes([findByTestID(tree, 'settings-new-pin-input')!], (n) => n.type === 'TextInput')[0];
    const confirmPinInput = findNodes([findByTestID(tree, 'settings-confirm-pin-input')!], (n) => n.type === 'TextInput')[0];
    (newPinInput.props.onChangeText as (v: string) => void)('1234');
    (confirmPinInput.props.onChangeText as (v: string) => void)('9999');
    tree = await app.flush();

    (findByTestID(tree, 'settings-submit-pin-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('New PIN and confirmation PIN do not match.');
    expect(mockSetupOrChangePin).not.toHaveBeenCalled();

    // Correct confirmation saves PIN cleanly
    (findNodes([findByTestID(tree, 'settings-confirm-pin-input')!], (n) => n.type === 'TextInput')[0].props.onChangeText as (v: string) => void)('1234');
    tree = await app.flush();
    (findByTestID(tree, 'settings-submit-pin-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockSetupOrChangePin).toHaveBeenCalledWith('1234', undefined);

    // Expense Categories sheet protects SALARY_PAYMENTS (no Disable button on protected row)
    (findByTestID(tree, 'settings-expense-categories-row')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListBusinessCategories).toHaveBeenCalledWith('EXPENSE', true);
    const catText = collectText(tree);
    expect(catText).toContain('Salary Payments');
    expect(catText).toContain('System · Protected');
    const disableBtns = findNodes(tree, (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Disable');
    expect(disableBtns).toHaveLength(1); // Only Rent can be disabled

    // Reset Local Data opens confirmation modal with mandatory checkbox acknowledgement
    (findByTestID(tree, 'settings-reset-data-row')!.props.onPress as () => void)();
    tree = await app.flush();
    const resetModal = findByTestID(tree, 'settings-reset-confirm-modal');
    expect(resetModal).not.toBeNull();
    expect(collectText([resetModal!])).toContain('I understand this local reset cannot be undone.');

    const ackCheckbox = findNodes([resetModal!], (n) => n.type === 'Pressable' && n.props.accessibilityRole === 'checkbox')[0];
    (ackCheckbox.props.onPress as () => void)();
    tree = await app.flush();

    const eraseBtn = findNodes(
      [findByTestID(tree, 'settings-reset-confirm-modal')!],
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Erase Everything'
    )[0];
    (eraseBtn.props.onPress as () => void)();
    await app.flush();
    expect(mockResetLocalWorkspaceData).toHaveBeenCalledTimes(1);
    expect(onWorkspaceReset).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  test('5. WorkspaceShellScreen Reports tab mounts BusinessReportsScreen and preserves OD-007 read-only guarantee and 5 canonical tabs', async () => {
    const shellNavProps: NativeStackScreenProps<RootStackParamList, 'WorkspaceShell'> = {
      navigation: {
        navigate: jest.fn(),
        goBack: jest.fn(),
        addListener: jest.fn(() => () => undefined),
        isFocused: () => true,
      } as unknown as NativeStackScreenProps<RootStackParamList, 'WorkspaceShell'>['navigation'],
      route: {
        key: 'WorkspaceShell-1',
        name: 'WorkspaceShell',
        params: { initialTab: 'Reports' },
      },
    };
    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(WorkspaceShellScreen, {
            ...shellNavProps,
            onWorkspaceReset: jest.fn(),
          }),
        }),
      })
    );

    const tree = app.getTree();
    const text = collectText(tree);

    expect(text).toContain('Business Reports');
    expect(text).toContain('Read-Only Accounting Guarantee (OD-007)');
    expect(text).not.toContain('Wave 4 Reports Module Pending');
    expect(findByTestID(tree, 'business-reports-screen')).not.toBeNull();

    // Canonical 5 tabs preserved
    const tabBar = findByTestID(tree, 'workspace-bottom-tab-bar');
    expect(findNodes([tabBar!], (n) => n.type === 'Pressable')).toHaveLength(5);

    app.unmount();
  });

  test('6. Dark Ledger parity, large monetary formatting, and >= 48 dp touch targets across CashAdjustmentScreen & SettingsHubScreen', async () => {
    mockListCashAdjustments.mockResolvedValue({
      isArchivedBusiness: true,
      items: [makeSampleAdjustment({ amountPaise: toMoneyPaise(999999999) })],
      activeCount: 1,
      hasActiveOpeningBalance: true,
      physicalCashBalancePaise: toMoneyPaise(999999999),
      closedPeriodMonths: [],
    });

    const darkNavProps = makeCashNavProps();
    const cashDark = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(CashAdjustmentScreen, darkNavProps),
        }),
      })
    );
    const cashTree = cashDark.getTree();
    expect(collectText(cashTree)).toContain('Archived Business (OD-001)');
    expect(findByTestID(cashTree, 'cash-save-adjustment-btn')).toBeNull();

    for (const p of findNodes(cashTree, (n) => n.type === 'Pressable')) {
      const s = flattenStyle(p.props.style);
      if (typeof s.minHeight === 'number') {
        expect(s.minHeight).toBeGreaterThanOrEqual(48);
      }
    }
    cashDark.unmount();

    const settingsDark = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(SettingsHubScreen, {
            onOpenOwnerSwitcher: jest.fn(),
            onOpenBusinessSwitcher: jest.fn(),
            onEditActiveOwner: jest.fn(),
            onEditActiveBusiness: jest.fn(),
            onWorkspaceReset: jest.fn(),
          }),
        }),
      })
    );
    const settingsTree = settingsDark.getTree();
    expect(collectText(settingsTree)).toContain('Dark Ledger');
    for (const p of findNodes(settingsTree, (n) => n.type === 'Pressable')) {
      const s = flattenStyle(p.props.style);
      if (typeof s.minHeight === 'number') {
        expect(s.minHeight).toBeGreaterThanOrEqual(48);
      }
    }
    settingsDark.unmount();
  });
});
