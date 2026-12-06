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
        instance.hooks[index] = { kind: 'id', value: `:ruvilo-sal-${idCounter}:` };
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
        const slot: HookSlot = { kind: 'syncStore', value: currentSnap };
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
    const renderedItems = renderItem
      ? data.map((item, index) =>
          ReactLocal.createElement(
            'FlatListItem',
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem({ item, index }),
          ),
        )
      : null;
    return ReactLocal.createElement('FlatList', props, header, empty, renderedItems);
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
    Platform: { OS: 'android' },
    StyleSheet: {
      create: <T extends Record<string, unknown>>(s: T) => s,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    },
    Dimensions: { get: () => ({ width: 360, height: 780 }) },
    BackHandler: {
      addEventListener: () => ({ remove: () => undefined }),
    },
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

const mockListEmployeeSalaryDirectory = jest.fn();
const mockGetEmployeeSalaryOverview = jest.fn();
const mockGetEffectiveSalaryForDate = jest.fn();
const mockUpsertSalaryStructure = jest.fn();
const mockConfigureInitialSalary = jest.fn();
const mockReviseSalaryStructure = jest.fn();
const mockListTemplates = jest.fn();
const mockGetTemplateDetails = jest.fn();
const mockCreateTemplate = jest.fn();
const mockUpdateTemplate = jest.fn();
const mockArchiveTemplate = jest.fn();
const mockUnarchiveTemplate = jest.fn();
const mockGetAssignmentPreview = jest.fn();
const mockAssignSalaryTemplate = jest.fn();
const mockApplyTemplateUpdateToEmployees = jest.fn();
const mockUpdateAndOptionallyPropagate = jest.fn();

const mockGetActiveBusiness = jest.fn(async () => ({
  id: 'biz-1',
  ownerId: 'owner-1',
  name: 'Ruvilo Mart',
  currencyCode: 'INR',
  status: 'ACTIVE',
}));

const mockAppContainer = {
  businessUseCases: {
    getActiveBusiness: mockGetActiveBusiness,
  },
  salaryUseCases: {
    listEmployeeSalaryDirectory: mockListEmployeeSalaryDirectory,
    getEmployeeSalaryOverview: mockGetEmployeeSalaryOverview,
    getEffectiveSalaryForDate: mockGetEffectiveSalaryForDate,
    upsertSalaryStructure: mockUpsertSalaryStructure,
    configureInitialSalary: mockConfigureInitialSalary,
    reviseSalaryStructure: mockReviseSalaryStructure,
  },
  salaryTemplateUseCases: {
    listTemplates: mockListTemplates,
    getTemplateDetails: mockGetTemplateDetails,
    createSalaryTemplate: mockCreateTemplate,
    updateSalaryTemplate: mockUpdateTemplate,
    createTemplate: mockCreateTemplate,
    updateTemplate: mockUpdateTemplate,
    updateAndOptionallyPropagate: mockUpdateAndOptionallyPropagate,
    archiveSalaryTemplate: mockArchiveTemplate,
    archiveTemplate: mockArchiveTemplate,
    unarchiveTemplate: mockUnarchiveTemplate,
    getAssignmentPreview: mockGetAssignmentPreview,
    assignSalaryTemplate: mockAssignSalaryTemplate,
    applyUpdatedSalaryTemplate: mockApplyTemplateUpdateToEmployees,
    applyTemplateUpdateToEmployees: mockApplyTemplateUpdateToEmployees,
  },
};

jest.mock('@app/container', () => ({
  getAppContainer: () => mockAppContainer,
}));

jest.mock('@core/domain/BusinessDate', () => ({
  todayLocalBusinessDate: () => '2026-12-05',
  parseBusinessDate: (v: string) => v,
}));

import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { useSessionStore } from '@core/session/SessionStore';
import type { EmployeeSalaryDirectoryEntry } from '@features/salary/domain/salaryPolicy';
import type { SalaryTemplateListItem } from '@features/salary/domain/salaryTemplatePolicy';
import { SalaryManagementScreen } from '@features/salary/screens/SalaryManagementScreen';
import { SalaryStructureScreen } from '@features/salary/screens/SalaryStructureScreen';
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
  visitedPaths.clear();
  contextStack.clear();
  treeDirty = false;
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
        for (const h of inst.hooks) {
          h.cleanup?.();
          h.unsub?.();
        }
        instanceMap.delete(path);
      }
    }

    const effectsToRun = pendingEffects.splice(0, pendingEffects.length);
    for (const eff of effectsToRun) {
      const slot = eff.instance.hooks[eff.slotIndex];
      slot?.cleanup?.();
      const nextCleanup = eff.create();
      if (slot) slot.cleanup = nextCleanup;
    }

    if (!treeDirty) return tree;
  }
  throw new Error('Exceeded max render passes while flushing updates.');
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
}

async function mountAndFlush(factory: () => React.ReactElement) {
  resetAllInstances();
  let latestTree = runRenderAndEffects(factory);
  const flush = async () => {
    for (let i = 0; i < 6; i += 1) {
      await flushMicrotasks();
      if (treeDirty || pendingEffects.length > 0) {
        latestTree = runRenderAndEffects(factory);
      }
    }
    return latestTree;
  };
  await flush();
  return {
    getTree: () => latestTree,
    flush,
    unmount: () => resetAllInstances(),
  };
}

function findNodes(root: RenderedNode | null, predicate: (n: RenderedNode) => boolean): RenderedNode[] {
  if (!root) return [];
  const matches: RenderedNode[] = predicate(root) ? [root] : [];
  for (const child of root.children) {
    matches.push(...findNodes(child, predicate));
  }
  return matches;
}

function findByTestID(root: RenderedNode | null, testID: string): RenderedNode | null {
  return findNodes(root, (n) => n.props.testID === testID)[0] ?? null;
}

function findPressableByTestID(root: RenderedNode | null, testID: string): RenderedNode | null {
  return findNodes(root, (n) => n.type === 'Pressable' && n.props.testID === testID)[0] ?? null;
}

function collectText(root: RenderedNode | null): string {
  if (!root) return '';
  if (root.type === '#text') return String(root.props.value ?? '');
  if (root.type === 'Text') return root.children.map(collectText).join('');
  return root.children.map(collectText).filter(Boolean).join(' ');
}

function flattenStyle(styleProp: unknown): Record<string, unknown> {
  const resolved = typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp;
  const list = Array.isArray(resolved) ? resolved.flat(Infinity) : [resolved];
  const merged: Record<string, unknown> = {};
  for (const item of list) {
    if (item && typeof item === 'object') Object.assign(merged, item as Record<string, unknown>);
  }
  return merged;
}

function extractTouchDimensions(node: RenderedNode): { minHeight: number | null } {
  const style = flattenStyle(node.props.style);
  return {
    minHeight: typeof style.minHeight === 'number' ? style.minHeight : null,
  };
}

function makeSalaryEntry(overrides: Partial<EmployeeSalaryDirectoryEntry> = {}): EmployeeSalaryDirectoryEntry {
  return {
    employee: {
      id: 'emp-1',
      employeeCode: 'EMP001',
      fullName: 'Rahul',
      roleTitle: 'Cashier',
      joiningDate: '2026-10-10' as BusinessDate,
      exitDate: null,
      status: 'ACTIVE',
    },
    currentStructure: {
      id: 'sal-1',
      businessId: 'biz-1',
      employeeId: 'emp-1',
      salaryType: 'MONTHLY',
      baseAmountPaise: toMoneyPaise(1_500_000),
      allowancesPaise: toMoneyPaise(300_000),
      standardDeductionsPaise: toMoneyPaise(180_000),
      overtimeRateType: 'MULTIPLIER',
      overtimeRateValue: 15_000,
      halfDayRatioBps: 5000,
      prorationBasis: 'CALENDAR_DAYS',
      standardWorkMinutesPerDay: 480,
      effectiveFromDate: '2026-11-01' as BusinessDate,
      currentVersion: 2,
      sourceTemplateId: 'tpl-1',
      sourceTemplateName: 'Cashier – Basic',
      sourceTemplateVersion: 2,
      appliedAtUtc: '2026-11-01T09:00:00.000Z',
      createdAtUtc: '2026-11-01T09:00:00.000Z',
      updatedAtUtc: '2026-11-01T09:00:00.000Z',
    },
    revisionCount: 2,
    ...overrides,
  };
}

function makeTemplateSummary(): SalaryTemplateListItem {
  return {
    template: {
      id: 'tpl-1',
      ownerId: 'owner-1',
      businessId: 'biz-1',
      templateName: 'Cashier – Basic',
      description: 'Cashier role baseline',
      salaryType: 'MONTHLY',
      baseSalaryPaise: toMoneyPaise(1_500_000),
      allowancesPaise: toMoneyPaise(300_000),
      standardDeductionsPaise: toMoneyPaise(180_000),
      halfDayRatioBps: 5000,
      overtimeRateType: 'MULTIPLIER',
      overtimeRateValue: 15_000,
      prorationMethod: 'CALENDAR_DAYS',
      standardWorkMinutesPerDay: 480,
      currentVersion: 2,
      status: 'ACTIVE',
      createdAtUtc: '2026-10-01T09:00:00.000Z',
      updatedAtUtc: '2026-11-01T09:00:00.000Z',
      archivedAtUtc: null,
    },
    assignedEmployeeCount: 3,
    outdatedAssignmentCount: 1,
    historicalCustomizedCount: 1,
  };
}

describe('RED-008 Salary Configuration & Templates UI Redesign', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSessionStore.setState({
      activeOwnerId: 'owner-1',
      activeOwnerName: 'Ezhil',
      activeBusinessId: 'biz-1',
      activeBusinessName: 'Ruvilo Mart',
      activeCurrencyCode: 'INR',
      isLocked: false,
    });
  });

  afterEach(() => {
    resetAllInstances();
  });

  test('1. SalaryManagementScreen renders GradientHeader, KPI row, text-only CodeBadge employee rows, search & archived guard', async () => {
    mockListEmployeeSalaryDirectory.mockResolvedValue({
      isArchivedBusiness: false,
      items: [makeSalaryEntry()],
    });
    mockListTemplates.mockResolvedValue({
      isArchivedBusiness: false,
      items: [makeTemplateSummary()],
    });

    const navigate = jest.fn();
    const goBack = jest.fn();
    const nav = {
      navigate,
      goBack,
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'SalaryManagement'>['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryManagementScreen
            navigation={nav}
            route={{ key: 'sal-mgmt', name: 'SalaryManagement', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tree = app.getTree();
    const text = collectText(tree);

    expect(text).toContain('Salary Management');
    expect(text).toContain('1 Employees');
    expect(text).toContain('1 Templates');
    expect(text).toContain('3 On Templates');
    expect(text).toContain('1 older version');
    expect(text).toContain('Cashier – Basic (v2)');
    expect(text).toContain('₹15,000.00');
    expect(text).toContain('EMP001');

    for (const id of [
      'open-salary-templates-btn',
      'quick-new-template-btn',
      'salary-emp-row-EMP001',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    (findPressableByTestID(tree, 'salary-emp-row-EMP001')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('SalaryStructure', { employeeId: 'emp-1' });
    (findPressableByTestID(tree, 'open-salary-templates-btn')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('SalaryTemplateList');

    // Empty business context guard
    expect(findByTestID(tree, 'salary-dir-search-input')).not.toBeNull();
  });

  test('2. SalaryStructureScreen renders GradientHeader, Earnings/Deductions filter, CompensationFieldsSection, finalized-payroll protection & revision timeline', async () => {
    const sample = makeSalaryEntry();
    mockGetEmployeeSalaryOverview.mockResolvedValue({
      employee: sample.employee,
      isArchivedBusiness: false,
      currentStructure: sample.currentStructure,
      history: [
        {
          id: 'hist-2',
          businessId: 'biz-1',
          employeeId: 'emp-1',
          salaryStructureId: 'sal-1',
          versionNumber: 2,
          salaryType: 'MONTHLY',
          baseAmountPaise: toMoneyPaise(1_500_000),
          allowancesPaise: toMoneyPaise(300_000),
          standardDeductionsPaise: toMoneyPaise(180_000),
          halfDayRatioBps: 5000,
          overtimeRateType: 'MULTIPLIER',
          overtimeRateValue: 15_000,
          prorationBasis: 'CALENDAR_DAYS',
          standardWorkMinutesPerDay: 480,
          effectiveFromDate: '2026-11-01' as BusinessDate,
          effectiveToDate: null,
          sourceTemplateId: 'tpl-1',
          sourceTemplateVersion: 2,
          sourceTemplateName: 'Cashier – Basic',
          appliedAtUtc: '2026-11-01T09:00:00.000Z',
          recordedAtUtc: '2026-11-01T09:00:00.000Z',
        },
      ],
      latestFinalizedPeriodEndDate: '2026-11-30' as BusinessDate,
    });
    mockGetEffectiveSalaryForDate.mockResolvedValue({
      id: 'hist-2',
      businessId: 'biz-1',
      employeeId: 'emp-1',
      salaryStructureId: 'sal-1',
      versionNumber: 2,
      salaryType: 'MONTHLY',
      baseAmountPaise: toMoneyPaise(1_500_000),
      allowancesPaise: toMoneyPaise(300_000),
      standardDeductionsPaise: toMoneyPaise(180_000),
      halfDayRatioBps: 5000,
      overtimeRateType: 'MULTIPLIER',
      overtimeRateValue: 15_000,
      prorationBasis: 'CALENDAR_DAYS',
      standardWorkMinutesPerDay: 480,
      effectiveFromDate: '2026-11-01' as BusinessDate,
      effectiveToDate: null,
      sourceTemplateId: 'tpl-1',
      sourceTemplateVersion: 2,
      sourceTemplateName: 'Cashier – Basic',
      appliedAtUtc: '2026-11-01T09:00:00.000Z',
      recordedAtUtc: '2026-11-01T09:00:00.000Z',
    });

    const nav = {
      goBack: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'SalaryStructure'>['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryStructureScreen
            navigation={nav}
            route={{ key: 'sal-struct', name: 'SalaryStructure', params: { employeeId: 'emp-1' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Salary Structure');
    expect(text).toContain('Rahul (EMP001)');
    expect(text).toContain('Finalized Payroll Protection (FR-SALARY-002)');
    expect(text).toContain('₹18,000.00');
    expect(text).toContain('₹1,800.00');
    expect(text).toContain('₹16,200.00');
    expect(text).toContain('Salary Revision History (1)');

    for (const id of [
      'salary-comp-all',
      'salary-comp-earnings',
      'salary-comp-deductions',
      'salary-save-btn',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Switching component filter hides unrelated rows cleanly
    (findPressableByTestID(tree, 'salary-comp-deductions')!.props.onPress as () => void)();
    tree = await app.flush();
    const dedText = collectText(findByTestID(tree, 'salary-current-summary-card'));
    expect(dedText).toContain('Standard Deductions');
    expect(dedText).toContain('Absence Policy (OD-003)');
    expect(dedText).not.toContain('Half-Day Ratio');
  });

  test('3. SalaryTemplateListScreen renders GradientHeader, search, FilterChipGroup, CodeBadge versions & archived guard', async () => {
    const { SalaryTemplateListScreen } = require('@features/salary/screens/SalaryTemplateListScreen');
    const tplItem = makeTemplateSummary();
    mockListTemplates.mockResolvedValue({
      isArchivedBusiness: false,
      items: [tplItem],
    });

    const navigate = jest.fn();
    const nav = {
      navigate,
      goBack: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<
      RootStackParamList,
      'SalaryTemplateList'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryTemplateListScreen
            navigation={nav}
            route={{ key: 'tpl-list', name: 'SalaryTemplateList', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Salary Templates');
    expect(text).toContain('Cashier – Basic');
    expect(text).toContain('v2');
    expect(text).toContain('₹15,000.00');
    expect(text).toContain('+₹3,000.00');
    expect(text).toContain('-₹1,800.00');
    expect(text).toContain('3 current');
    expect(text).toContain('1 older version');
    expect(text).toContain('1 historical');

    for (const id of [
      'new-template-btn',
      'template-filter-ACTIVE',
      'template-filter-ALL',
      'template-filter-ARCHIVED',
      'template-card-tpl-1',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Search & filter triggers reload with updated arguments
    (findPressableByTestID(tree, 'template-filter-ALL')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(mockListTemplates).toHaveBeenLastCalledWith({
      includeArchived: true,
      searchQuery: '',
    });

    // Pressing template card navigates to details
    (findPressableByTestID(tree, 'template-card-tpl-1')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('SalaryTemplateDetails', { templateId: 'tpl-1' });

    // Archived business locks creation and renders warning banner
    mockListTemplates.mockResolvedValueOnce({
      isArchivedBusiness: true,
      items: [],
    });
    (findPressableByTestID(tree, 'template-filter-ARCHIVED')!.props.onPress as () => void)();
    tree = await app.flush();
    const archivedText = collectText(tree);
    expect(archivedText).toContain('Archived Business (OD-001)');
    expect(findPressableByTestID(tree, 'new-template-btn')!.props.disabled).toBe(true);
  });

  test('4. SalaryTemplateFormScreen renders GradientHeader, validation error, sticky Cancel/Save footer & edit versioning notice', async () => {
    const { SalaryTemplateFormScreen } = require('@features/salary/screens/SalaryTemplateFormScreen');
    mockGetActiveBusiness.mockResolvedValue({
      id: 'biz-1',
      ownerId: 'owner-1',
      name: 'Ruvilo Mart',
      currencyCode: 'INR',
      status: 'ACTIVE',
    });

    const navigate = jest.fn();
    const goBack = jest.fn();
    const replace = jest.fn();
    const createNav = {
      navigate,
      goBack,
      replace,
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'SalaryTemplateForm'>['navigation'];

    const createApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryTemplateFormScreen
            navigation={createNav}
            route={{ key: 'tpl-create', name: 'SalaryTemplateForm', params: { mode: 'create' } }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let createTree = createApp.getTree();
    const createText = collectText(createTree);
    expect(createText).toContain('New Salary Template');
    expect(createText).toContain('Draft');
    expect(createText).toContain('Template Identity');
    expect(createText).toContain('Compensation Structure');

    for (const id of ['template-cancel-btn', 'template-save-btn']) {
      const btn = findPressableByTestID(createTree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Saving blank name surfaces validation banner cleanly without hitting backend
    await (findPressableByTestID(createTree, 'template-save-btn')!.props.onPress as () => Promise<void>)();
    createTree = await createApp.flush();
    expect(collectText(createTree)).toContain('Salary template name is required.');
    expect(mockCreateTemplate).not.toHaveBeenCalled();

    // Edit mode loads existing template details and shows vN+1 preservation banner
    mockGetTemplateDetails.mockResolvedValue({
      isArchivedBusiness: false,
      template: makeTemplateSummary().template,
      candidates: [],
      assignedEmployeeCount: 1,
      outdatedAssignmentCount: 0,
      historicalCustomizedCount: 0,
    });

    const editApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryTemplateFormScreen
            navigation={createNav}
            route={{
              key: 'tpl-edit',
              name: 'SalaryTemplateForm',
              params: { mode: 'edit', templateId: 'tpl-1' },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const editText = collectText(editApp.getTree());
    expect(editText).toContain('Edit Salary Template');
    expect(editText).toContain('v2');
    expect(editText).toContain('Independent Employee Salaries Preserved');
    expect(editText).toContain('Save (v3)');
  });

  test('5. SalaryTemplateDetailsScreen renders GradientHeader, KPI strip, SegmentedControl (Components vs Assigned Employees) & text-only CodeBadge rows', async () => {
    const { SalaryTemplateDetailsScreen } = require('@features/salary/screens/SalaryTemplateDetailsScreen');
    const summary = makeTemplateSummary();
    mockGetTemplateDetails.mockResolvedValue({
      isArchivedBusiness: false,
      template: summary.template,
      assignedEmployeeCount: 1,
      outdatedAssignmentCount: 1,
      historicalCustomizedCount: 1,
      candidates: [
        {
          employee: {
            id: 'emp-1',
            employeeCode: 'EMP001',
            fullName: 'Rahul Sharma',
            roleTitle: 'Cashier',
            status: 'ACTIVE',
            joiningDate: '2026-01-01' as BusinessDate,
            exitDate: null,
          },
          currentStructure: {
            id: 'sal-1',
            ownerId: 'owner-1',
            businessId: 'biz-1',
            employeeId: 'emp-1',
            salaryType: 'MONTHLY',
            baseAmountPaise: toMoneyPaise(15_000_00),
            allowancesPaise: toMoneyPaise(3_000_00),
            standardDeductionsPaise: toMoneyPaise(1_800_00),
            halfDayRatioBps: 5000,
            overtimeRateType: 'MULTIPLIER',
            overtimeRateValue: 15_000,
            prorationBasis: 'CALENDAR_DAYS',
            standardWorkMinutesPerDay: 480,
            effectiveFromDate: '2026-10-01' as BusinessDate,
            effectiveToDate: null,
            sourceTemplateId: 'tpl-1',
            sourceTemplateVersion: 1,
            sourceTemplateName: 'Cashier – Basic',
            appliedAtUtc: '2026-10-01T09:00:00.000Z',
            recordedAtUtc: '2026-10-01T09:00:00.000Z',
          },
          usesThisTemplate: true,
          isOutdatedTemplateVersion: true,
          hasHistoricalTemplateUsage: true,
          lastUsedTemplateVersion: 1,
        },
        {
          employee: {
            id: 'emp-2',
            employeeCode: 'EMP002',
            fullName: 'Priya Nair',
            roleTitle: 'Senior Cashier',
            status: 'ACTIVE',
            joiningDate: '2026-02-01' as BusinessDate,
            exitDate: null,
          },
          currentStructure: {
            id: 'sal-2',
            ownerId: 'owner-1',
            businessId: 'biz-1',
            employeeId: 'emp-2',
            salaryType: 'MONTHLY',
            baseAmountPaise: toMoneyPaise(20_000_00),
            allowancesPaise: toMoneyPaise(2_000_00),
            standardDeductionsPaise: toMoneyPaise(1_000_00),
            halfDayRatioBps: 5000,
            overtimeRateType: 'MULTIPLIER',
            overtimeRateValue: 15_000,
            prorationBasis: 'CALENDAR_DAYS',
            standardWorkMinutesPerDay: 480,
            effectiveFromDate: '2026-11-01' as BusinessDate,
            effectiveToDate: null,
            sourceTemplateId: null,
            sourceTemplateVersion: null,
            sourceTemplateName: null,
            appliedAtUtc: '2026-11-01T09:00:00.000Z',
            recordedAtUtc: '2026-11-01T09:00:00.000Z',
          },
          usesThisTemplate: false,
          isOutdatedTemplateVersion: false,
          hasHistoricalTemplateUsage: true,
          lastUsedTemplateVersion: 1,
        },
      ],
    });

    const navigate = jest.fn();
    const nav = {
      navigate,
      goBack: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<
      RootStackParamList,
      'SalaryTemplateDetails'
    >['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <SalaryTemplateDetailsScreen
            navigation={nav}
            route={{
              key: 'tpl-details',
              name: 'SalaryTemplateDetails',
              params: { templateId: 'tpl-1' },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Cashier – Basic');
    expect(text).toContain('₹16,200.00');
    expect(text).toContain('1 active');
    expect(text).toContain('Compensation Specifications');
    expect(text).toContain('Half-Day Ratio');
    expect(text).toContain('50% (5000 bps)');

    for (const id of [
      'edit-template-btn',
      'template-tab-components',
      'template-tab-assigned',
      'assign-template-btn',
      'apply-updated-template-btn',
      'archive-template-btn',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Switch SegmentedControl to Assigned Employees tab
    (findPressableByTestID(tree, 'template-tab-assigned')!.props.onPress as () => void)();
    tree = await app.flush();
    const assignedText = collectText(tree);
    expect(assignedText).toContain('EMP001');
    expect(assignedText).toContain('Rahul Sharma');
    expect(assignedText).toContain('On v1 · v2 ready');
    expect(assignedText).toContain('EMP002');
    expect(assignedText).toContain('Historically Sourced · Customized Later (1)');
    expect(assignedText).toContain('Historical v1 · Now Custom');

    // Tapping assigned employee row opens SalaryStructure
    (findPressableByTestID(tree, 'template-assigned-row-emp-1')!.props.onPress as () => void)();
    expect(navigate).toHaveBeenCalledWith('SalaryStructure', { employeeId: 'emp-1' });
  });

  test('6. AssignSalaryTemplateScreen renders GradientHeader, FilterChipGroup, text-only multi-select rows & sticky selection footer', async () => {
    const { AssignSalaryTemplateScreen } = require('@features/salary/screens/AssignSalaryTemplateScreen');
    const summary = makeTemplateSummary();
    mockGetTemplateDetails.mockResolvedValue({
      isArchivedBusiness: false,
      template: summary.template,
      assignedEmployeeCount: 1,
      outdatedAssignmentCount: 1,
      historicalCustomizedCount: 0,
      candidates: [
        {
          employee: {
            id: 'emp-1',
            employeeCode: 'EMP001',
            fullName: 'Rahul Sharma',
            roleTitle: 'Cashier',
            status: 'ACTIVE',
            joiningDate: '2026-01-01' as BusinessDate,
            exitDate: null,
          },
          currentStructure: {
            id: 'sal-1',
            ownerId: 'owner-1',
            businessId: 'biz-1',
            employeeId: 'emp-1',
            salaryType: 'MONTHLY',
            baseAmountPaise: toMoneyPaise(12_000_00),
            allowancesPaise: toMoneyPaise(1_000_00),
            standardDeductionsPaise: toMoneyPaise(500_00),
            halfDayRatioBps: 5000,
            overtimeRateType: 'MULTIPLIER',
            overtimeRateValue: 15_000,
            prorationBasis: 'CALENDAR_DAYS',
            standardWorkMinutesPerDay: 480,
            effectiveFromDate: '2026-10-01' as BusinessDate,
            effectiveToDate: null,
            sourceTemplateId: 'tpl-1',
            sourceTemplateVersion: 1,
            sourceTemplateName: 'Cashier – Basic',
            appliedAtUtc: '2026-10-01T09:00:00.000Z',
            recordedAtUtc: '2026-10-01T09:00:00.000Z',
          },
          usesThisTemplate: true,
          isOutdatedTemplateVersion: true,
          hasHistoricalTemplateUsage: true,
          lastUsedTemplateVersion: 1,
        },
        {
          employee: {
            id: 'emp-2',
            employeeCode: 'EMP002',
            fullName: 'Meena Krishnan',
            roleTitle: 'Store Helper',
            status: 'ACTIVE',
            joiningDate: '2026-03-01' as BusinessDate,
            exitDate: null,
          },
          currentStructure: null,
          usesThisTemplate: false,
          isOutdatedTemplateVersion: false,
          hasHistoricalTemplateUsage: false,
          lastUsedTemplateVersion: null,
        },
      ],
    });

    const nav = {
      navigate: jest.fn(),
      goBack: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<
      RootStackParamList,
      'AssignSalaryTemplate'
    >['navigation'];

    // apply_update mode preselects outdated employees automatically
    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <AssignSalaryTemplateScreen
            navigation={nav}
            route={{
              key: 'assign-upd',
              name: 'AssignSalaryTemplate',
              params: { templateId: 'tpl-1', mode: 'apply_update' },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Apply Updated Template');
    expect(text).toContain('Cashier – Basic (v2)');
    expect(text).toContain('1 Selected');
    expect(text).toContain('Apply Update (1)');
    expect(text).toContain('Update Ready');
    expect(text).toContain('Unset');

    for (const id of [
      'assign-filter-ALL',
      'assign-filter-UNASSIGNED',
      'assign-filter-ASSIGNED',
      'assign-candidate-emp-1',
      'assign-candidate-emp-2',
      'assign-review-btn',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Filter Unassigned hides already-assigned Rahul and keeps Meena
    (findPressableByTestID(tree, 'assign-filter-UNASSIGNED')!.props.onPress as () => void)();
    tree = await app.flush();
    const unassignedText = collectText(tree);
    expect(unassignedText).toContain('Meena Krishnan');
    expect(unassignedText).not.toContain('Rahul Sharma');

    // Toggle Meena increases sticky footer selection count to 2 Selected
    (findPressableByTestID(tree, 'assign-candidate-emp-2')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('2 Selected');
    expect(collectText(tree)).toContain('Apply Update (2)');
  });

  test('7. Dark Ledger theme parity and empty-state safety across salary screens', async () => {
    const { SalaryManagementScreen } = require('@features/salary/screens/SalaryManagementScreen');
    const { SalaryTemplateListScreen } = require('@features/salary/screens/SalaryTemplateListScreen');

    mockListEmployeeSalaryDirectory.mockResolvedValue({
      isArchivedBusiness: false,
      items: [],
      summary: {
        totalActiveEmployees: 0,
        configuredEmployees: 0,
        unconfiguredEmployees: 0,
        templateLinkedEmployees: 0,
      },
    });
    mockListTemplates.mockResolvedValue({
      isArchivedBusiness: false,
      items: [],
    });

    const mgmtNav = {
      navigate: jest.fn(),
      goBack: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'SalaryManagement'>['navigation'];

    const mgmtApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <SalaryManagementScreen
            navigation={mgmtNav}
            route={{ key: 'sal-mgmt-dark', name: 'SalaryManagement', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const mgmtDarkText = collectText(mgmtApp.getTree());
    expect(mgmtDarkText).toContain('Salary Management');
    expect(mgmtDarkText).toContain('No Employees Match');
    expect(mgmtDarkText).toContain('Add employees in Team Directory to configure individual or template salaries.');

    const tplNav = {
      navigate: jest.fn(),
      goBack: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'SalaryTemplateList'>['navigation'];

    const tplApp = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <SalaryTemplateListScreen
            navigation={tplNav}
            route={{ key: 'tpl-list-dark', name: 'SalaryTemplateList', params: undefined }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    const tplDarkText = collectText(tplApp.getTree());
    expect(tplDarkText).toContain('Salary Templates');
    expect(tplDarkText).toContain('No Salary Templates Yet');
  });
});
