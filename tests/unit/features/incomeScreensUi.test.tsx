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
      const [slot] = nextSlot('id', () => ({ kind: 'id', value: `:r${++idCounter}:` }));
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
          treeDirty = true;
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

const mockGetCashAndChannelSummary = jest.fn();
const mockListCashAdjustments = jest.fn();
const mockListIncome = jest.fn();
const mockListIncomeCategories = jest.fn();
const mockCreateIncomeCategory = jest.fn();
const mockGetIncomeDetail = jest.fn();
const mockRecordIncome = jest.fn();
const mockUpdateIncome = jest.fn();
const mockDeleteIncome = jest.fn();
const mockReverseIncome = jest.fn();
const mockVerifyIncomeAttachment = jest.fn();
const mockResolveAttachmentUri = jest.fn((rel: string) => `file:///sandbox/${rel}`);

const mockListExpenses = jest.fn();
const mockListExpenseCategories = jest.fn();
const mockCreateExpenseCategory = jest.fn();
const mockRenameExpenseCategory = jest.fn();
const mockSetExpenseCategoryStatus = jest.fn();

const mockRenameCustomCategory = jest.fn();
const mockToggleCategoryStatus = jest.fn();

const mockAppContainer = {
  cashUseCases: {
    getCashAndChannelSummary: mockGetCashAndChannelSummary,
    listCashAdjustments: mockListCashAdjustments,
  },
  incomeUseCases: {
    listIncome: mockListIncome,
    listIncomeCategories: mockListIncomeCategories,
    createIncomeCategory: mockCreateIncomeCategory,
    getIncomeDetail: mockGetIncomeDetail,
    recordIncome: mockRecordIncome,
    updateIncome: mockUpdateIncome,
    deleteIncome: mockDeleteIncome,
    reverseIncome: mockReverseIncome,
    verifyIncomeAttachment: mockVerifyIncomeAttachment,
    resolveAttachmentUri: mockResolveAttachmentUri,
  },
  expenseUseCases: {
    listExpenses: mockListExpenses,
    listExpenseCategories: mockListExpenseCategories,
    createExpenseCategory: mockCreateExpenseCategory,
    renameExpenseCategory: mockRenameExpenseCategory,
    setExpenseCategoryStatus: mockSetExpenseCategoryStatus,
  },
  securityUseCases: {
    renameCustomCategory: mockRenameCustomCategory,
    toggleCategoryStatus: mockToggleCategoryStatus,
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
import type { CashAndChannelSummary } from '@features/cash/domain/cashPolicy';
import type {
  IncomeCategoryItem,
  IncomeDetailRecord,
  IncomeListItem,
} from '@features/income/domain/incomePolicy';
import { IncomeDetailScreen } from '@features/income/screens/IncomeDetailScreen';
import { IncomeLedgerScreen } from '@features/income/screens/IncomeLedgerScreen';
import { MoneyOverviewScreen } from '@features/income/screens/MoneyOverviewScreen';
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

const DEFAULT_CATEGORIES: IncomeCategoryItem[] = [
  {
    id: 'cat-inc-1',
    businessId: 'biz-1',
    name: 'Daily sales',
    isSystemDefault: true,
    status: 'ACTIVE',
  },
  {
    id: 'cat-inc-2',
    businessId: 'biz-1',
    name: 'Service income',
    isSystemDefault: true,
    status: 'ACTIVE',
  },
  {
    id: 'cat-inc-3',
    businessId: 'biz-1',
    name: 'Other income',
    isSystemDefault: true,
    status: 'ACTIVE',
  },
];

function makeCashSummary(negativeCash = false): CashAndChannelSummary {
  return {
    asOfDate: '2026-12-06' as BusinessDate,
    startDate: '2026-12-06' as BusinessDate,
    endDate: '2026-12-06' as BusinessDate,
    physicalCashBalancePaise: toMoneyPaise(negativeCash ? -5_000_00 : 25_000_00),
    hasNegativeCashBalance: negativeCash,
    channelClosingNetPaise: {
      cashPaise: toMoneyPaise(negativeCash ? -5_000_00 : 25_000_00),
      upiPaise: toMoneyPaise(35_000_00),
      bankPaise: toMoneyPaise(18_000_00),
      cardPaise: toMoneyPaise(4_000_00),
    },
    channels: {
      CASH: {
        inflowsPaise: toMoneyPaise(30_000_00),
        outflowsPaise: toMoneyPaise(negativeCash ? 35_000_00 : 5_000_00),
        netPaise: toMoneyPaise(negativeCash ? -5_000_00 : 25_000_00),
      },
      UPI: {
        inflowsPaise: toMoneyPaise(35_000_00),
        outflowsPaise: toMoneyPaise(0),
        netPaise: toMoneyPaise(35_000_00),
      },
      BANK: {
        inflowsPaise: toMoneyPaise(20_000_00),
        outflowsPaise: toMoneyPaise(2_000_00),
        netPaise: toMoneyPaise(18_000_00),
      },
      CARD: {
        inflowsPaise: toMoneyPaise(4_000_00),
        outflowsPaise: toMoneyPaise(0),
        netPaise: toMoneyPaise(4_000_00),
      },
    },
    incomeChannelInflowsPaise: {
      cashPaise: toMoneyPaise(25_000_00),
      upiPaise: toMoneyPaise(35_000_00),
      bankPaise: toMoneyPaise(20_000_00),
      cardPaise: toMoneyPaise(4_000_00),
    },
    cashBreakdown: {
      cashReceivedPaise: toMoneyPaise(30_000_00),
      cashPaidPaise: toMoneyPaise(negativeCash ? 35_000_00 : 5_000_00),
      periodCashNetPaise: toMoneyPaise(negativeCash ? -5_000_00 : 25_000_00),
      openingAndDrawerInflowsPaise: toMoneyPaise(5_000_00),
      drawerOutflowsPaise: toMoneyPaise(0),
      operatingCashInflowsPaise: toMoneyPaise(25_000_00),
      operatingCashOutflowsPaise: toMoneyPaise(5_000_00),
      advanceRepaymentCashInflowsPaise: toMoneyPaise(0),
      advanceCashOutflowsPaise: toMoneyPaise(0),
    },
    finRec: {
      totalActiveIncomePaise: toMoneyPaise(84_000_00),
      nonSalaryExpensePaise: toMoneyPaise(7_000_00),
      paidSalaryExpensePaise: toMoneyPaise(10_000_00),
      operatingSurplusPaise: toMoneyPaise(77_000_00),
      cashBasisNetProfitPaise: toMoneyPaise(67_000_00),
      payableSalariesPaise: toMoneyPaise(15_000_00),
    },
  };
}

function makeIncomeItem(overrides: Partial<IncomeListItem> = {}): IncomeListItem {
  return {
    id: 'inc-1',
    businessId: 'biz-1',
    ownerId: 'own-1',
    categoryId: 'cat-inc-1',
    categoryName: 'Daily sales',
    transactionDate: '2026-12-06' as BusinessDate,
    amountPaise: toMoneyPaise(3_500_00),
    paymentMethod: 'UPI',
    referenceNo: 'UPI-9901',
    description: 'Counter QR sales',
    status: 'ACTIVE',
    deletedAtUtc: null,
    reversedAtUtc: null,
    reversalReason: null,
    reversesId: null,
    createdAtUtc: '2026-12-06T09:15:00Z',
    updatedAtUtc: '2026-12-06T09:15:00Z',
    attachment: {
      id: 'att-1',
      businessId: 'biz-1',
      ownerId: 'own-1',
      entityType: 'INCOME',
      entityId: 'inc-1',
      relativePath: 'attachments/biz-1/receipt-1.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 245_760,
      sha256Hex: 'a1b2c3d4e5f6',
      createdAtUtc: '2026-12-06T09:15:00Z',
    },
    isClosedMonth: false,
    ...overrides,
  };
}

function makeIncomeDetail(overrides: Partial<IncomeDetailRecord> = {}): IncomeDetailRecord {
  return {
    ...makeIncomeItem(),
    isArchivedBusiness: false,
    replacedOriginal: null,
    replacementRecord: null,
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

describe('RED-011 Money & Income UI Redesign', () => {
  beforeEach(() => {
    resetTreeState();
    jest.clearAllMocks();
    mockPickFileAsync.mockReset();
    mockGetCashAndChannelSummary.mockReset();
    mockListCashAdjustments.mockReset();
    mockListIncome.mockReset();
    mockListIncomeCategories.mockReset();
    mockCreateIncomeCategory.mockReset();
    mockGetIncomeDetail.mockReset();
    mockRecordIncome.mockReset();
    mockUpdateIncome.mockReset();
    mockDeleteIncome.mockReset();
    mockReverseIncome.mockReset();
    mockVerifyIncomeAttachment.mockReset();
    mockListExpenses.mockReset();
    mockListExpenseCategories.mockReset();
    useSessionStore.setState({
      activeOwnerId: 'own-1',
      activeOwnerName: 'Ezhil',
      activeBusinessId: 'biz-1',
      activeBusinessName: 'Ruvilo Mart',
      activeCurrencyCode: 'INR',
      isLocked: false,
    });

    mockGetCashAndChannelSummary.mockResolvedValue(makeCashSummary(false));
    mockListCashAdjustments.mockResolvedValue({ activeCount: 1, items: [] });
    mockListIncomeCategories.mockResolvedValue(DEFAULT_CATEGORIES);
    mockListIncome.mockResolvedValue({
      isArchivedBusiness: false,
      items: [makeIncomeItem()],
      totalActiveAmountPaise: toMoneyPaise(3_500_00),
      totalActiveCount: 1,
      closedPeriodMonths: ['2026-11' as PeriodMonth],
    });
    mockListExpenses.mockResolvedValue({
      isArchivedBusiness: false,
      items: [],
      totalActiveAmountPaise: toMoneyPaise(0),
      totalActiveCount: 0,
      closedPeriodMonths: ['2026-11' as PeriodMonth],
    });
    mockListExpenseCategories.mockResolvedValue([]);
    mockVerifyIncomeAttachment.mockResolvedValue({
      status: 'VERIFIED',
      relativePath: 'attachments/biz-1/receipt-1.jpg',
      actualSizeBytes: 245_760,
      actualSha256Hex: 'a1b2c3d4e5f6',
    });
  });

  test('1. MoneyOverviewScreen renders Cash Balance, Payment Channels, Chart, FIN-REC-001 separation, period filters & categories sheet', async () => {
    mockGetCashAndChannelSummary.mockResolvedValue(makeCashSummary(true));

    const onOpenIncomeLedger = jest.fn();
    const onSelectIncome = jest.fn();
    const onOpenCashAdjustments = jest.fn();
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <MoneyOverviewScreen
            refreshTrigger={0}
            onOpenIncomeLedger={onOpenIncomeLedger}
            onSelectIncome={onSelectIncome}
            onOpenCashAdjustments={onOpenCashAdjustments}
            onManageBusinesses={jest.fn()}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Cash Balance');
    expect(text).toContain('Negative Physical Cash Balance');
    expect(text).toContain('Payment Channels Summary');
    expect(text).toContain('Income by Payment Channel');
    expect(text).toContain('Operating Surplus');
    expect(text).toContain('Cash-Basis Net Profit');
    expect(text).toContain('Payable Salaries (Shown Separately)');
    expect(text).toContain('₹77,000.00');
    expect(text).toContain('₹67,000.00');
    expect(text).toContain('₹15,000.00');
    expect(text).toContain('Counter QR sales');

    // Period filter chip selection (THIS_MONTH & CUSTOM)
    (findPressableByTestID(tree, 'money-filter-month')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockGetCashAndChannelSummary).toHaveBeenCalledWith(
      expect.objectContaining({ preset: 'THIS_MONTH' })
    );

    (findPressableByTestID(tree, 'money-filter-custom')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'money-custom-start-date')).toBeTruthy();
    expect(findByTestID(tree, 'money-custom-end-date')).toBeTruthy();

    // Open FIN-REC-001 policy modal via Cash Balance info trigger
    const infoBtn = findAll(
      tree,
      (n) => n.props.accessibilityLabel === 'Explain Cash Balance' && typeof n.props.onPress === 'function'
    )[0];
    (infoBtn.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Financial Metrics Policy (FIN-REC-001)');

    // Open Income Categories sheet and create custom category
    mockCreateIncomeCategory.mockResolvedValueOnce({
      id: 'cat-custom-1',
      businessId: 'biz-1',
      name: 'B2B Catering',
      isSystemDefault: false,
      status: 'ACTIVE',
    });
    (findPressableByTestID(tree, 'money-manage-categories-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Daily sales');
    (
      findByTestID(tree, 'income-category-name-input')!.props.onChangeText as (t: string) => void
    )('B2B Catering');
    tree = await app.flush();
    (findPressableByTestID(tree, 'save-income-category-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockCreateIncomeCategory).toHaveBeenCalledWith('B2B Catering');
    expect(collectText(tree)).toContain('Income category added.');
  });

  test('2. IncomeLedgerScreen renders GradientHeader, filters, OD-001 archive guard & OD-007 closed-month footer', async () => {
    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'IncomeLedger'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <IncomeLedgerScreen
            navigation={nav}
            route={{ key: 'inc-ledger', name: 'IncomeLedger', params: {} }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Income Ledger');
    expect(text).toContain('Filtered Active Income ( 1 )');
    expect(text).toContain('₹3,500.00');
    expect(text).toContain('Counter QR sales');
    expect(text).toContain('1 closed month locked (OD-007)');

    // Change payment filter -> UPI and search query
    (findPressableByTestID(tree, 'income-filter-method-UPI')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListIncome).toHaveBeenLastCalledWith(
      expect.objectContaining({ paymentMethod: 'UPI' })
    );

    (findPressableByTestID(tree, 'income-month-filter-toggle')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListIncome).toHaveBeenLastCalledWith(
      expect.objectContaining({ periodMonth: '2026-12' })
    );

    // Tap row -> IncomeDetail navigation
    (findPressableByTestID(tree, 'income-ledger-row-inc-1')!.props.onPress as () => void)();
    expect((nav.navigate as jest.Mock)).toHaveBeenCalledWith('IncomeDetail', { incomeId: 'inc-1' });

    // Archived business state (OD-001)
    resetTreeState();
    mockListIncome.mockResolvedValueOnce({
      isArchivedBusiness: true,
      items: [],
      totalActiveAmountPaise: toMoneyPaise(0),
      totalActiveCount: 0,
      closedPeriodMonths: [],
    });
    const archivedApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <IncomeLedgerScreen
            navigation={nav}
            route={{ key: 'inc-ledger-arch', name: 'IncomeLedger', params: {} }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));
    const archTree = archivedApp.getTree();
    expect(collectText(archTree)).toContain('Archived Business (OD-001)');
    expect(findPressableByTestID(archTree, 'ledger-add-income-btn')!.props.disabled).toBe(true);
  });

  test('3. IncomeFormModal validates zero amount, picks receipt, warns cleanly on attachment failure, and enforces OD-007 closed period', async () => {
    mockPickFileAsync.mockResolvedValueOnce({
      uri: 'file:///tmp/photo.jpg',
      type: 'image/jpeg',
      name: 'photo.jpg',
    });
    mockCreateIncomeCategory.mockResolvedValueOnce({
      id: 'cat-inc-99',
      businessId: 'biz-1',
      name: 'Catering Orders',
      isSystemDefault: false,
      status: 'ACTIVE',
    });
    mockRecordIncome.mockResolvedValueOnce({
      detail: makeIncomeDetail({
        id: 'inc-new',
        categoryId: 'cat-inc-99',
        categoryName: 'Catering Orders',
        amountPaise: toMoneyPaise(4_500_00),
        paymentMethod: 'UPI',
        attachment: null,
      }),
      attachmentWarning:
        'Transaction saved without receipt attachment: Disk copy failed gracefully.',
    });

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'IncomeLedger'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <IncomeLedgerScreen
            navigation={nav}
            route={{
              key: 'inc-add',
              name: 'IncomeLedger',
              params: { initialOpenAdd: true },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    expect(collectText(tree)).toContain('Record Income');

    // 0-amount validation rejection
    (findPressableByTestID(tree, 'save-income-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Income amount must be greater than zero.');

    // Closed month OD-007 warning & submit block when selecting closed month 2026-11 via DatePickerField
    (findPressableByTestID(tree, 'income-date-picker')!.props.onPress as () => void)();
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
    expect(findPressableByTestID(tree, 'save-income-submit-btn')!.props.disabled).toBe(true);

    // Switch back to open date + add quick custom category + pick receipt + select UPI + submit
    (findPressableByTestID(tree, 'income-date-picker')!.props.onPress as () => void)();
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

    (findPressableByTestID(tree, 'income-add-quick-cat-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    (
      findByTestID(tree, 'quick-income-cat-input')!.props.onChangeText as (t: string) => void
    )('Catering Orders');
    tree = await app.flush();
    (findPressableByTestID(tree, 'quick-income-cat-save')!.props.onPress as () => void)();
    tree = await app.flush();

    (findByTestID(tree, 'income-amount-input')!.props.onChangeText as (t: string) => void)(
      '4500.00'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'income-method-UPI')!.props.onPress as () => void)();
    tree = await app.flush();
    (findPressableByTestID(tree, 'pick-income-attachment-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('photo.jpg');

    (findPressableByTestID(tree, 'save-income-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();

    expect(mockRecordIncome).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: 'cat-inc-99',
        amountPaise: toMoneyPaise(4_500_00),
        paymentMethod: 'UPI',
        attachmentCandidate: expect.objectContaining({ fileName: 'photo.jpg' }),
      })
    );
    expect(collectText(tree)).toContain('Saved Without Receipt');
    expect(collectText(tree)).toContain('Disk copy failed gracefully.');
  });

  test('4. IncomeDetailScreen displays KeyValueRow details, verified receipt, open-period edit & atomic delete confirmation', async () => {
    const initialDetail = makeIncomeDetail();
    const updatedDetail = makeIncomeDetail({ amountPaise: toMoneyPaise(4_250_00) });
    mockGetIncomeDetail.mockResolvedValueOnce(initialDetail).mockResolvedValueOnce(updatedDetail);
    mockUpdateIncome.mockResolvedValueOnce({ detail: updatedDetail, attachmentWarning: null });
    mockDeleteIncome.mockResolvedValueOnce(undefined);

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'IncomeDetail'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <IncomeDetailScreen
            navigation={nav}
            route={{ key: 'inc-det', name: 'IncomeDetail', params: { incomeId: 'inc-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Income Detail');
    expect(text).toContain('+₹3,500.00');
    expect(text).toContain('SHA-256 Verified');
    expect(text).toContain('UPI-9901');
    expect(findPressableByTestID(tree, 'header-edit-income-btn')).toBeTruthy();

    // Edit via header pencil icon
    (findPressableByTestID(tree, 'header-edit-income-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Edit Income Entry');
    (findByTestID(tree, 'income-amount-input')!.props.onChangeText as (t: string) => void)(
      '4250.00'
    );
    tree = await app.flush();
    (findPressableByTestID(tree, 'save-income-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockUpdateIncome).toHaveBeenCalledWith(
      'inc-1',
      expect.objectContaining({ amountPaise: toMoneyPaise(4_250_00) })
    );
    expect(collectText(tree)).toContain('Updated income entry to ₹4,250.00.');

    // Delete with ConfirmationModal
    (findPressableByTestID(tree, 'detail-delete-income-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Delete Income Entry?');
    const confirmDelete = findAll(
      tree,
      (n) => n.props.accessibilityLabel === 'Delete Income' && typeof n.props.onPress === 'function'
    )[0];
    (confirmDelete.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockDeleteIncome).toHaveBeenCalledWith('inc-1');
    expect(nav.goBack).toHaveBeenCalled();
  });

  test('5. IncomeDetailScreen enforces OD-007 closed-month edit/delete lock & supports Reverse / Reverse & Replace lineage', async () => {
    mockGetIncomeDetail.mockResolvedValue(
      makeIncomeDetail({
        id: 'inc-closed',
        transactionDate: '2026-11-12' as BusinessDate,
        isClosedMonth: true,
        paymentMethod: 'CASH',
        amountPaise: toMoneyPaise(1_000_00),
      })
    );
    mockReverseIncome.mockResolvedValue({
      detail: makeIncomeDetail({ id: 'inc-replacement' }),
      attachmentWarning: null,
    });

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'IncomeDetail'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <IncomeDetailScreen
            navigation={nav}
            route={{ key: 'inc-cl', name: 'IncomeDetail', params: { incomeId: 'inc-closed' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Closed Month Locked (OD-007)');
    expect(findPressableByTestID(tree, 'header-edit-income-btn')).toBeNull();
    expect(findPressableByTestID(tree, 'detail-edit-income-btn')!.props.disabled).toBe(true);
    expect(findPressableByTestID(tree, 'detail-delete-income-btn')!.props.disabled).toBe(true);

    // Inline error in Reverse Entry sheet when reason missing
    (findPressableByTestID(tree, 'detail-reverse-only-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    (findPressableByTestID(tree, 'confirm-reverse-only-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findByTestID(tree, 'reverse-only-error-banner')).toBeTruthy();

    // Reverse & Replace workflow
    (findPressableByTestID(tree, 'detail-reverse-replace-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    (
      findByTestID(tree, 'income-reversal-reason-input')!.props.onChangeText as (t: string) => void
    )('Closed period correction');
    tree = await app.flush();
    (findPressableByTestID(tree, 'save-income-submit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockReverseIncome).toHaveBeenCalledWith(
      'inc-closed',
      'Closed period correction',
      expect.objectContaining({ transactionDate: '2026-12-06' })
    );
    expect(nav.replace).toHaveBeenCalledWith('IncomeDetail', { incomeId: 'inc-replacement' });
  });

  test('6. IncomeDetailScreen surfaces non-blocking missing receipt warning while keeping transaction intact', async () => {
    mockGetIncomeDetail.mockResolvedValue(makeIncomeDetail());
    mockVerifyIncomeAttachment.mockResolvedValue({
      status: 'MISSING',
      relativePath: 'attachments/biz-1/receipt-1.jpg',
      actualSizeBytes: null,
      actualSha256Hex: null,
    });

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'IncomeDetail'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <IncomeDetailScreen
            navigation={nav}
            route={{ key: 'inc-miss', name: 'IncomeDetail', params: { incomeId: 'inc-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('File Missing');
    expect(text).toContain('Receipt File Unavailable');
    expect(text).toContain('+₹3,500.00');
  });

  test('7. Dark Ledger parity, long names, large amounts & >= 48 dp touch targets across Money & Income screens', async () => {
    mockListIncome.mockResolvedValue({
      isArchivedBusiness: false,
      items: [
        makeIncomeItem({
          id: 'inc-big',
          categoryName: 'Enterprise Annual Maintenance Contracts',
          description: 'Multi-branch Enterprise Quarterly Settlement Reference Q4-2026',
          amountPaise: toMoneyPaise(98_76_543_21),
        }),
      ],
      totalActiveAmountPaise: toMoneyPaise(98_76_543_21),
      totalActiveCount: 1,
      closedPeriodMonths: [],
    });

    const nav = makeNav() as unknown as NativeStackScreenProps<
      RootStackParamList,
      'IncomeLedger'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <IncomeLedgerScreen
            navigation={nav}
            route={{ key: 'inc-dark', name: 'IncomeLedger', params: {} }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('₹98,76,543.21');
    expect(text).toContain('Enterprise Annual Maintenance Contracts');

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
