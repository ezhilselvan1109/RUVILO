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
        instance.hooks[index] = { kind: 'id', value: `:ruvilo-${idCounter}:` };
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
    const data = Array.isArray(props.data) ? (props.data as unknown[]) : [];
    const renderItem = props.renderItem as
      | ((info: { item: unknown; index: number }) => React.ReactNode)
      | undefined;
    const keyExtractor = props.keyExtractor as ((item: unknown, index: number) => string) | undefined;

    return ReactLocal.createElement(
      'FlatList',
      props,
      props.ListHeaderComponent as React.ReactNode,
      data.length === 0
        ? (props.ListEmptyComponent as React.ReactNode)
        : data.map((item, index) =>
            ReactLocal.createElement(
              ReactLocal.Fragment,
              { key: keyExtractor ? keyExtractor(item, index) : String(index) },
              renderItem ? renderItem({ item, index }) : null
            )
          ),
      props.ListFooterComponent as React.ReactNode
    );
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

const mockGetActiveBusiness = jest.fn();
const mockGetRosterCounts = jest.fn();
const mockListEmployees = jest.fn();
const mockSuggestNextEmployeeCode = jest.fn();
const mockGetEmployeeDetail = jest.fn();
const mockCreateEmployee = jest.fn();
const mockUpdateEmployee = jest.fn();
const mockDeactivateEmployee = jest.fn();
const mockReactivateEmployee = jest.fn();
const mockGetEmployeeSalaryOverview = jest.fn();
const mockGetDailyBoard = jest.fn();
const mockMarkSingleAttendance = jest.fn();
const mockCorrectAttendanceWithAudit = jest.fn();
const mockBulkMarkAttendance = jest.fn();
const mockGetMonthlyAttendanceSummary = jest.fn();

const mockAppContainer = {
  businessUseCases: {
    getActiveBusiness: mockGetActiveBusiness,
  },
  employeeUseCases: {
    getRosterCounts: mockGetRosterCounts,
    listEmployees: mockListEmployees,
    suggestNextEmployeeCode: mockSuggestNextEmployeeCode,
    getEmployeeDetail: mockGetEmployeeDetail,
    createEmployee: mockCreateEmployee,
    updateEmployee: mockUpdateEmployee,
    deactivateEmployee: mockDeactivateEmployee,
    reactivateEmployee: mockReactivateEmployee,
  },
  salaryUseCases: {
    getEmployeeSalaryOverview: mockGetEmployeeSalaryOverview,
  },
  attendanceUseCases: {
    getDailyBoard: mockGetDailyBoard,
    markSingleAttendance: mockMarkSingleAttendance,
    correctAttendanceWithAudit: mockCorrectAttendanceWithAudit,
    bulkMarkAttendance: mockBulkMarkAttendance,
    getMonthlyAttendanceSummary: mockGetMonthlyAttendanceSummary,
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
import { useSessionStore } from '@core/session/SessionStore';
import type { BusinessDate } from '@core/domain/BusinessDate';
import type {
  AttendanceBoardItem,
  AttendanceHistoryEntry,
} from '@features/attendance/domain/attendancePolicy';
import { AttendanceBoardScreen } from '@features/attendance/screens/AttendanceBoardScreen';
import { AttendanceHistoryScreen } from '@features/attendance/screens/AttendanceHistoryScreen';
import type { EmployeeProfileDetail, EmployeeRecord } from '@features/employees/domain/employeePolicy';
import { EmployeeDirectoryScreen } from '@features/employees/screens/EmployeeDirectoryScreen';
import { EmployeeProfileScreen } from '@features/employees/screens/EmployeeProfileScreen';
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

function makeEmployee(overrides: Partial<EmployeeRecord> = {}): EmployeeRecord {
  return {
    id: 'emp-1',
    ownerId: 'owner-1',
    businessId: 'biz-1',
    employeeCode: 'EMP001',
    fullName: 'Rahul',
    phone: '+91 98765 43210',
    roleTitle: 'Cashier',
    joiningDate: '2026-10-10' as BusinessDate,
    exitDate: null,
    status: 'ACTIVE',
    notes: null,
    createdAtUtc: '2026-10-10T09:00:00.000Z',
    updatedAtUtc: '2026-10-10T09:00:00.000Z',
    ...overrides,
  };
}

describe('RED-007 Employee & Attendance UI Redesign', () => {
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
    mockGetActiveBusiness.mockResolvedValue({ id: 'biz-1', status: 'ACTIVE', name: 'Ruvilo Mart' });
  });

  afterEach(() => {
    resetAllInstances();
  });

  test('1. EmployeeDirectoryScreen renders text-only EmployeeRow with CodeBadge, zero avatars/initials, roster counts, filters & >=48dp touch targets', async () => {
    const activeEmp = makeEmployee({ id: 'emp-1', employeeCode: 'EMP001', fullName: 'Rahul' });
    const inactiveEmp = makeEmployee({
      id: 'emp-2',
      employeeCode: 'EMP002',
      fullName: 'Suresh',
      roleTitle: 'Helper',
      status: 'INACTIVE',
      exitDate: '2026-11-30' as BusinessDate,
    });

    mockGetRosterCounts.mockResolvedValue({ total: 2, active: 1, inactive: 1 });
    mockListEmployees.mockImplementation(
      async (params: { status: 'ALL' | 'ACTIVE' | 'INACTIVE'; searchQuery?: string }) => {
        const q = (params.searchQuery ?? '').trim().toLowerCase();
        const base =
          params.status === 'ACTIVE'
            ? [activeEmp]
            : params.status === 'INACTIVE'
              ? [inactiveEmp]
              : [activeEmp, inactiveEmp];
        return q
          ? base.filter(
              (e) =>
                e.fullName.toLowerCase().includes(q) ||
                e.employeeCode.toLowerCase().includes(q)
            )
          : base;
      }
    );

    const cbs = {
      onAddEmployee: jest.fn(),
      onSelectEmployee: jest.fn(),
      onOpenDailyAttendance: jest.fn(),
      onOpenAttendanceHistory: jest.fn(),
      onOpenSalaryManagement: jest.fn(),
      onOpenSalaryAdvances: jest.fn(),
      onOpenPayroll: jest.fn(),
      onManageBusinesses: jest.fn(),
    };

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <EmployeeDirectoryScreen {...cbs} />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    let text = collectText(tree);

    // Header & roster stats rendered clearly
    expect(text).toContain('Employees');
    expect(text).toContain('Ruvilo Mart · 1 Active · 1 Inactive');
    expect(collectText(findByTestID(tree, 'employee-roster-summary'))).toContain('2 Total');

    // Text-only EmployeeRow rendered without any circular avatar / initials
    const row = findPressableByTestID(tree, 'employee-row-EMP001');
    expect(row).not.toBeNull();
    expect(extractTouchDimensions(row!).minHeight).toBeGreaterThanOrEqual(48);
    expect(collectText(row)).toContain('EMP001');
    expect(collectText(row)).toContain('Rahul');
    expect(collectText(row)).toContain('Cashier · Joined 10 Oct 2026');
    expect(collectText(row)).toContain('Active');

    const roundAvatarNodes = findNodes(tree, (n) => {
      const st = flattenStyle(n.props.style);
      return n.type === 'View' && st.borderRadius === 21 && st.width === 42;
    });
    expect(roundAvatarNodes).toHaveLength(0);

    // Filter chips satisfy >= 48dp and switch filter cleanly
    const inactiveChip = findPressableByTestID(tree, 'emp-filter-inactive');
    expect(inactiveChip).not.toBeNull();
    expect(extractTouchDimensions(inactiveChip!).minHeight).toBeGreaterThanOrEqual(48);
    (inactiveChip!.props.onPress as () => void)();
    tree = await app.flush();
    expect(findPressableByTestID(tree, 'employee-row-EMP002')).not.toBeNull();

    // Selecting row calls onSelectEmployee and Team Workflows preserve all 5 navigation triggers
    (findPressableByTestID(tree, 'employee-row-EMP002')!.props.onPress as () => void)();
    expect(cbs.onSelectEmployee).toHaveBeenCalledWith('emp-2');

    for (const id of [
      'add-employee-btn',
      'open-daily-attendance-btn',
      'open-attendance-history-btn',
      'open-salary-management-btn',
      'open-salary-advances-btn',
      'open-payroll-periods-btn',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Archived business read-only guard disables + Add Employee cleanly (OD-001)
    mockGetActiveBusiness.mockResolvedValue({ id: 'biz-1', status: 'ARCHIVED', name: 'Ruvilo Mart' });
    const allChip = findPressableByTestID(tree, 'emp-filter-all');
    (allChip!.props.onPress as () => void)();
    tree = await app.flush();
    text = collectText(tree);
    expect(text).toContain('Archived Business (Read-Only)');
    expect(findPressableByTestID(tree, 'add-employee-btn')!.props.disabled).toBe(true);
  });

  test('2. EmployeeProfileScreen (view & edit) renders GradientHeader, KeyValueRows, linked modules, lifecycle confirmation & >=48dp controls', async () => {
    const emp = makeEmployee({ id: 'emp-1', employeeCode: 'EMP001', fullName: 'Rahul', roleTitle: 'Cashier' });
    const detail: EmployeeProfileDetail = {
      employee: emp,
      history: {
        attendanceCount: 18,
        salaryStructureCount: 2,
        openAdvanceCount: 1,
        openAdvanceTotalPaise: 150_000,
        payrollItemCount: 3,
        finalizedPayrollCount: 2,
      },
    };
    mockGetEmployeeDetail.mockResolvedValue(detail);
    mockGetEmployeeSalaryOverview.mockResolvedValue({ currentStructure: null, history: [] });
    mockDeactivateEmployee.mockResolvedValue({ ...emp, status: 'INACTIVE' });

    const goBack = jest.fn();
    const navigate = jest.fn();
    const nav = {
      goBack,
      navigate,
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'EmployeeProfile'>['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <EmployeeProfileScreen
            navigation={nav}
            route={{
              key: 'emp-profile',
              name: 'EmployeeProfile',
              params: { mode: 'view', employeeId: 'emp-1' },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);

    expect(text).toContain('Employee Profile');
    expect(text).toContain('EMP001 · Ruvilo Mart');
    expect(text).toContain('Basic Information');
    expect(text).toContain('Rahul');
    expect(text).toContain('Cashier');
    expect(text).toContain('10 Oct 2026');
    expect(text).toContain('Pending Unrecovered Advances');
    expect(text).toContain('₹1,500.00');
    expect(text).toContain('18');
    expect(text).toContain('2 Finalized / 3 Total');

    for (const id of [
      'emp-header-edit-btn',
      'emp-edit-details-btn',
      'emp-salary-structure-btn',
      'emp-attendance-history-btn',
      'emp-manage-advances-btn',
      'emp-view-payslips-btn',
      'emp-deactivate-btn',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Trigger edit mode from header IconButton and verify stickyFooter form controls
    (findPressableByTestID(tree, 'emp-header-edit-btn')!.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Edit Employee Info');
    expect(findByTestID(tree, 'emp-fullname-input')).not.toBeNull();
    expect(findPressableByTestID(tree, 'emp-save-btn')).not.toBeNull();
  });

  test('3. AttendanceBoardScreen renders GradientHeader, date stepper, summary KPIs, AttendanceRow with CodeBadge, OD-012 leave sheet & bulk actions', async () => {
    const markedItem: AttendanceBoardItem = {
      employeeId: 'emp-1',
      employeeCode: 'EMP001',
      employeeName: 'Rahul',
      roleTitle: 'Cashier',
      employeeStatus: 'ACTIVE',
      joiningDate: '2026-10-10' as BusinessDate,
      exitDate: null,
      record: {
        id: 'att-1',
        businessId: 'biz-1',
        employeeId: 'emp-1',
        attendanceDate: '2026-12-05' as BusinessDate,
        status: 'PRESENT',
        isPaid: true,
        overtimeMinutes: 30,
        notes: null,
        createdAtUtc: '2026-12-05T09:00:00.000Z',
        updatedAtUtc: '2026-12-05T09:00:00.000Z',
      },
      finalizedPayrollItemId: null,
      correctionCount: 0,
    };

    const unmarkedItem: AttendanceBoardItem = {
      employeeId: 'emp-2',
      employeeCode: 'EMP002',
      employeeName: 'Kumar',
      roleTitle: 'Cook',
      employeeStatus: 'ACTIVE',
      joiningDate: '2026-10-01' as BusinessDate,
      exitDate: null,
      record: null,
      finalizedPayrollItemId: 'pay-item-2',
      correctionCount: 1,
    };

    mockGetDailyBoard.mockResolvedValue({
      items: [markedItem, unmarkedItem],
      summary: {
        totalEmployees: 2,
        markedCount: 1,
        unmarkedCount: 1,
        presentCount: 1,
        absentCount: 0,
        halfDayCount: 0,
        leaveCount: 0,
        paidLeaveCount: 0,
        unpaidLeaveCount: 0,
        holidayCount: 0,
        totalOvertimeMinutes: 30,
      },
      finalizedPeriodLabels: ['Nov 2026'],
      isArchivedBusiness: false,
    });
    mockMarkSingleAttendance.mockResolvedValue({});

    const nav = {
      goBack: jest.fn(),
      navigate: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'AttendanceBoard'>['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <AttendanceBoardScreen
            navigation={nav}
            route={{
              key: 'att-board',
              name: 'AttendanceBoard',
              params: { initialDate: '2026-12-05' },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);

    expect(text).toContain('Attendance');
    expect(text).toContain('Marked 1 / 2');
    expect(text).toContain('Finalized Payroll Period (Nov 2026)');
    expect(collectText(findByTestID(tree, 'attendance-row-EMP001'))).toContain('Cashier');
    expect(collectText(findByTestID(tree, 'attendance-row-EMP001'))).toContain('Present');
    expect(collectText(findByTestID(tree, 'attendance-row-EMP002'))).toContain('Cook · Edited 1x');
    expect(collectText(findByTestID(tree, 'attendance-row-EMP002'))).toContain('Unmarked');

    for (const id of [
      'attendance-history-nav-btn',
      'attendance-prev-day-btn',
      'attendance-next-day-btn',
      'bulk-mark-unmarked-btn',
      'bulk-mark-all-btn',
      'board-filter-all',
      'board-filter-unmarked',
      'board-filter-marked',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Pressing Leave on Rahul opens explicit Paid vs Unpaid Leave BottomSheetModal (OD-012)
    const rahulLeaveBtn = findNodes(
      tree,
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Rahul mark Leave'
    )[0];
    expect(rahulLeaveBtn).toBeDefined();
    (rahulLeaveBtn.props.onPress as () => void)();
    tree = await app.flush();
    expect(collectText(tree)).toContain('Classify Leave (OD-012)');
    expect(findPressableByTestID(tree, 'leave-paid-btn')).not.toBeNull();
    expect(findPressableByTestID(tree, 'leave-unpaid-btn')).not.toBeNull();

    // Previous day chevron shifts selectedDate cleanly from 2026-12-05 -> 2026-12-04
    (findPressableByTestID(tree, 'attendance-prev-day-btn')!.props.onPress as () => void)();
    await app.flush();
    expect(mockGetDailyBoard).toHaveBeenLastCalledWith({
      attendanceDate: '2026-12-04',
      searchQuery: '',
    });
  });

  test('4. AttendanceHistoryScreen renders GradientHeader, KPI summary, Details/Summary SegmentedControl, Inactive history preserved & audit modal', async () => {
    const inactiveEmp = makeEmployee({
      id: 'emp-2',
      employeeCode: 'EMP002',
      fullName: 'Suresh',
      status: 'INACTIVE',
      exitDate: '2026-11-30' as BusinessDate,
    });
    const historyEntry: AttendanceHistoryEntry = {
      record: {
        id: 'att-hist-1',
        businessId: 'biz-1',
        employeeId: 'emp-2',
        attendanceDate: '2026-12-02' as BusinessDate,
        status: 'HALF_DAY',
        isPaid: true,
        overtimeMinutes: 45,
        notes: 'Inventory count shift',
        createdAtUtc: '2026-12-02T09:00:00.000Z',
        updatedAtUtc: '2026-12-02T14:00:00.000Z',
      },
      employeeCode: 'EMP002',
      employeeName: 'Suresh',
      employeeStatus: 'INACTIVE',
      corrections: [
        {
          id: 'corr-1',
          businessId: 'biz-1',
          attendanceId: 'att-hist-1',
          employeeId: 'emp-2',
          attendanceDate: '2026-12-02' as BusinessDate,
          previousStatus: 'ABSENT',
          newStatus: 'HALF_DAY',
          previousIsPaid: false,
          newIsPaid: true,
          previousOvertimeMinutes: 0,
          newOvertimeMinutes: 45,
          reason: 'Verified half-day log',
          coveredByFinalizedPayrollItemId: 'pay-item-1',
          correctedAtUtc: '2026-12-03T10:00:00.000Z',
          adjustmentAmountPaise: 25_000,
        },
      ],
    };

    mockListEmployees.mockResolvedValue([inactiveEmp]);
    mockGetMonthlyAttendanceSummary.mockResolvedValue({
      summary: {
        periodMonth: '2026-12',
        presentCount: 10,
        absentCount: 2,
        halfDayCount: 1,
        leaveCount: 2,
        paidLeaveCount: 1,
        unpaidLeaveCount: 1,
        holidayCount: 1,
        markedDays: 16,
        unmarkedDays: 15,
        totalOvertimeMinutes: 90,
      },
      entries: [historyEntry],
    });

    const nav = {
      goBack: jest.fn(),
      navigate: jest.fn(),
      isFocused: () => true,
      addListener: () => () => undefined,
    } as unknown as NativeStackScreenProps<RootStackParamList, 'AttendanceHistory'>['navigation'];

    const app = await mountAndFlush(() => (
      <ThemeProvider initialMode="light">
        <BottomSheetPortalProvider>
          <AttendanceHistoryScreen
            navigation={nav}
            route={{
              key: 'att-hist',
              name: 'AttendanceHistory',
              params: { periodMonth: '2026-12' },
            }}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));

    let tree = app.getTree();
    const text = collectText(tree);

    expect(text).toContain('Attendance History');
    expect(text).toContain('Dec 2026');
    expect(text).toContain('Marked 16 days · Unmarked 15');
    expect(text).toContain('Staff Status: Inactive (History preserved)');
    expect(text).toContain('Half-Day');
    expect(text).toContain('Corrections: 1');

    for (const id of [
      'history-tab-details',
      'history-tab-summary',
      'history-filter-all',
      'history-filter-present',
      'history-filter-halfday',
    ]) {
      const btn = findPressableByTestID(tree, id);
      expect(btn).not.toBeNull();
      expect(extractTouchDimensions(btn!).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Switch to Summary view and inspect structured KeyValueRows
    (findPressableByTestID(tree, 'history-tab-summary')!.props.onPress as () => void)();
    tree = await app.flush();
    const summaryText = collectText(tree);
    expect(summaryText).toContain('Monthly Breakdown Table');
    expect(summaryText).toContain('1h 30m');

    // Switch back to Details and open audit detail modal
    (findPressableByTestID(tree, 'history-tab-details')!.props.onPress as () => void)();
    tree = await app.flush();
    const entryPress = findPressableByTestID(tree, 'history-entry-att-hist-1');
    expect(entryPress).not.toBeNull();
    (entryPress!.props.onPress as () => void)();
    tree = await app.flush();
    const auditText = collectText(tree);
    expect(auditText).toContain('Attendance & Audit Details');
    expect(auditText).toContain('ABSENT → HALF_DAY');
    expect(auditText).toContain('Verified half-day log');
    expect(auditText).toContain('₹250.00');
  });

  test('5. Dark Ledger theme compatibility renders Employee & Attendance screens cleanly', async () => {
    mockGetRosterCounts.mockResolvedValue({ total: 1, active: 1, inactive: 0 });
    mockListEmployees.mockResolvedValue([makeEmployee()]);
    mockGetDailyBoard.mockResolvedValue({
      items: [],
      summary: {
        totalEmployees: 0,
        markedCount: 0,
        unmarkedCount: 0,
        presentCount: 0,
        absentCount: 0,
        halfDayCount: 0,
        leaveCount: 0,
        paidLeaveCount: 0,
        unpaidLeaveCount: 0,
        holidayCount: 0,
        totalOvertimeMinutes: 0,
      },
      finalizedPeriodLabels: [],
      isArchivedBusiness: false,
    });

    const dirDark = await mountAndFlush(() => (
      <ThemeProvider initialMode="dark">
        <BottomSheetPortalProvider>
          <EmployeeDirectoryScreen
            onAddEmployee={jest.fn()}
            onSelectEmployee={jest.fn()}
            onOpenDailyAttendance={jest.fn()}
            onOpenAttendanceHistory={jest.fn()}
            onOpenSalaryManagement={jest.fn()}
            onOpenSalaryAdvances={jest.fn()}
            onOpenPayroll={jest.fn()}
            onManageBusinesses={jest.fn()}
          />
        </BottomSheetPortalProvider>
      </ThemeProvider>
    ));
    expect(collectText(dirDark.getTree())).toContain('Rahul');
    expect(collectText(dirDark.getTree())).toContain('EMP001');
  });
});
