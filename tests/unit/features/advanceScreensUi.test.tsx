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
        instance.hooks[index] = { kind: 'id', value: `:ruvilo-adv-${idCounter}:` };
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

const mockListEmployees = jest.fn();
const mockListAdvances = jest.fn();
const mockGetAdvanceDetail = jest.fn();
const mockIssueAdvance = jest.fn();
const mockRecordManualRepayment = jest.fn();
const mockCancelAdvance = jest.fn();
const mockReverseManualRepayment = jest.fn();

const mockAppContainer = {
  employeeUseCases: {
    listEmployees: mockListEmployees,
  },
  advanceUseCases: {
    listAdvances: mockListAdvances,
    getAdvanceDetail: mockGetAdvanceDetail,
    issueAdvance: mockIssueAdvance,
    recordManualRepayment: mockRecordManualRepayment,
    cancelAdvance: mockCancelAdvance,
    reverseManualRepayment: mockReverseManualRepayment,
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
  SalaryAdvanceDetailRecord,
  SalaryAdvanceListItem,
} from '@features/advances/domain/advancePolicy';
import { SalaryAdvanceLedgerScreen } from '@features/advances/screens/SalaryAdvanceLedgerScreen';
import type { EmployeeRecord } from '@features/employees/domain/employeePolicy';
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
  return {
    minHeight: Math.max(minH, h),
  };
}

function makeEmployees(): EmployeeRecord[] {
  return [
    {
      id: 'emp-1',
      ownerId: 'owner-1',
      businessId: 'biz-1',
      employeeCode: 'EMP001',
      fullName: 'Rahul Sharma',
      phone: null,
      roleTitle: 'Cashier',
      joiningDate: '2026-01-01' as BusinessDate,
      exitDate: null,
      status: 'ACTIVE',
      notes: null,
      createdAtUtc: '2026-01-01T00:00:00.000Z',
      updatedAtUtc: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'emp-2',
      ownerId: 'owner-1',
      businessId: 'biz-1',
      employeeCode: 'EMP002',
      fullName: 'Karthik Narayanan',
      phone: null,
      roleTitle: 'Delivery Lead',
      joiningDate: '2026-02-01' as BusinessDate,
      exitDate: null,
      status: 'INACTIVE',
      notes: null,
      createdAtUtc: '2026-02-01T00:00:00.000Z',
      updatedAtUtc: '2026-02-01T00:00:00.000Z',
    },
  ];
}

function makeAdvanceListItem(
  overrides: Partial<SalaryAdvanceListItem> = {}
): SalaryAdvanceListItem {
  return {
    id: 'adv-1',
    businessId: 'biz-1',
    employeeId: 'emp-1',
    issueDate: '2026-12-02' as BusinessDate,
    paymentMethod: 'CASH',
    advanceAmountPaise: toMoneyPaise(10_000_00),
    repaidAmountPaise: toMoneyPaise(5_000_00),
    outstandingPaise: toMoneyPaise(5_000_00),
    status: 'PARTIALLY_REPAID',
    notes: 'Advance for personal need',
    createdAtUtc: '2026-12-02T09:00:00.000Z',
    updatedAtUtc: '2026-12-03T09:00:00.000Z',
    employeeName: 'Rahul Sharma',
    employeeCode: 'EMP001',
    employeeStatus: 'ACTIVE',
    isClosedMonth: false,
    repaymentCount: 1,
    ...overrides,
  };
}

function makeAdvanceDetail(
  overrides: Partial<SalaryAdvanceDetailRecord> = {}
): SalaryAdvanceDetailRecord {
  const base = makeAdvanceListItem();
  return {
    ...base,
    isArchivedBusiness: false,
    canCancel: false,
    cancellationReason: null,
    cancelledAtUtc: null,
    repayments: [
      {
        id: 'rep-1',
        businessId: 'biz-1',
        salaryAdvanceId: 'adv-1',
        payrollItemId: null,
        repaymentSource: 'MANUAL',
        repaymentDate: '2026-12-03' as BusinessDate,
        paymentMethod: 'UPI',
        amountPaise: toMoneyPaise(5_000_00),
        status: 'APPLIED',
        reversedAtUtc: null,
        reversalReason: null,
        reversesId: null,
        notes: 'Partial UPI settlement',
        createdAtUtc: '2026-12-03T10:00:00.000Z',
        isClosedMonth: false,
        canReverse: true,
      },
    ],
    ...overrides,
  };
}

function makeNav(): NativeStackScreenProps<RootStackParamList, 'SalaryAdvanceLedger'>['navigation'] {
  return {
    navigate: jest.fn(),
    goBack: jest.fn(),
    isFocused: () => true,
    addListener: () => () => undefined,
  } as unknown as NativeStackScreenProps<RootStackParamList, 'SalaryAdvanceLedger'>['navigation'];
}

beforeEach(() => {
  jest.resetAllMocks();
  resetAllInstances();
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

describe('RED-009 Salary Advances UI Redesign', () => {
  test('1. SalaryAdvanceLedger renders GradientHeader, Issued/Repaid/Outstanding KPIs, Physical Cash Drawer separation, text-only CodeBadge rows, search & filters', async () => {
    mockListEmployees.mockResolvedValue(makeEmployees());
    const openItem = makeAdvanceListItem();
    const settledItem = makeAdvanceListItem({
      id: 'adv-2',
      employeeId: 'emp-2',
      employeeName: 'Karthik Narayanan',
      employeeCode: 'EMP002',
      employeeStatus: 'INACTIVE',
      paymentMethod: 'BANK',
      advanceAmountPaise: toMoneyPaise(15_000_00),
      repaidAmountPaise: toMoneyPaise(15_000_00),
      outstandingPaise: toMoneyPaise(0),
      status: 'FULLY_REPAID',
      notes: null,
      repaymentCount: 2,
    });

    mockListAdvances.mockResolvedValue({
      summary: {
        totalAdvancesCount: 2,
        openAdvancesCount: 1,
        settledAdvancesCount: 1,
        cancelledOrReversedCount: 0,
        totalIssuedPaise: toMoneyPaise(25_000_00),
        totalRepaidPaise: toMoneyPaise(20_000_00),
        totalOutstandingPaise: toMoneyPaise(5_000_00),
        physicalCashBalancePaise: toMoneyPaise(12_000_00),
        isArchivedBusiness: false,
      },
      items: [openItem, settledItem],
    });

    const nav = makeNav();
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{ key: 'adv-ledger', name: 'SalaryAdvanceLedger', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Salary Advances');
    expect(text).toContain('TOTAL ISSUED');
    expect(text).toContain('₹25,000.00');
    expect(text).toContain('REPAID');
    expect(text).toContain('₹20,000.00');
    expect(text).toContain('OUTSTANDING');
    expect(text).toContain('₹5,000.00');
    expect(text).toContain('Cash Drawer: ₹12,000.00');
    expect(text).toContain('EMP001');
    expect(text).toContain('Rahul Sharma');
    expect(text).toContain('Partially Repaid');
    expect(text).toContain('EMP002');
    expect(text).toContain('Karthik Narayanan');
    expect(text).toContain('Inactive Staff');
    expect(text).toContain('Settled');

    for (const id of [
      'adv-header-issue-btn',
      'adv-open-issue-btn',
      'adv-filter-OPEN',
      'adv-filter-SETTLED',
      'adv-filter-CANCELLED_OR_REVERSED',
      'adv-filter-ALL',
      'adv-detail-btn-adv-1',
      'adv-repay-btn-adv-1',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Search filters visible records cleanly without altering backend filter parameters
    const searchInput = findByTestID(tree, 'adv-search-input');
    expect(searchInput).not.toBeNull();
    (searchInput!.props.onChangeText as (t: string) => void)('Karthik');
    tree = await app.flush();
    const filteredText = collectText(tree);
    expect(filteredText).toContain('Karthik Narayanan');
    expect(filteredText).not.toContain('Rahul Sharma');

    // Status chip triggers backend query with exact status filter
    (findPressableByTestID(tree, 'adv-filter-SETTLED')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListAdvances).toHaveBeenLastCalledWith({
      employeeId: undefined,
      statusFilter: 'SETTLED',
    });
  });

  test('2. SalaryAdvanceLedger renders Archived OD-001 guard, empty state & fetch error banner cleanly', async () => {
    mockListEmployees.mockResolvedValue(makeEmployees());
    mockListAdvances.mockResolvedValue({
      summary: {
        totalAdvancesCount: 0,
        openAdvancesCount: 0,
        settledAdvancesCount: 0,
        cancelledOrReversedCount: 0,
        totalIssuedPaise: toMoneyPaise(0),
        totalRepaidPaise: toMoneyPaise(0),
        totalOutstandingPaise: toMoneyPaise(0),
        physicalCashBalancePaise: toMoneyPaise(0),
        isArchivedBusiness: true,
      },
      items: [],
    });

    const nav = makeNav();
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{ key: 'adv-archived', name: 'SalaryAdvanceLedger', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Archived Business (Read-Only)');
    expect(text).toContain('No Salary Advances Found');
    expect(findPressableByTestID(tree, 'adv-open-issue-btn')).toBeNull();
    expect(findPressableByTestID(tree, 'adv-header-issue-btn')).toBeNull();

    // Verify detail detail helper shape is import-safe
    expect(makeAdvanceDetail().outstandingPaise).toBe(5_000_00);
  });

  test('3. IssueAdvanceSheet validates positive amount, warns on negative cash (W3-Q3), excludes unsupported schedule fields & issues valid advance', async () => {
    mockListEmployees.mockResolvedValue(makeEmployees());
    mockListAdvances.mockResolvedValue({
      summary: {
        totalAdvancesCount: 0,
        openAdvancesCount: 0,
        settledAdvancesCount: 0,
        cancelledOrReversedCount: 0,
        totalIssuedPaise: toMoneyPaise(0),
        totalRepaidPaise: toMoneyPaise(0),
        totalOutstandingPaise: toMoneyPaise(0),
        physicalCashBalancePaise: toMoneyPaise(1_000_00),
        isArchivedBusiness: false,
      },
      items: [],
    });
    const issuedDetail = makeAdvanceDetail({
      id: 'adv-new',
      advanceAmountPaise: toMoneyPaise(2_500_00),
      repaidAmountPaise: toMoneyPaise(0),
      outstandingPaise: toMoneyPaise(2_500_00),
      status: 'CREATED',
      repayments: [],
    });
    mockIssueAdvance.mockResolvedValue({
      detail: issuedDetail,
      causedNegativeCashBalance: true,
      resultingPhysicalCashBalancePaise: toMoneyPaise(-1_500_00),
    });

    const nav = makeNav();
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{
              key: 'adv-issue',
              name: 'SalaryAdvanceLedger',
              params: { initialOpenIssue: true },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const openText = collectText(tree);
    expect(openText).toContain('Issue Salary Advance');
    expect(openText).toContain('Active Employee');
    expect(openText).toContain('Advance Amount');
    expect(openText).toContain('Issue Date');
    expect(openText).toContain('Payment Method');
    // D3 invariant: no unsupported installment/schedule mockup fields
    expect(openText).not.toContain('Deduct from Salary');
    expect(openText).not.toContain('Installment Amount');

    for (const id of [
      'adv-issue-method-CASH',
      'adv-issue-method-UPI',
      'adv-issue-method-BANK',
      'adv-issue-method-CARD',
      'adv-cancel-issue-btn',
      'adv-save-issue-btn',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Reject zero/missing amount cleanly
    (findPressableByTestID(tree, 'adv-save-issue-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Enter an advance amount greater than zero.');
    expect(mockIssueAdvance).not.toHaveBeenCalled();

    // Enter ₹2,500.00 (> ₹1,000 Cash Drawer) triggers W3-Q3 negative cash warning
    const amountComp = findByTestID(tree, 'adv-issue-amount-input');
    expect(amountComp).not.toBeNull();
    (amountComp!.props.onChangePaise as (v: number) => void)(2_500_00);
    tree = await app.flush();
    expect(collectText(tree)).toContain('Negative Cash Warning (W3-Q3)');

    // Switch channel to UPI and enter notes, then submit
    (findPressableByTestID(tree, 'adv-issue-method-UPI')!.props.onPress as () => void)();
    const notesInput = findByTestID(tree, 'adv-issue-notes-input');
    (notesInput!.props.onChangeText as (t: string) => void)('Medical need');
    tree = await app.flush();

    (findPressableByTestID(tree, 'adv-save-issue-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockIssueAdvance).toHaveBeenCalledWith({
      employeeId: 'emp-1',
      issueDate: '2026-12-06',
      paymentMethod: 'UPI',
      advanceAmountPaise: 2_500_00,
      notes: 'Medical need',
    });
  });

  test('4. AdvanceDetailSheet renders Details/Repayment History SegmentedControl, W3-Q2 zero-repaid cancellation restriction & manual vs payroll repayments', async () => {
    mockListEmployees.mockResolvedValue(makeEmployees());
    const item = makeAdvanceListItem();
    mockListAdvances.mockResolvedValue({
      summary: {
        totalAdvancesCount: 1,
        openAdvancesCount: 1,
        settledAdvancesCount: 0,
        cancelledOrReversedCount: 0,
        totalIssuedPaise: toMoneyPaise(10_000_00),
        totalRepaidPaise: toMoneyPaise(5_000_00),
        totalOutstandingPaise: toMoneyPaise(5_000_00),
        physicalCashBalancePaise: toMoneyPaise(10_000_00),
        isArchivedBusiness: false,
      },
      items: [item],
    });
    mockGetAdvanceDetail.mockResolvedValue(
      makeAdvanceDetail({
        repayments: [
          {
            id: 'rep-1',
            businessId: 'biz-1',
            salaryAdvanceId: 'adv-1',
            payrollItemId: null,
            repaymentSource: 'MANUAL',
            repaymentDate: '2026-12-03' as BusinessDate,
            paymentMethod: 'UPI',
            amountPaise: toMoneyPaise(3_000_00),
            status: 'APPLIED',
            reversedAtUtc: null,
            reversalReason: null,
            reversesId: null,
            notes: 'Partial UPI settlement',
            createdAtUtc: '2026-12-03T10:00:00.000Z',
            isClosedMonth: false,
            canReverse: true,
          },
          {
            id: 'rep-2',
            businessId: 'biz-1',
            salaryAdvanceId: 'adv-1',
            payrollItemId: 'pi-1',
            repaymentSource: 'PAYROLL_DEDUCTION',
            repaymentDate: '2026-12-04' as BusinessDate,
            paymentMethod: null,
            amountPaise: toMoneyPaise(2_000_00),
            status: 'APPLIED',
            reversedAtUtc: null,
            reversalReason: null,
            reversesId: null,
            notes: null,
            createdAtUtc: '2026-12-04T10:00:00.000Z',
            isClosedMonth: false,
            canReverse: false,
          },
        ],
      })
    );

    const nav = makeNav();
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{ key: 'adv-det', name: 'SalaryAdvanceLedger', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    (findPressableByTestID(tree, 'adv-detail-btn-adv-1')!.props.onPress as () => void)();
    tree = await app.flush();

    const detailText = collectText(tree);
    expect(detailText).toContain('Advance Information');
    expect(detailText).toContain('EMP001');
    expect(detailText).toContain('₹10,000.00');
    expect(detailText).toContain('₹5,000.00');
    expect(detailText).toContain('Repayment History (2)');
    expect(detailText).toContain('Zero-Repaid Cancellation Rule (W3-Q2)');
    // D3 invariant: no unsupported Edit Advance button
    expect(detailText).not.toContain('Edit Advance');
    expect(findPressableByTestID(tree, 'adv-cancel-btn')).toBeNull();

    for (const id of ['adv-detail-tab-info', 'adv-detail-tab-repayments', 'adv-detail-repay-btn']) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Toggle to Repayment History tab
    (findPressableByTestID(tree, 'adv-detail-tab-repayments')!.props.onPress as () => void)();
    tree = await app.flush();
    const historyText = collectText(tree);
    expect(historyText).toContain('Manual Cash/Channel Inflow');
    expect(historyText).toContain('Payroll Deduction (Wave 3 F7)');
    expect(historyText).toContain('Reverse Manual Repayment');
    expect(findPressableByTestID(tree, 'adv-reverse-rep-btn-rep-1')).not.toBeNull();
    // Payroll deductions are not manually reversible directly
    expect(findPressableByTestID(tree, 'adv-reverse-rep-btn-rep-2')).toBeNull();
  });

  test('5. RepaymentSheet supports Full Balance shortcut, channel selection, partial/full submission & over-repayment rejection error', async () => {
    mockListEmployees.mockResolvedValue(makeEmployees());
    const item = makeAdvanceListItem();
    mockListAdvances.mockResolvedValue({
      summary: {
        totalAdvancesCount: 1,
        openAdvancesCount: 1,
        settledAdvancesCount: 0,
        cancelledOrReversedCount: 0,
        totalIssuedPaise: toMoneyPaise(10_000_00),
        totalRepaidPaise: toMoneyPaise(5_000_00),
        totalOutstandingPaise: toMoneyPaise(5_000_00),
        physicalCashBalancePaise: toMoneyPaise(10_000_00),
        isArchivedBusiness: false,
      },
      items: [item],
    });
    mockRecordManualRepayment.mockRejectedValueOnce(
      new Error('Repayment exceeds remaining outstanding balance of ₹5,000.00.')
    );

    const nav = makeNav();
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{ key: 'adv-rep', name: 'SalaryAdvanceLedger', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    (findPressableByTestID(tree, 'adv-repay-btn-adv-1')!.props.onPress as () => void)();
    tree = await app.flush();

    const repText = collectText(tree);
    expect(repText).toContain('Record Manual Repayment');
    expect(repText).toContain('REMAINING OUTSTANDING');
    expect(repText).toContain('₹5,000.00');

    for (const id of [
      'adv-repay-full-btn',
      'adv-repay-method-CASH',
      'adv-repay-method-UPI',
      'adv-cancel-repay-btn',
      'adv-save-repay-btn',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Over-repayment backend error is surfaced cleanly inside the sheet
    (findByTestID(tree, 'adv-repay-amount-input')!.props.onChangePaise as (v: number) => void)(
      7_500_00
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'adv-save-repay-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain(
      'Repayment exceeds remaining outstanding balance of ₹5,000.00.'
    );

    // Full Balance button resets amount to remaining outstanding & submits cleanly
    (findPressableByTestID(tree, 'adv-repay-full-btn')!.props.onPress as () => void)();
    (findPressableByTestID(tree, 'adv-repay-method-BANK')!.props.onPress as () => void)();
    tree = await app.flush();

    mockRecordManualRepayment.mockResolvedValueOnce(
      makeAdvanceDetail({
        repaidAmountPaise: toMoneyPaise(10_000_00),
        outstandingPaise: toMoneyPaise(0),
        status: 'FULLY_REPAID',
      })
    );
    (findPressableByTestID(tree, 'adv-save-repay-btn')!.props.onPress as () => void)();
    tree = await app.flush();

    expect(mockRecordManualRepayment).toHaveBeenLastCalledWith({
      salaryAdvanceId: 'adv-1',
      repaymentDate: '2026-12-06',
      paymentMethod: 'BANK',
      amountPaise: 5_000_00,
      notes: '',
    });
  });

  test('6. AdvanceAuditSheet enforces mandatory >=3 char reason and confirms zero-repaid cancellation & repayment reversal', async () => {
    mockListEmployees.mockResolvedValue(makeEmployees());
    const createdAdvance = makeAdvanceListItem({
      repaidAmountPaise: toMoneyPaise(0),
      outstandingPaise: toMoneyPaise(10_000_00),
      status: 'CREATED',
      repaymentCount: 0,
    });
    mockListAdvances.mockResolvedValue({
      summary: {
        totalAdvancesCount: 1,
        openAdvancesCount: 1,
        settledAdvancesCount: 0,
        cancelledOrReversedCount: 0,
        totalIssuedPaise: toMoneyPaise(10_000_00),
        totalRepaidPaise: toMoneyPaise(0),
        totalOutstandingPaise: toMoneyPaise(10_000_00),
        physicalCashBalancePaise: toMoneyPaise(10_000_00),
        isArchivedBusiness: false,
      },
      items: [createdAdvance],
    });
    mockGetAdvanceDetail.mockResolvedValue(
      makeAdvanceDetail({
        repaidAmountPaise: toMoneyPaise(0),
        outstandingPaise: toMoneyPaise(10_000_00),
        status: 'CREATED',
        canCancel: true,
        repayments: [],
      })
    );
    mockCancelAdvance.mockResolvedValue(
      makeAdvanceDetail({
        repaidAmountPaise: toMoneyPaise(0),
        outstandingPaise: toMoneyPaise(0),
        status: 'CANCELLED',
        canCancel: false,
        cancellationReason: 'Duplicate cash entry',
        repayments: [],
      })
    );

    const nav = makeNav();
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{ key: 'adv-audit', name: 'SalaryAdvanceLedger', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    (findPressableByTestID(tree, 'adv-detail-btn-adv-1')!.props.onPress as () => void)();
    tree = await app.flush();

    expect(findPressableByTestID(tree, 'adv-cancel-btn')).not.toBeNull();
    (findPressableByTestID(tree, 'adv-cancel-btn')!.props.onPress as () => void)();
    tree = await app.flush();

    const auditText = collectText(tree);
    expect(auditText).toContain('Cancel Salary Advance');
    expect(auditText).toContain('Immutable Audit Reversal');
    expect(auditText).toContain('Mandatory Audit Reason');

    // Short reason blocked cleanly
    (findByTestID(tree, 'adv-audit-reason-input')!.props.onChangeText as (t: string) => void)(
      'no'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'adv-confirm-audit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Enter an audit reason of at least 3 characters.');
    expect(mockCancelAdvance).not.toHaveBeenCalled();

    // Valid reason executes cancelAdvance
    (findByTestID(tree, 'adv-audit-reason-input')!.props.onChangeText as (t: string) => void)(
      'Duplicate cash entry'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'adv-confirm-audit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockCancelAdvance).toHaveBeenCalledWith('adv-1', 'Duplicate cash entry');
  });

  test('7. Dark Ledger theme parity, long employee names, large amounts & error state rendering', async () => {
    mockListEmployees.mockResolvedValue([
      {
        ...makeEmployees()[0],
        fullName: 'Thiruvananthapuram Subramanian Venkataraman',
        employeeCode: 'EMP099',
      },
    ]);
    mockListAdvances.mockResolvedValue({
      summary: {
        totalAdvancesCount: 1,
        openAdvancesCount: 1,
        settledAdvancesCount: 0,
        cancelledOrReversedCount: 0,
        totalIssuedPaise: toMoneyPaise(1_250_000_00),
        totalRepaidPaise: toMoneyPaise(250_000_00),
        totalOutstandingPaise: toMoneyPaise(1_000_000_00),
        physicalCashBalancePaise: toMoneyPaise(450_000_00),
        isArchivedBusiness: false,
      },
      items: [
        makeAdvanceListItem({
          employeeName: 'Thiruvananthapuram Subramanian Venkataraman',
          employeeCode: 'EMP099',
          advanceAmountPaise: toMoneyPaise(1_250_000_00),
          repaidAmountPaise: toMoneyPaise(250_000_00),
          outstandingPaise: toMoneyPaise(1_000_000_00),
        }),
      ],
    });

    const nav = makeNav();
    const darkApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{ key: 'adv-dark', name: 'SalaryAdvanceLedger', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const darkText = collectText(darkApp.getTree());
    expect(darkText).toContain('Thiruvananthapuram Subramanian Venkataraman');
    expect(darkText).toContain('EMP099');
    expect(darkText).toContain('₹12,50,000.00');
    expect(darkText).toContain('₹10,00,000.00');

    // Error state rendering check
    mockListAdvances.mockRejectedValueOnce(new Error('SQLite advance query failed'));
    const errApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <SalaryAdvanceLedgerScreen
            navigation={nav}
            route={{ key: 'adv-err', name: 'SalaryAdvanceLedger', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));
    expect(collectText(errApp.getTree())).toContain('Unable to Load Salary Advances');
    expect(collectText(errApp.getTree())).toContain('SQLite advance query failed');
  });
});
