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
        instance.hooks[index] = { kind: 'id', value: `:red005-${idCounter}:` };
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
const mockBackExitApp = jest.fn();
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
      exitApp: mockBackExitApp,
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

const mockUseFlagSecureScreen = jest.fn();
const mockSyncFlagSecurePreference = jest.fn(async () => true);

jest.mock('@infra/security/FlagSecureService', () => ({
  syncFlagSecurePreference: () => mockSyncFlagSecurePreference(),
  useFlagSecureScreen: (...args: unknown[]) => mockUseFlagSecureScreen(...args),
}));

const mockCreateOwner = jest.fn();
const mockGetActiveOwner = jest.fn();
const mockUpdateActiveOwner = jest.fn();
const mockCreateBusiness = jest.fn();
const mockUpdateBusiness = jest.fn();
const mockGetBusinessForActiveOwner = jest.fn();
const mockInspectHistory = jest.fn();
const mockArchiveBusiness = jest.fn();
const mockDeleteEmptyBusiness = jest.fn();
const mockSetupOrChangePin = jest.fn();
const mockGetLockoutState = jest.fn();
const mockLoadPreferences = jest.fn();
const mockGetBiometricCapability = jest.fn();
const mockVerifyPin = jest.fn();
const mockAttemptBiometricUnlock = jest.fn();

jest.mock('@app/container', () => ({
  getAppContainer: () => ({
    ownerUseCases: {
      createOwner: (...args: unknown[]) => mockCreateOwner(...args),
      getActiveOwner: (...args: unknown[]) => mockGetActiveOwner(...args),
      updateActiveOwner: (...args: unknown[]) => mockUpdateActiveOwner(...args),
    },
    businessUseCases: {
      createBusiness: (...args: unknown[]) => mockCreateBusiness(...args),
      updateBusiness: (...args: unknown[]) => mockUpdateBusiness(...args),
      getBusinessForActiveOwner: (...args: unknown[]) => mockGetBusinessForActiveOwner(...args),
      inspectHistory: (...args: unknown[]) => mockInspectHistory(...args),
      archiveBusiness: (...args: unknown[]) => mockArchiveBusiness(...args),
      deleteEmptyBusiness: (...args: unknown[]) => mockDeleteEmptyBusiness(...args),
    },
    securityUseCases: {
      setupOrChangePin: (...args: unknown[]) => mockSetupOrChangePin(...args),
      getLockoutState: (...args: unknown[]) => mockGetLockoutState(...args),
      loadPreferences: (...args: unknown[]) => mockLoadPreferences(...args),
      getBiometricCapability: (...args: unknown[]) => mockGetBiometricCapability(...args),
      verifyPin: (...args: unknown[]) => mockVerifyPin(...args),
      attemptBiometricUnlock: (...args: unknown[]) => mockAttemptBiometricUnlock(...args),
    },
  }),
}));

import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSessionStore } from '@core/session/SessionStore';
import { BusinessFormScreen } from '@features/business/screens/BusinessFormScreen';
import { OnboardingScreen } from '@features/owner/screens/OnboardingScreen';
import { OwnerFormScreen } from '@features/owner/screens/OwnerFormScreen';
import { AppLockScreen } from '@features/settings/screens/AppLockScreen';
import type { RootStackParamList } from '@navigation/types';
import { BottomSheetPortalProvider } from '@shared/components/BottomSheetModal';
import { DarkLedgerTokens, ThemeProvider } from '@theme/theme';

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

function makeStackNav<K extends keyof RootStackParamList>() {
  const goBack = jest.fn();
  const addListener = jest.fn(() => () => undefined);
  return {
    goBack,
    navigation: {
      goBack,
      addListener,
    } as unknown as NativeStackScreenProps<RootStackParamList, K>['navigation'],
  };
}

describe('RED-005 Onboarding, Owner/Business Forms & App Lock Presentation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAllInstances();
    useSessionStore.getState().resetSessionState();
    useSessionStore.getState().setDatabaseReady(3, '4.7.0 community');

    mockCreateOwner.mockResolvedValue({ id: 'o1', displayName: 'Arjun Sharma' });
    mockGetActiveOwner.mockResolvedValue({
      id: 'o1',
      displayName: 'Arjun Sharma',
      phone: '+91 98765 43210',
      email: 'arjun@example.com',
    });
    mockUpdateActiveOwner.mockResolvedValue({ id: 'o1', displayName: 'Arjun Updated' });
    mockCreateBusiness.mockResolvedValue({
      id: 'b1',
      name: 'Arjun Mart',
      businessType: 'Retail Shop',
      currencyCode: 'INR',
      status: 'ACTIVE',
    });
    mockUpdateBusiness.mockResolvedValue({ id: 'b1', name: 'Arjun Mart' });
    mockGetBusinessForActiveOwner.mockResolvedValue({
      id: 'b1',
      name: 'Arjun Mart',
      businessType: 'Retail Shop',
      currencyCode: 'INR',
      phone: null,
      address: null,
      status: 'ACTIVE',
    });
    mockInspectHistory.mockResolvedValue({ hasHistory: false, totalChildRecords: 0 });
    mockArchiveBusiness.mockResolvedValue(undefined);
    mockDeleteEmptyBusiness.mockResolvedValue(undefined);
    mockSetupOrChangePin.mockResolvedValue(undefined);
    mockGetLockoutState.mockResolvedValue({ consecutiveFailures: 0, remainingLockoutMs: 0 });
    mockLoadPreferences.mockResolvedValue({
      themeMode: 'light',
      security: { biometricEnabled: true, autoLockTimeoutSec: 0, flagSecureEnabled: true },
    });
    mockGetBiometricCapability.mockResolvedValue({ available: true });
    mockVerifyPin.mockResolvedValue({ valid: true, remainingLockoutMs: 0, consecutiveFailures: 0 });
    mockAttemptBiometricUnlock.mockResolvedValue({ unlocked: true });
  });

  it('guides OnboardingScreen cleanly from Welcome -> Owner -> Business without cartoon avatars or fake login', async () => {
    const onCompleted = jest.fn();
    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(OnboardingScreen, { onCompleted }),
        }),
      })
    );

    const welcomeTexts = collectText(app.getTree());
    expect(welcomeTexts).toContain('RUVILO');
    expect(welcomeTexts).toContain('Offline Business Management');
    expect(welcomeTexts).not.toContain('I Already Have an Account');
    expect(findByType(app.getTree(), 'Image')).toHaveLength(0);

    // Advance Welcome -> Owner step
    (
      findNodes(app.getTree(), (n) => n.props.testID === 'onboarding-get-started-btn')[0].props
        .onPress as () => void
    )();
    let ownerTree = await app.flush();
    expect(collectText(ownerTree)).toContain('Create Owner Profile');
    expect(findByType(ownerTree, 'LinearGradient').length).toBeGreaterThanOrEqual(1);

    // Validation blocks empty owner name
    (
      findNodes(ownerTree, (n) => n.props.testID === 'onboarding-next-business-btn')[0].props
        .onPress as () => void
    )();
    ownerTree = await app.flush();
    expect(collectText(ownerTree)).toContain('Owner display name is required.');

    // Fill owner name + enable PIN -> mismatch error check -> fix confirmation -> advance to Business
    (
      findNodes(ownerTree, (n) => n.props.testID === 'onboarding-owner-name-input')[0].props
        .onChangeText as (t: string) => void
    )('Arjun Sharma');
    (
      findNodes(ownerTree, (n) => n.type === 'Pressable' && n.props.accessibilityRole === 'switch')[0]
        .props.onPress as () => void
    )();
    ownerTree = await app.flush();
    (
      findNodes(ownerTree, (n) => n.props.testID === 'onboarding-pin-input')[0].props
        .onChangeText as (t: string) => void
    )('1234');
    (
      findNodes(ownerTree, (n) => n.props.testID === 'onboarding-confirm-pin-input')[0].props
        .onChangeText as (t: string) => void
    )('9999');
    ownerTree = await app.flush();

    (
      findNodes(ownerTree, (n) => n.props.testID === 'onboarding-next-business-btn')[0].props
        .onPress as () => void
    )();
    ownerTree = await app.flush();
    expect(collectText(ownerTree)).toContain('App Lock PIN and confirmation PIN do not match.');

    (
      findNodes(ownerTree, (n) => n.props.testID === 'onboarding-confirm-pin-input')[0].props
        .onChangeText as (t: string) => void
    )('1234');
    ownerTree = await app.flush();
    (
      findNodes(ownerTree, (n) => n.props.testID === 'onboarding-next-business-btn')[0].props
        .onPress as () => void
    )();
    let bizTree = await app.flush();
    expect(collectText(bizTree)).toContain('Add Your Business');

    // Empty business name shows error
    (
      findNodes(bizTree, (n) => n.props.testID === 'onboarding-create-workspace-btn')[0].props
        .onPress as () => void
    )();
    bizTree = await app.flush();
    expect(collectText(bizTree)).toContain('First business name is required.');

    // Submit complete workspace -> creates owner, business, PIN, and completes onboarding
    (
      findNodes(bizTree, (n) => n.props.testID === 'onboarding-business-name-input')[0].props
        .onChangeText as (t: string) => void
    )('Arjun Mart');
    bizTree = await app.flush();
    (
      findNodes(bizTree, (n) => n.props.testID === 'onboarding-create-workspace-btn')[0].props
        .onPress as () => void
    )();
    await flushMicrotasks();

    expect(mockCreateOwner).toHaveBeenCalledWith({
      displayName: 'Arjun Sharma',
      phone: null,
      email: null,
      activateImmediately: true,
    });
    expect(mockCreateBusiness).toHaveBeenCalledWith({
      name: 'Arjun Mart',
      businessType: 'Retail Shop',
      currencyCode: 'INR',
      phone: null,
      address: null,
      activateImmediately: true,
    });
    expect(mockSetupOrChangePin).toHaveBeenCalledWith('1234');
    expect(onCompleted).toHaveBeenCalledTimes(1);
    app.unmount();
  });

  it('renders OwnerFormScreen and BusinessFormScreen with GradientHeader, PageSurface, OD-001/OD-010 guards', async () => {
    // 1. OwnerFormScreen create mode
    const ownerNav = makeStackNav<'OwnerForm'>();
    const ownerApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(OwnerFormScreen, {
          navigation: ownerNav.navigation,
          route: { key: 'OwnerForm-1', name: 'OwnerForm', params: { mode: 'create' } },
        }),
      })
    );
    expect(collectText(ownerApp.getTree())).toContain('New Owner Profile');
    expect(collectText(ownerApp.getTree())).toContain('Strict Owner Isolation');
    expect(findByType(ownerApp.getTree(), 'LinearGradient').length).toBeGreaterThanOrEqual(1);
    ownerApp.unmount();

    // 2. BusinessFormScreen archived read-only mode (OD-001)
    mockGetBusinessForActiveOwner.mockResolvedValueOnce({
      id: 'b2',
      name: 'Legacy Outlet',
      businessType: 'Retail Shop',
      currencyCode: 'INR',
      phone: null,
      address: null,
      status: 'ARCHIVED',
    });
    mockInspectHistory.mockResolvedValueOnce({ hasHistory: true, totalChildRecords: 42 });

    const bizNav = makeStackNav<'BusinessForm'>();
    const bizApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(BusinessFormScreen, {
            navigation: bizNav.navigation,
            route: {
              key: 'BusinessForm-1',
              name: 'BusinessForm',
              params: { mode: 'edit', businessId: 'b2' },
            },
          }),
        }),
      })
    );
    const bizTexts = collectText(bizApp.getTree());
    expect(bizTexts).toContain('Archived Business');
    expect(bizTexts).toContain('Read-Only Archived Business (OD-001)');
    expect(bizTexts.join('')).toContain(
      'Currency locked because 42 historical records exist (OD-010).'
    );
    expect(bizTexts).not.toContain('Save Business Changes');
    expect(bizTexts).not.toContain('Delete Empty Business');
    bizApp.unmount();
  });

  it('preserves AppLockScreen PIN, biometrics, lockout countdown, FLAG_SECURE, and Dark Ledger parity', async () => {
    const onUnlocked = jest.fn();
    useSessionStore.getState().setActiveOwner('o1', 'Arjun Sharma');

    const lockApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(AppLockScreen, {
          visible: true,
          onUnlocked,
          testID: 'red005-app-lock',
        }),
      })
    );

    const tree = lockApp.getTree();
    expect(mockUseFlagSecureScreen).toHaveBeenCalledWith('app-lock', true);
    expect(mockKeyboardDismiss).toHaveBeenCalled();
    expect(collectText(tree)).toContain('RUVILO Locked');
    expect(collectText(tree)).toContain('Active Owner: Arjun Sharma');
    expect(collectText(tree)).toContain('Use Biometrics');

    const rootView = findNodes(tree, (n) => n.props.testID === 'red005-app-lock')[0];
    expect(flattenStyle(rootView.props.style).backgroundColor).toBe(DarkLedgerTokens.colors.background);

    // Keypad buttons meet >= 48 dp target rule
    const keypadBtns = findNodes(
      tree,
      (n) =>
        n.type === 'Pressable' &&
        (String(n.props.accessibilityLabel).startsWith('Digit ') ||
          n.props.accessibilityLabel === 'Delete digit' ||
          n.props.accessibilityLabel === 'Unlock with biometrics')
    );
    expect(keypadBtns).toHaveLength(12);
    for (const keyBtn of keypadBtns) {
      expect(flattenStyle(keyBtn.props.style).minHeight).toBeGreaterThanOrEqual(48);
    }

    // Trigger biometrics button cleanly
    const bioBtn = findNodes(
      tree,
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Use Biometrics'
    )[0];
    (bioBtn.props.onPress as () => void)();
    await flushMicrotasks();
    expect(mockAttemptBiometricUnlock).toHaveBeenCalledTimes(1);
    expect(onUnlocked).toHaveBeenCalledTimes(1);

    // Wrong PIN surfaces verification error cleanly
    mockVerifyPin.mockResolvedValueOnce({
      valid: false,
      remainingLockoutMs: 0,
      consecutiveFailures: 2,
      error: 'Incorrect PIN (2/5 attempts).',
    });
    const digits = findNodes(
      tree,
      (n) => n.type === 'Pressable' && String(n.props.accessibilityLabel).startsWith('Digit ')
    );
    (digits[0].props.onPress as () => void)();
    (digits[1].props.onPress as () => void)();
    (digits[2].props.onPress as () => void)();
    (digits[3].props.onPress as () => void)();
    const readyTree = await lockApp.flush();
    (
      findNodes(
        readyTree,
        (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Unlock Workspace'
      )[0].props.onPress as () => void
    )();
    await flushMicrotasks();
    const errTree = await lockApp.flush();
    expect(collectText(errTree)).toContain('Incorrect PIN (2/5 attempts).');

    // Hardware Back under global lock calls BackHandler.exitApp()
    expect(mockBackListeners[mockBackListeners.length - 1]()).toBe(true);
    expect(mockBackExitApp).toHaveBeenCalledTimes(1);
    lockApp.unmount();

    // Active lockout disables keypad & shows lockout countdown banner
    mockGetLockoutState.mockResolvedValueOnce({
      consecutiveFailures: 5,
      remainingLockoutMs: 30_000,
    });
    const lockedOutApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(AppLockScreen, {
          visible: true,
          onUnlocked: jest.fn(),
        }),
      })
    );
    const lockedOutTexts = collectText(lockedOutApp.getTree());
    expect(lockedOutTexts).toContain('PIN Locked Temporarily');
    expect(lockedOutTexts.join('')).toContain('Retry in 30s.');
    const lockedDigit1 = findNodes(
      lockedOutApp.getTree(),
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Digit 1'
    )[0];
    expect(lockedDigit1.props.disabled).toBe(true);
    lockedOutApp.unmount();
  });
});
