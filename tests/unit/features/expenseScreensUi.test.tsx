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
      const [slot] = nextSlot('id', () => ({ kind: 'id', value: `:e${++idCounter}:` }));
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
    const footer = props.ListFooterComponent
      ? ReactLocal.isValidElement(props.ListFooterComponent)
        ? props.ListFooterComponent
        : ReactLocal.createElement(props.ListFooterComponent as React.ComponentType)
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
    return ReactLocal.createElement('FlatList', props, header, empty, items, footer);
  };

  return {
    View: mk('View'),
    Text: mk('Text'),
    TextInput: mk('TextInput'),
    Pressable: mk('Pressable'),
    Switch: mk('Switch'),
    ScrollView: mk('ScrollView'),
    Image: mk('Image'),
    FlatList,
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

const mockPickFileAsync = jest.fn();

jest.mock('expo-file-system', () => ({
  File: {
    pickFileAsync: (...args: unknown[]) => mockPickFileAsync(...args),
  },
}));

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

const mockListExpenses = jest.fn();
const mockListExpenseCategories = jest.fn();
const mockCreateExpenseCategory = jest.fn();
const mockGetExpenseDetail = jest.fn();
const mockRecordExpense = jest.fn();
const mockUpdateExpense = jest.fn();
const mockDeleteExpense = jest.fn();
const mockReverseExpense = jest.fn();
const mockVerifyExpenseAttachment = jest.fn();
const mockResolveAttachmentUri = jest.fn((rel: string) => `file:///sandbox/${rel}`);

const mockListPeriodsWithAuditLogs = jest.fn();
const mockListClosedMonths = jest.fn();
const mockCloseMonth = jest.fn();
const mockReopenMonth = jest.fn();

const mockAppContainer = {
  expenseUseCases: {
    listExpenses: mockListExpenses,
    listExpenseCategories: mockListExpenseCategories,
    createExpenseCategory: mockCreateExpenseCategory,
    getExpenseDetail: mockGetExpenseDetail,
    recordExpense: mockRecordExpense,
    updateExpense: mockUpdateExpense,
    deleteExpense: mockDeleteExpense,
    reverseExpense: mockReverseExpense,
    verifyExpenseAttachment: mockVerifyExpenseAttachment,
    resolveAttachmentUri: mockResolveAttachmentUri,
  },
  periodClosingUseCases: {
    listPeriodsWithAuditLogs: mockListPeriodsWithAuditLogs,
    listClosedMonths: mockListClosedMonths,
    closeMonth: mockCloseMonth,
    reopenMonth: mockReopenMonth,
  },
};

jest.mock('@app/container', () => ({
  getAppContainer: () => mockAppContainer,
}));

jest.mock('@core/domain/BusinessDate', () => ({
  todayLocalBusinessDate: () => '2026-12-06',
  parseBusinessDate: (v: string) => v,
  parsePeriodMonth: (v: string) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) {
      throw new Error('Period month must be YYYY-MM.');
    }
    return v;
  },
}));

import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BusinessDate, PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import {
  SALARY_PAYMENTS_SYSTEM_CODE,
  type ClosedPeriodWithLogs,
  type ExpenseCategoryItem,
  type ExpenseDetailRecord,
  type ExpenseListItem,
} from '@features/expenses/domain/expensePolicy';
import { ClosedPeriodsScreen } from '@features/expenses/screens/ClosedPeriodsScreen';
import { ExpenseDetailScreen } from '@features/expenses/screens/ExpenseDetailScreen';
import { ExpenseLedgerScreen } from '@features/expenses/screens/ExpenseLedgerScreen';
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
    const out = (typeObj as (p: Record<string, unknown>) => unknown)(el.props);
    currentInstance = prevInst;
    currentPath = prevPath;
    return expandElement(out, `${key}>0`);
  }

  const children = normalizeChildren(el.props.children).flatMap((child, idx) =>
    expandElement(child, `${key}.${idx}`)
  );
  return [{ type: String(typeObj), props: el.props, children }];
}

function resetTreeState() {
  for (const inst of instanceMap.values()) {
    for (const h of inst.hooks) {
      h.cleanup?.();
      h.unsub?.();
    }
  }
  instanceMap.clear();
  visitedPaths.clear();
  pendingEffects.length = 0;
  contextStack.clear();
  treeDirty = false;
  idCounter = 0;
}

function renderTree(elementFactory: () => React.ReactElement): RenderedNode {
  visitedPaths.clear();
  pendingEffects.length = 0;
  treeDirty = false;
  const nodes = expandElement(elementFactory(), 'root');
  for (const [k, inst] of Array.from(instanceMap.entries())) {
    if (!visitedPaths.has(k)) {
      for (const h of inst.hooks) {
        h.cleanup?.();
        h.unsub?.();
      }
      instanceMap.delete(k);
    }
  }
  while (pendingEffects.length > 0) {
    const eff = pendingEffects.shift()!;
    const slot = eff.instance.hooks[eff.slotIndex];
    slot.cleanup?.();
    slot.cleanup = eff.create();
  }
  return { type: 'ROOT', props: {}, children: nodes };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
}

async function mountAndFlush(elementFactory: () => React.ReactElement) {
  let tree = renderTree(elementFactory);
  const flush = async () => {
    await flushMicrotasks();
    for (let i = 0; i < 12; i += 1) {
      if (!treeDirty && pendingEffects.length === 0) break;
      tree = renderTree(elementFactory);
      await flushMicrotasks();
    }
    return tree;
  };
  tree = await flush();
  return { getTree: () => tree, flush };
}

function walk(node: RenderedNode, visitor: (n: RenderedNode) => void) {
  visitor(node);
  for (const child of node.children) {
    walk(child, visitor);
  }
}

function collectText(node: RenderedNode): string {
  const parts: string[] = [];
  walk(node, (n) => {
    if (n.type === '#text' && typeof n.props.text === 'string') {
      parts.push(n.props.text);
    }
  });
  return parts.join(' ');
}

function findAll(node: RenderedNode, pred: (n: RenderedNode) => boolean): RenderedNode[] {
  const res: RenderedNode[] = [];
  walk(node, (n) => {
    if (pred(n)) res.push(n);
  });
  return res;
}

function findByTestID(node: RenderedNode, testID: string): RenderedNode | null {
  return findAll(node, (n) => n.props.testID === testID)[0] ?? null;
}

function findPressableByTestID(node: RenderedNode, testID: string): RenderedNode | null {
  return (
    findAll(
      node,
      (n) =>
        n.props.testID === testID &&
        (typeof n.props.onPress === 'function' || n.type === 'Pressable')
    )[0] ?? null
  );
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!style) return {};
  if (typeof style === 'function') {
    return flattenStyle((style as (state: { pressed: boolean }) => unknown)({ pressed: false }));
  }
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>((acc, s) => ({ ...acc, ...flattenStyle(s) }), {});
  }
  if (typeof style === 'object') return style as Record<string, unknown>;
  return {};
}

const DEFAULT_EXPENSE_CATEGORIES: ExpenseCategoryItem[] = [
  {
    id: 'cat-exp-rent',
    businessId: 'biz-1',
    name: 'Rent',
    systemCode: null,
    isSystemDefault: true,
    status: 'ACTIVE',
  },
  {
    id: 'cat-exp-elec',
    businessId: 'biz-1',
    name: 'Electricity',
    systemCode: null,
    isSystemDefault: true,
    status: 'ACTIVE',
  },
  {
    id: 'cat-exp-salary',
    businessId: 'biz-1',
    name: 'Salary payments',
    systemCode: SALARY_PAYMENTS_SYSTEM_CODE,
    isSystemDefault: true,
    status: 'ACTIVE',
  },
];

function makeExpenseItem(overrides: Partial<ExpenseListItem> = {}): ExpenseListItem {
  return {
    id: 'exp-1',
    businessId: 'biz-1',
    ownerId: 'own-1',
    categoryId: 'cat-exp-elec',
    categoryName: 'Electricity',
    categorySystemCode: null,
    salaryPaymentId: null,
    isSalaryLinked: false,
    transactionDate: '2026-12-06' as BusinessDate,
    amountPaise: toMoneyPaise(1_800_00),
    paymentMethod: 'CASH',
    vendorName: 'BESCOM Utility',
    description: 'December meter bill',
    status: 'ACTIVE',
    deletedAtUtc: null,
    reversedAtUtc: null,
    reversalReason: null,
    reversesId: null,
    createdAtUtc: '2026-12-06T09:15:00Z',
    updatedAtUtc: '2026-12-06T09:15:00Z',
    attachment: {
      id: 'att-exp-1',
      businessId: 'biz-1',
      ownerId: 'own-1',
      entityType: 'EXPENSE',
      entityId: 'exp-1',
      relativePath: 'attachments/biz-1/bill-1.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 153_600,
      sha256Hex: 'deadbeef1234',
      createdAtUtc: '2026-12-06T09:15:00Z',
    },
    isClosedMonth: false,
    ...overrides,
  };
}

function makeExpenseDetail(overrides: Partial<ExpenseDetailRecord> = {}): ExpenseDetailRecord {
  return {
    ...makeExpenseItem(),
    isArchivedBusiness: false,
    replacedOriginal: null,
    replacementRecord: null,
    ...overrides,
  };
}

function makeClosedPeriod(overrides: Partial<ClosedPeriodWithLogs> = {}): ClosedPeriodWithLogs {
  return {
    id: 'cp-2026-11',
    businessId: 'biz-1',
    periodMonth: '2026-11' as PeriodMonth,
    status: 'CLOSED',
    closedAtUtc: '2026-12-01T10:00:00Z',
    reopenedAtUtc: null,
    notes: 'November books finalized',
    createdAtUtc: '2026-12-01T10:00:00Z',
    updatedAtUtc: '2026-12-01T10:00:00Z',
    logs: [
      {
        id: 'log-1',
        closedPeriodId: 'cp-2026-11',
        businessId: 'biz-1',
        ownerId: 'own-1',
        action: 'REOPENED',
        reason: 'Missed electricity adjustment',
        actedAtUtc: '2026-12-02T08:00:00Z',
      },
      {
        id: 'log-2',
        closedPeriodId: 'cp-2026-11',
        businessId: 'biz-1',
        ownerId: 'own-1',
        action: 'RECLOSED',
        reason: 'Adjustment posted',
        actedAtUtc: '2026-12-02T09:00:00Z',
      },
    ],
    ...overrides,
  };
}

function makeNav() {
  return {
    goBack: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    push: jest.fn(),
    isFocused: () => true,
    addListener: (_event: string, _cb: () => void) => () => undefined,
  };
}

describe('RED-012 Expenses & Month Closing UI Redesign', () => {
  beforeEach(() => {
    resetTreeState();
    jest.clearAllMocks();
    mockPickFileAsync.mockReset();
    mockListExpenses.mockReset();
    mockListExpenseCategories.mockReset();
    mockCreateExpenseCategory.mockReset();
    mockGetExpenseDetail.mockReset();
    mockRecordExpense.mockReset();
    mockUpdateExpense.mockReset();
    mockDeleteExpense.mockReset();
    mockReverseExpense.mockReset();
    mockVerifyExpenseAttachment.mockReset();
    mockListPeriodsWithAuditLogs.mockReset();
    mockListClosedMonths.mockReset();
    mockCloseMonth.mockReset();
    mockReopenMonth.mockReset();

    useSessionStore.setState({
      activeOwnerId: 'own-1',
      activeOwnerName: 'Ezhil',
      activeBusinessId: 'biz-1',
      activeBusinessName: 'Ruvilo Mart',
      activeCurrencyCode: 'INR',
      isLocked: false,
    });

    mockListExpenseCategories.mockResolvedValue(DEFAULT_EXPENSE_CATEGORIES);
    mockListExpenses.mockResolvedValue({
      isArchivedBusiness: false,
      items: [makeExpenseItem()],
      totalActiveAmountPaise: toMoneyPaise(1_800_00),
      totalActiveCount: 1,
      closedPeriodMonths: ['2026-11' as PeriodMonth],
    });
    mockListClosedMonths.mockResolvedValue(['2026-11' as PeriodMonth]);
    mockVerifyExpenseAttachment.mockResolvedValue({
      status: 'VERIFIED',
      relativePath: 'attachments/biz-1/bill-1.jpg',
      actualSizeBytes: 153_600,
      actualSha256Hex: 'deadbeef1234',
    });
    mockListPeriodsWithAuditLogs.mockResolvedValue({
      isArchivedBusiness: false,
      periods: [makeClosedPeriod()],
    });
  });

  test('1. ExpenseLedgerScreen renders GradientHeader, All Types/Salary Only, Month & Payment filters, omits approval badges & enforces OD-001', async () => {
    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'ExpenseLedger'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ExpenseLedgerScreen
            navigation={nav}
            route={{ key: 'exp-ledger', name: 'ExpenseLedger', params: {} }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Expense Ledger');
    expect(text).toContain('Filtered Active Expenses ( 1 )');
    expect(text).toContain('₹1,800.00');
    expect(text).toContain('BESCOM Utility');
    expect(text).toContain('All Types');
    expect(text).toContain('1 closed month locked (OD-007)');
    // Strict D3 check: no unsupported approval status badges
    expect(text).not.toContain('Approved');
    expect(text).not.toContain('Pending');

    // Toggle Salary Only filter, Month toggle, UPI channel filter, and search query
    (findPressableByTestID(tree, 'expense-type-filter-toggle')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListExpenses).toHaveBeenLastCalledWith(
      expect.objectContaining({ salaryLinkedOnly: true })
    );

    (findPressableByTestID(tree, 'expense-month-filter-toggle')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListExpenses).toHaveBeenLastCalledWith(
      expect.objectContaining({ periodMonth: '2026-12' })
    );

    (findPressableByTestID(tree, 'expense-filter-method-UPI')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListExpenses).toHaveBeenLastCalledWith(
      expect.objectContaining({ paymentMethod: 'UPI' })
    );

    (findPressableByTestID(tree, 'expense-ledger-row-exp-1')!.props.onPress as () => void)();
    expect((nav.navigate as jest.Mock)).toHaveBeenCalledWith('ExpenseDetail', {
      expenseId: 'exp-1',
    });

    // OD-001 archived business state
    resetTreeState();
    mockListExpenses.mockResolvedValueOnce({
      isArchivedBusiness: true,
      items: [],
      totalActiveAmountPaise: toMoneyPaise(0),
      totalActiveCount: 0,
      closedPeriodMonths: [],
    });
    const archivedApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ExpenseLedgerScreen
            navigation={nav}
            route={{ key: 'exp-arch', name: 'ExpenseLedger', params: {} }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));
    const archTree = archivedApp.getTree();
    expect(collectText(archTree)).toContain('Archived Business (OD-001)');
    expect(findPressableByTestID(archTree, 'ledger-add-expense-btn')!.props.disabled).toBe(true);
  });

  test('2. ExpenseFormModal excludes Salary Payments, validates 0 amount, blocks closed month OD-007 & saves with attachment warning', async () => {
    mockPickFileAsync.mockResolvedValueOnce({
      uri: 'file:///tmp/bill.pdf',
      type: 'application/pdf',
      name: 'bill.pdf',
    });
    mockCreateExpenseCategory.mockResolvedValueOnce({
      id: 'cat-exp-pack',
      businessId: 'biz-1',
      name: 'Packaging',
      systemCode: null,
      isSystemDefault: false,
      status: 'ACTIVE',
    });
    mockRecordExpense.mockResolvedValueOnce({
      detail: makeExpenseDetail({
        id: 'exp-new',
        categoryId: 'cat-exp-pack',
        categoryName: 'Packaging',
        amountPaise: toMoneyPaise(1_800_00),
        paymentMethod: 'CASH',
        attachment: null,
      }),
      attachmentWarning:
        'Transaction saved without receipt attachment: Permission denied.',
    });

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'ExpenseLedger'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ExpenseLedgerScreen
            navigation={nav}
            route={{
              key: 'exp-add',
              name: 'ExpenseLedger',
              params: { initialOpenAdd: true },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const catSelect = findByTestID(tree, 'expense-category-select');
    expect(JSON.stringify(catSelect?.props.options ?? [])).not.toContain('Salary payments');

    // 0-amount validation rejection
    (findPressableByTestID(tree, 'save-expense-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Expense amount must be greater than zero.');

    // Closed month OD-007 warning via DatePickerField (2026-11-15)
    (findPressableByTestID(tree, 'expense-date-picker')!.props.onPress as () => void)();
    tree = await app.flush();
    (
      findAll(tree, (n) => n.props.accessibilityLabel === '‹' && typeof n.props.onPress === 'function')[0]!
        .props.onPress as () => void
    )();
    tree = await app.flush();
    (
      findAll(
        tree,
        (n) => n.props.accessibilityLabel === '2026-11-15' && typeof n.props.onPress === 'function'
      )[0]!.props.onPress as () => void
    )();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Closed Period (2026-11)');
    expect(findPressableByTestID(tree, 'save-expense-submit-btn')!.props.disabled).toBe(true);

    // Return to open date 2026-12-06 + quick category + amount + vendor + attachment
    (findPressableByTestID(tree, 'expense-date-picker')!.props.onPress as () => void)();
    tree = await app.flush();
    (
      findAll(tree, (n) => n.props.accessibilityLabel === '›' && typeof n.props.onPress === 'function')[0]!
        .props.onPress as () => void
    )();
    tree = await app.flush();
    (
      findAll(
        tree,
        (n) => n.props.accessibilityLabel === '2026-12-06' && typeof n.props.onPress === 'function'
      )[0]!.props.onPress as () => void
    )();
    tree = await app.flush();

    (findPressableByTestID(tree, 'expense-add-quick-cat-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    (
      findByTestID(tree, 'quick-expense-cat-input')!.props.onChangeText as (t: string) => void
    )('Packaging');
    tree = await app.flush();
    (findPressableByTestID(tree, 'quick-expense-cat-save')!.props.onPress as () => void)();
    tree = await app.flush();

    (findByTestID(tree, 'expense-amount-input')!.props.onChangeText as (t: string) => void)(
      '1800.00'
    );
    (findByTestID(tree, 'expense-vendor-input')!.props.onChangeText as (t: string) => void)(
      'Paper Mart'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'pick-expense-attachment-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('bill.pdf');

    (findPressableByTestID(tree, 'save-expense-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();

    expect(mockRecordExpense).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: 'cat-exp-pack',
        amountPaise: toMoneyPaise(1_800_00),
        paymentMethod: 'CASH',
        vendorName: 'Paper Mart',
        attachmentCandidate: expect.objectContaining({ fileName: 'bill.pdf' }),
      })
    );
    expect(collectText(tree)).toContain('Saved Without Receipt');
  });

  test('3. ExpenseDetailScreen renders KeyValueRow Details, receipt verification/missing warning, open-period Edit & Delete confirmation', async () => {
    const initial = makeExpenseDetail();
    const updated = makeExpenseDetail({ amountPaise: toMoneyPaise(2_100_00) });
    mockGetExpenseDetail.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);
    mockUpdateExpense.mockResolvedValueOnce({ detail: updated, attachmentWarning: null });
    mockDeleteExpense.mockResolvedValueOnce(undefined);

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'ExpenseDetail'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ExpenseDetailScreen
            navigation={nav}
            route={{ key: 'exp-det', name: 'ExpenseDetail', params: { expenseId: 'exp-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Expense Detail');
    expect(text).toContain('-₹1,800.00');
    expect(text).toContain('BESCOM Utility');
    expect(text).toContain('SHA-256 Verified');

    // Edit via header pencil icon
    (findPressableByTestID(tree, 'header-edit-expense-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    (findByTestID(tree, 'expense-amount-input')!.props.onChangeText as (t: string) => void)(
      '2100.00'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'save-expense-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockUpdateExpense).toHaveBeenCalledWith(
      'exp-1',
      expect.objectContaining({ amountPaise: toMoneyPaise(2_100_00) })
    );
    expect(collectText(tree)).toContain('Expense entry updated cleanly');

    // Delete with ConfirmationModal
    (findPressableByTestID(tree, 'delete-expense-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Delete Expense Entry?');
    const confirmModal = findAll(
      tree,
      (n) => n.type === 'Modal' && collectText(n).includes('Delete Expense Entry?')
    )[0]!;
    const confirmDelete = findAll(
      confirmModal,
      (n) => n.props.accessibilityLabel === 'Delete Entry' && typeof n.props.onPress === 'function'
    )[0]!;
    (confirmDelete.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockDeleteExpense).toHaveBeenCalledWith('exp-1');
    expect(nav.goBack).toHaveBeenCalled();
  });

  test('4. ExpenseDetailScreen protects Payroll-Linked expenses (AC-EXPENSE-002), handles missing receipts & OD-007 closed-month reversals', async () => {
    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'ExpenseDetail'
    >['navigation'];

    // A: Payroll-linked protection
    mockGetExpenseDetail.mockResolvedValue(
      makeExpenseDetail({
        id: 'exp-sal',
        categoryId: 'cat-exp-salary',
        categoryName: 'Salary payments',
        categorySystemCode: SALARY_PAYMENTS_SYSTEM_CODE,
        salaryPaymentId: 'sal-pay-1',
        isSalaryLinked: true,
        attachment: null,
      })
    );
    const salApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ExpenseDetailScreen
            navigation={nav}
            route={{ key: 'exp-sal', name: 'ExpenseDetail', params: { expenseId: 'exp-sal' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));
    const salTree = salApp.getTree();
    const salText = collectText(salTree);
    expect(salText).toContain('Payroll-Linked Expense Protected (AC-EXPENSE-002)');
    expect(salText).toContain('sal-pay-1');
    expect(findPressableByTestID(salTree, 'header-edit-expense-btn')).toBeNull();
    expect(findPressableByTestID(salTree, 'edit-expense-btn')).toBeNull();
    expect(findPressableByTestID(salTree, 'delete-expense-btn')).toBeNull();
    (
      findPressableByTestID(salTree, 'open-payroll-from-expense-btn')!.props.onPress as () => void
    )();
    expect((nav.navigate as jest.Mock)).toHaveBeenCalledWith('PayrollPeriods', {});

    // B: Closed month + missing attachment + inline reversal validation + Reverse & Replace
    resetTreeState();
    mockGetExpenseDetail.mockResolvedValue(
      makeExpenseDetail({
        id: 'exp-closed',
        transactionDate: '2026-11-12' as BusinessDate,
        isClosedMonth: true,
      })
    );
    mockVerifyExpenseAttachment.mockResolvedValue({ status: 'MISSING' });
    mockReverseExpense.mockResolvedValue({
      detail: makeExpenseDetail({ id: 'exp-replacement' }),
      attachmentWarning: null,
    });

    const clApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ExpenseDetailScreen
            navigation={nav}
            route={{ key: 'exp-cl', name: 'ExpenseDetail', params: { expenseId: 'exp-closed' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));
    let clTree = clApp.getTree();
    const clText = collectText(clTree);
    expect(clText).toContain('Closed Month Locked (OD-007)');
    expect(clText).toContain('Receipt File Unavailable');
    expect(findPressableByTestID(clTree, 'header-edit-expense-btn')).toBeNull();

    (findPressableByTestID(clTree, 'reverse-only-expense-btn')!.props.onPress as () => void)();
    clTree = await clApp.flush();
    (
      findPressableByTestID(clTree, 'confirm-reverse-only-expense-btn')!.props.onPress as () => void
    )();
    clTree = await clApp.flush();
    expect(findByTestID(clTree, 'reverse-only-expense-error-banner')).toBeTruthy();

    (findPressableByTestID(clTree, 'reverse-replace-expense-btn')!.props.onPress as () => void)();
    clTree = await clApp.flush();
    (
      findByTestID(clTree, 'expense-reversal-reason-input')!.props.onChangeText as (
        t: string
      ) => void
    )('Utility meter re-billed');
    clTree = await clApp.flush();
    (findPressableByTestID(clTree, 'save-expense-submit-btn')!.props.onPress as () => void)();
    clTree = await clApp.flush();
    expect(mockReverseExpense).toHaveBeenCalledWith(
      'exp-closed',
      'Utility meter re-billed',
      expect.objectContaining({ transactionDate: '2026-12-06' })
    );
    expect(nav.replace).toHaveBeenCalledWith('ExpenseDetail', { expenseId: 'exp-replacement' });
  });

  test('5. ClosedPeriodsScreen (OD-007 Option B) renders KPIs, audit logs, Close Month flow & mandatory unlock reason validation', async () => {
    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'ClosedPeriods'
    >['navigation'];

    mockCloseMonth.mockResolvedValue(makeClosedPeriod({ periodMonth: '2026-12' as PeriodMonth }));
    mockReopenMonth.mockResolvedValue(
      makeClosedPeriod({ status: 'REOPENED', reopenedAtUtc: '2026-12-06T10:00:00Z' })
    );

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ClosedPeriodsScreen
            navigation={nav}
            route={{ key: 'cp', name: 'ClosedPeriods', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Closed Periods');
    expect(text).toContain('Explicit Closing Policy (OD-007 Option B)');
    expect(text).toContain('Unlock & Re-Close Audit Trail ( 2 )');
    expect(text).toContain('Missed electricity adjustment');

    // Close Selected Month flow
    (findPressableByTestID(tree, 'open-close-month-modal-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Close Dec 2026?');
    (findByTestID(tree, 'close-period-notes-input')!.props.onChangeText as (t: string) => void)(
      'Books reconciled'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'confirm-close-month-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockCloseMonth).toHaveBeenCalledWith('2026-12', 'Books reconciled');
    expect(collectText(tree)).toContain('Month Closed (OD-007)');

    // Controlled Unlock: blank reason validation error inside sheet, then valid unlock
    (findPressableByTestID(tree, 'unlock-period-2026-11-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    (findPressableByTestID(tree, 'confirm-unlock-month-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'unlock-period-error-banner')).toBeTruthy();

    (findByTestID(tree, 'unlock-period-reason-input')!.props.onChangeText as (t: string) => void)(
      'Missed freight invoice'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'confirm-unlock-month-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockReopenMonth).toHaveBeenCalledWith('2026-11', 'Missed freight invoice');
    expect(collectText(tree)).toContain('Month Unlocked with Audit Log');
  });

  test('6. ClosedPeriodsScreen renders All Months Open empty state and OD-001 archived read-only guard', async () => {
    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'ClosedPeriods'
    >['navigation'];

    mockListPeriodsWithAuditLogs.mockResolvedValueOnce({
      isArchivedBusiness: true,
      periods: [],
    });

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <ClosedPeriodsScreen
            navigation={nav}
            route={{ key: 'cp-arch', name: 'ClosedPeriods', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Archived Business (OD-001)');
    expect(text).toContain('All Months Currently Open');
    expect(findPressableByTestID(tree, 'open-close-month-modal-btn')).toBeNull();
    expect(findPressableByTestID(tree, 'header-close-month-btn')).toBeNull();
  });

  test('7. Dark Ledger parity, long category/vendor names, large amounts & >= 48 dp interactive touch targets', async () => {
    mockListExpenses.mockResolvedValue({
      isArchivedBusiness: false,
      items: [
        makeExpenseItem({
          id: 'exp-big',
          categoryName: 'Industrial Generator Maintenance & Overhaul',
          vendorName: 'Southern Regional Commercial Infrastructure Engineering Pvt Ltd',
          amountPaise: toMoneyPaise(45_67_890_12),
        }),
      ],
      totalActiveAmountPaise: toMoneyPaise(45_67_890_12),
      totalActiveCount: 1,
      closedPeriodMonths: [],
    });

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'ExpenseLedger'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <ExpenseLedgerScreen
            navigation={nav}
            route={{ key: 'exp-dark', name: 'ExpenseLedger', params: {} }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('₹45,67,890.12');
    expect(text).toContain('Southern Regional Commercial Infrastructure Engineering Pvt Ltd');

    const pressables = findAll(
      tree,
      (n) => n.type === 'Pressable' && typeof n.props.onPress === 'function'
    );
    expect(pressables.length).toBeGreaterThan(0);
    for (const p of pressables) {
      const st = flattenStyle(p.props.style);
      const minH = Number(st.minHeight ?? st.height ?? 0);
      expect(minH).toBeGreaterThanOrEqual(48);
    }
  });
});
