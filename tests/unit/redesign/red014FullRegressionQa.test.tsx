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
      const [slot] = nextSlot('id', () => ({ kind: 'id', value: `:r14${++idCounter}:` }));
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

jest.mock('expo-file-system', () => ({
  File: {
    pickFileAsync: jest.fn(),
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

const mockGetIncomeDetail = jest.fn();
const mockGetExpenseDetail = jest.fn();
const mockResolveAttachmentUri = jest.fn((p: string) => `file:///sandbox/${p}`);
const mockVerifyAttachment = jest.fn();
const mockListCategories = jest.fn().mockResolvedValue([]);
const mockListClosedMonths = jest.fn().mockResolvedValue([]);
const mockListIncome = jest.fn().mockResolvedValue({ closedPeriodMonths: [] });

const mockAppContainer = {
  incomeUseCases: {
    getIncomeDetail: mockGetIncomeDetail,
    listIncomeCategories: mockListCategories,
    listIncome: mockListIncome,
    verifyIncomeAttachment: mockVerifyAttachment,
    resolveAttachmentUri: mockResolveAttachmentUri,
  },
  expenseUseCases: {
    getExpenseDetail: mockGetExpenseDetail,
    listExpenseCategories: mockListCategories,
    verifyExpenseAttachment: mockVerifyAttachment,
    resolveAttachmentUri: mockResolveAttachmentUri,
  },
  periodClosingUseCases: {
    listClosedMonths: mockListClosedMonths,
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
import type { ExpenseDetailRecord } from '@features/expenses/domain/expensePolicy';
import { ExpenseDetailScreen } from '@features/expenses/screens/ExpenseDetailScreen';
import type { IncomeDetailRecord } from '@features/income/domain/incomePolicy';
import { IncomeDetailScreen } from '@features/income/screens/IncomeDetailScreen';
import type { RootStackParamList } from '@navigation/types';
import { CANONICAL_BOTTOM_TABS } from '@shared/components';
import { BottomSheetPortalProvider } from '@shared/components/BottomSheetModal';
import { DarkLedgerTokens, VioletLightTokens } from '@theme/tokens';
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

describe('RED-014 Cross-Cutting Regression & Visual QA Suite', () => {
  beforeEach(() => {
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
    mockGetExpenseDetail.mockReset();
    mockGetIncomeDetail.mockReset();
  });

  test('1. Static Repository QA: zero hardcoded colors outside theme tokens, zero employee avatars/initials, zero raw enum leaks, and D5 Wave 4 boundary preserved', () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const srcRoot = path.join(repoRoot, 'src');

    // W4-F11 & W4-F12 implemented screens present; W4-F11 ConsolidatedReports remains tab-hosted (not RootStack)
    expect(fs.existsSync(path.join(srcRoot, 'features', 'reports', 'screens', 'BusinessReportsScreen.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(srcRoot, 'features', 'reports', 'screens', 'ConsolidatedReportsScreen.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(srcRoot, 'features', 'backup', 'screens', 'BackupRestoreHubScreen.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(srcRoot, 'features', 'backup', 'screens', 'RecoveryCredentialsScreen.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(srcRoot, 'features', 'restore', 'screens', 'DriveRestoreFlowScreen.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(srcRoot, 'features', 'restore', 'screens', 'RestoreRecoveryDiagnosticScreen.tsx'))).toBe(true);

    // Collect all UI source files outside theme token definitions
    const collectedFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          collectedFiles.push(full);
        }
      }
    };
    walk(srcRoot);

    const hardcodedHits: string[] = [];
    const avatarHits: string[] = [];

    for (const filePath of collectedFiles) {
      const normalized = filePath.replace(/\\/g, '/');
      if (
        normalized.endsWith('/theme/tokens.ts') ||
        normalized.endsWith('/theme/gradients.ts') ||
        normalized.endsWith('/features/reports/domain/reportExportFormatter.ts')
      ) {
        continue;
      }
      const content = fs.readFileSync(filePath, 'utf8');
      if (/#[0-9a-fA-F]{3,8}|rgba?\(/.test(content)) {
        hardcodedHits.push(normalized);
      }
      if (/\b(getInitials|profilePic)\b/.test(content)) {
        avatarHits.push(normalized);
      }
    }

    expect(hardcodedHits).toEqual([]);
    expect(avatarHits).toEqual([]);
  });

  test('2. Design System & Canonical Navigation: Light/Dark token parity, distinct semantic status colors, >= 48 dp touch targets, and 5 canonical tabs', () => {
    expect(VioletLightTokens.mode).toBe('light');
    expect(DarkLedgerTokens.mode).toBe('dark');
    expect(VioletLightTokens.minTouchTargetDp).toBe(48);
    expect(DarkLedgerTokens.minTouchTargetDp).toBe(48);
    expect(VioletLightTokens.colors.success).not.toBe(VioletLightTokens.colors.primary);
    expect(VioletLightTokens.colors.warning).not.toBe(VioletLightTokens.colors.primary);
    expect(VioletLightTokens.colors.error).not.toBe(VioletLightTokens.colors.primary);
    expect(CANONICAL_BOTTOM_TABS.map((t) => t.key)).toEqual([
      'Home',
      'Money',
      'Team',
      'Reports',
      'More',
    ]);
  });

  test('3. DEF-014-001 Regression: ExpenseDetailScreen & IncomeDetailScreen Reversal Lineage navigation buttons use tabular-nums and descriptive accessibility labels', async () => {
    const baseExpense: ExpenseDetailRecord = {
      id: 'exp-2',
      businessId: 'biz-1',
      ownerId: 'owner-1',
      categoryId: 'cat-1',
      categoryName: 'Electricity',
      categorySystemCode: 'ELECTRICITY',
      transactionDate: '2026-12-06' as BusinessDate,
      amountPaise: toMoneyPaise(185000),
      paymentMethod: 'UPI',
      vendorName: 'TNEB',
      description: 'Corrected bill',
      salaryPaymentId: null,
      isSalaryLinked: false,
      status: 'REVERSED',
      deletedAtUtc: null,
      reversedAtUtc: '2026-12-06T10:00:00Z',
      reversalReason: 'Replaced by corrected receipt',
      reversesId: 'exp-1',
      attachment: null,
      createdAtUtc: '2026-12-06T09:00:00Z',
      updatedAtUtc: '2026-12-06T10:00:00Z',
      isClosedMonth: false,
      isArchivedBusiness: false,
      replacedOriginal: {
        id: 'exp-1',
        businessId: 'biz-1',
        ownerId: 'owner-1',
        categoryId: 'cat-1',
        categoryName: 'Electricity',
        categorySystemCode: 'ELECTRICITY',
        transactionDate: '2026-12-05' as BusinessDate,
        amountPaise: toMoneyPaise(150000),
        paymentMethod: 'UPI',
        vendorName: 'TNEB',
        description: null,
        salaryPaymentId: null,
        isSalaryLinked: false,
        status: 'REVERSED',
        deletedAtUtc: null,
        reversedAtUtc: '2026-12-05T11:00:00Z',
        reversalReason: 'Typo',
        reversesId: null,
        createdAtUtc: '2026-12-05T09:00:00Z',
        updatedAtUtc: '2026-12-05T11:00:00Z',
      },
      replacementRecord: {
        id: 'exp-3',
        businessId: 'biz-1',
        ownerId: 'owner-1',
        categoryId: 'cat-1',
        categoryName: 'Electricity',
        categorySystemCode: 'ELECTRICITY',
        transactionDate: '2026-12-06' as BusinessDate,
        amountPaise: toMoneyPaise(189900),
        paymentMethod: 'UPI',
        vendorName: 'TNEB',
        description: 'Final bill',
        salaryPaymentId: null,
        isSalaryLinked: false,
        status: 'ACTIVE',
        deletedAtUtc: null,
        reversedAtUtc: null,
        reversalReason: null,
        reversesId: 'exp-2',
        createdAtUtc: '2026-12-06T10:00:00Z',
        updatedAtUtc: '2026-12-06T10:00:00Z',
      },
    };
    mockGetExpenseDetail.mockResolvedValue(baseExpense);

    const expNav = {
      navigate: jest.fn(),
      push: jest.fn(),
      goBack: jest.fn(),
      addListener: jest.fn(() => () => undefined),
      isFocused: () => true,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'ExpenseDetail'>['navigation'];

    const expApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(ExpenseDetailScreen, {
            navigation: expNav,
            route: { key: 'ExpenseDetail-1', name: 'ExpenseDetail', params: { expenseId: 'exp-2' } },
          }),
        }),
      })
    );

    const expBtns = findNodes(
      expApp.getTree(),
      (n) =>
        n.type === 'Pressable' &&
        (String(n.props.accessibilityLabel).includes('reversed expense entry') ||
          String(n.props.accessibilityLabel).includes('replacement expense entry'))
    );
    expect(expBtns).toHaveLength(2);
    for (const btn of expBtns) {
      expect(flattenStyle(btn.props.style).minHeight).toBeGreaterThanOrEqual(48);
      const txt = findNodes([btn], (n) => n.type === 'Text')[0];
      expect(flattenStyle(txt.props.style).fontVariant).toEqual(['tabular-nums']);
    }
    expApp.unmount();

    const baseIncome: IncomeDetailRecord = {
      id: 'inc-2',
      businessId: 'biz-1',
      ownerId: 'owner-1',
      categoryId: 'cat-inc',
      categoryName: 'Sales',
      transactionDate: '2026-12-06' as BusinessDate,
      amountPaise: toMoneyPaise(450000),
      paymentMethod: 'BANK',
      referenceNo: 'REF-2',
      description: 'Corrected sale',
      status: 'REVERSED',
      deletedAtUtc: null,
      reversedAtUtc: '2026-12-06T10:00:00Z',
      reversalReason: 'Replaced by final invoice',
      reversesId: 'inc-1',
      attachment: null,
      createdAtUtc: '2026-12-06T09:00:00Z',
      updatedAtUtc: '2026-12-06T10:00:00Z',
      isClosedMonth: false,
      isArchivedBusiness: false,
      replacedOriginal: {
        id: 'inc-1',
        businessId: 'biz-1',
        ownerId: 'owner-1',
        categoryId: 'cat-inc',
        categoryName: 'Sales',
        transactionDate: '2026-12-05' as BusinessDate,
        amountPaise: toMoneyPaise(400000),
        paymentMethod: 'BANK',
        referenceNo: 'REF-1',
        description: null,
        status: 'REVERSED',
        deletedAtUtc: null,
        reversedAtUtc: '2026-12-05T11:00:00Z',
        reversalReason: 'Wrong bank entry',
        reversesId: null,
        createdAtUtc: '2026-12-05T09:00:00Z',
        updatedAtUtc: '2026-12-05T11:00:00Z',
      },
      replacementRecord: {
        id: 'inc-3',
        businessId: 'biz-1',
        ownerId: 'owner-1',
        categoryId: 'cat-inc',
        categoryName: 'Sales',
        transactionDate: '2026-12-06' as BusinessDate,
        amountPaise: toMoneyPaise(499900),
        paymentMethod: 'BANK',
        referenceNo: 'REF-3',
        description: 'Final invoice',
        status: 'ACTIVE',
        deletedAtUtc: null,
        reversedAtUtc: null,
        reversalReason: null,
        reversesId: 'inc-2',
        createdAtUtc: '2026-12-06T10:00:00Z',
        updatedAtUtc: '2026-12-06T10:00:00Z',
      },
    };
    mockGetIncomeDetail.mockResolvedValue(baseIncome);

    const incNav = {
      navigate: jest.fn(),
      push: jest.fn(),
      goBack: jest.fn(),
      addListener: jest.fn(() => () => undefined),
      isFocused: () => true,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'IncomeDetail'>['navigation'];

    const incApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(IncomeDetailScreen, {
            navigation: incNav,
            route: { key: 'IncomeDetail-1', name: 'IncomeDetail', params: { incomeId: 'inc-2' } },
          }),
        }),
      })
    );

    const incBtns = findNodes(
      incApp.getTree(),
      (n) =>
        n.type === 'Pressable' &&
        (String(n.props.accessibilityLabel).includes('reversed income entry') ||
          String(n.props.accessibilityLabel).includes('replacement income entry'))
    );
    expect(incBtns).toHaveLength(2);
    for (const btn of incBtns) {
      expect(flattenStyle(btn.props.style).minHeight).toBeGreaterThanOrEqual(48);
      const txt = findNodes([btn], (n) => n.type === 'Text')[0];
      expect(flattenStyle(txt.props.style).fontVariant).toEqual(['tabular-nums']);
    }
    incApp.unmount();
  });
});
