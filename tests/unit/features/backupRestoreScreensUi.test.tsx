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
      const [slot] = nextSlot('id', () => ({ kind: 'id', value: `:br${++idCounter}:` }));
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

const mockShare = jest.fn().mockResolvedValue({ action: 'sharedAction' });
const mockBackAddEventListener = jest.fn(() => ({ remove: jest.fn() }));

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
    BackHandler: { addEventListener: mockBackAddEventListener },
    Share: { share: (...args: unknown[]) => mockShare(...args) },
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

const mockUseFlagSecureScreen = jest.fn();
jest.mock('@infra/security/FlagSecureService', () => ({
  syncFlagSecurePreference: jest.fn().mockResolvedValue(true),
  useFlagSecureScreen: (...args: unknown[]) => mockUseFlagSecureScreen(...args),
}));

const mockGetStatusOverview = jest.fn();
const mockListHistory = jest.fn();
const mockUpdateScheduleSettings = jest.fn();
const mockRunAutomaticBackupCheck = jest.fn();
const mockRunManualBackupExecute = jest.fn();
const mockConnectInteractive = jest.fn();
const mockDisconnect = jest.fn();
const mockGetConnectionDetails = jest.fn();

const mockVaultGetStatus = jest.fn();
const mockVaultConfigureInitial = jest.fn();
const mockVaultRotateCredentials = jest.fn();
const mockVaultRevealRecoveryKey = jest.fn();

const mockListAvailableBackups = jest.fn();
const mockStageAndVerifyBackup = jest.fn();
const mockConfirmAndApplyRestore = jest.fn();
const mockInspectRecoveryBootDiagnostics = jest.fn();

let mockRolledBackOnStartup = false;

const mockContainer = {
  get rolledBackOnStartup() {
    return mockRolledBackOnStartup;
  },
  googleOAuth: {
    getConnectionDetails: mockGetConnectionDetails,
    connectInteractive: mockConnectInteractive,
    disconnect: mockDisconnect,
    getConnectionStatus: jest.fn(async () => 'CONNECTED'),
    isClientConfigured: jest.fn(() => true),
  },
  backupManagement: {
    getStatusOverview: mockGetStatusOverview,
    listHistory: mockListHistory,
    updateScheduleSettings: mockUpdateScheduleSettings,
    runAutomaticBackupCheck: mockRunAutomaticBackupCheck,
    retryBackup: mockRunManualBackupExecute,
  },
  runManualBackup: {
    execute: mockRunManualBackupExecute,
  },
  configureRecoveryCredentials: {
    getStatus: mockVaultGetStatus,
    configureInitial: mockVaultConfigureInitial,
    rotateCredentials: mockVaultRotateCredentials,
    revealRecoveryKeyWithPassphrase: mockVaultRevealRecoveryKey,
  },
  executeDriveRestore: {
    listAvailableBackups: mockListAvailableBackups,
    stageAndVerifyBackup: mockStageAndVerifyBackup,
    confirmAndApplyRestore: mockConfirmAndApplyRestore,
  },
  ownerUseCases: {
    createFirstOwnerAndBusiness: jest.fn(),
  },
  securityUseCases: {
    setupOrChangePin: jest.fn(),
    saveThemeMode: jest.fn(),
  },
};

jest.mock('@app/container', () => ({
  getAppContainer: () => mockContainer,
  inspectRecoveryBootDiagnostics: () => mockInspectRecoveryBootDiagnostics(),
}));

import React from 'react';
import { useSessionStore } from '@core/session/SessionStore';
import { BackupRestoreHubScreen } from '@features/backup/screens/BackupRestoreHubScreen';
import { RecoveryCredentialsScreen } from '@features/backup/screens/RecoveryCredentialsScreen';
import { DriveRestoreFlowScreen } from '@features/restore/screens/DriveRestoreFlowScreen';
import { RestoreRecoveryDiagnosticScreen } from '@features/restore/screens/RestoreRecoveryDiagnosticScreen';
import { OnboardingScreen } from '@features/owner/screens/OnboardingScreen';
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

function findByTestID(nodes: RenderedNode[], id: string): RenderedNode | null {
  for (const node of nodes) {
    if (node.props?.testID === id) return node;
    const hit = findByTestID(node.children, id);
    if (hit) return hit;
  }
  return null;
}

function collectText(nodes: RenderedNode[]): string {
  const parts: string[] = [];
  for (const node of nodes) {
    if (node.type === '#text' && node.props.text !== undefined) {
      parts.push(String(node.props.text));
    }
    parts.push(collectText(node.children));
  }
  return parts.join(' ');
}

describe('W4-F12 UI Tests — SCR-24, SCR-25, SCR-26, SCR-28 & SCR-01 Restore Entry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRolledBackOnStartup = false;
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
  });

  test('1. BackupRestoreHubScreen (SCR-24) renders Violet Light + offline/rollback banners, manual backup, catch-up & history', async () => {
    mockRolledBackOnStartup = true;
    mockGetStatusOverview.mockResolvedValue({
      driveStatus: 'CONNECTED',
      clientIdConfigured: true,
      needsReauthReason: null,
      vault: { configured: true, hasRecoveryKey: true, updatedAtUtc: '2026-12-07T08:00:00.000Z' },
      preferences: {
        autoBackupEnabled: true,
        cadence: 'DAILY',
        wifiOnly: true,
        lastSucceededBackupAtUtc: '2026-12-07T08:00:00.000Z',
        lastSucceededMutationCursorUtc: '2026-12-07T07:55:00.000Z',
        lastAutoAttemptAtUtc: '2026-12-07T08:00:00.000Z',
        lastAutoOutcome: 'DEFERRED_OS',
        lastAutoMessage: 'Deferred by Android battery optimization.',
      },
      schedulerAvailability: 'AVAILABLE',
      schedulerRegistered: true,
      network: { isConnected: false, isInternetReachable: false, connectionType: 'NONE' },
      lastSucceededRun: {
        id: 'run-1',
        triggerType: 'MANUAL',
        driveFileId: 'drive-1',
        archiveName: 'ruvilo_backup_1.rvbak2',
        schemaVersion: 3,
        archiveSizeBytes: 65536,
        sha256Hex: 'a'.repeat(64),
        encryptionSchemeVersion: 2,
        status: 'SUCCEEDED',
        errorCode: null,
        errorSummary: null,
        startedAtUtc: '2026-12-07T08:00:00.000Z',
        completedAtUtc: '2026-12-07T08:00:10.000Z',
      },
      latestRun: null,
      foregroundCatchUpRecommended: true,
    });
    mockListHistory.mockResolvedValue([
      {
        id: 'run-1',
        triggerType: 'MANUAL',
        driveFileId: 'drive-1',
        archiveName: 'ruvilo_backup_1.rvbak2',
        schemaVersion: 3,
        archiveSizeBytes: 65536,
        sha256Hex: 'a'.repeat(64),
        encryptionSchemeVersion: 2,
        status: 'SUCCEEDED',
        errorCode: null,
        errorSummary: null,
        startedAtUtc: '2026-12-07T08:00:00.000Z',
        completedAtUtc: '2026-12-07T08:00:10.000Z',
      },
    ]);

    const onOpenRecoveryCredentials = jest.fn();
    const onOpenDriveRestore = jest.fn();
    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(BottomSheetPortalProvider, {
          children: React.createElement(BackupRestoreHubScreen, {
            onBack: jest.fn(),
            onOpenRecoveryCredentials,
            onOpenDriveRestore,
            onOpenRecoveryDiagnostics: jest.fn(),
          }),
        }),
      })
    );

    const tree = app.getTree();
    const text = collectText(tree);
    expect(text).toContain('Backup & Restore');
    expect(text).toContain('Previous Restore Rolled Back Safely');
    expect(text).toContain('Offline — Local Storage Active');
    expect(text).toContain('drive.appdata');
    expect(text).toContain('64.0 KB');
    expect(text).toContain('Deferred by Android battery optimization');
    expect(findByTestID(tree, 'backup-now-btn')!.props.disabled).toBe(true);
    expect(findByTestID(tree, 'backup-catchup-btn')).toBeTruthy();

    (findByTestID(tree, 'backup-open-restore-row')!.props.onPress as () => void)();
    (findByTestID(tree, 'backup-open-credentials-row')!.props.onPress as () => void)();
    expect(onOpenDriveRestore).toHaveBeenCalledTimes(1);
    expect(onOpenRecoveryCredentials).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  test('2. RecoveryCredentialsScreen (SCR-26) enforces FLAG_SECURE, zero-escrow acknowledgement, and Dark Ledger key generation', async () => {
    mockVaultGetStatus.mockResolvedValue({
      configured: false,
      hasRecoveryKey: false,
      updatedAtUtc: null,
    });
    mockVaultConfigureInitial.mockResolvedValue({
      configured: true,
      hasRecoveryKey: true,
      updatedAtUtc: '2026-12-07T09:00:00.000Z',
      generatedRecoveryKeyDisplay: 'ABCD-EFGH-JKLM-NPQR',
    });

    const onCompleted = jest.fn();
    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(RecoveryCredentialsScreen, {
          onBack: jest.fn(),
          onCompleted,
        }),
      })
    );

    expect(mockUseFlagSecureScreen).toHaveBeenCalledWith('recovery_credentials', true);
    let tree = app.getTree();
    expect(collectText(tree)).toContain('No Escrow — Unrecoverable Loss Warning');

    (findByTestID(tree, 'recovery-passphrase-input')!.props.onChangeText as (t: string) => void)('StrongPass123!');
    (findByTestID(tree, 'recovery-confirm-passphrase-input')!.props.onChangeText as (t: string) => void)('StrongPass123!');
    (findByTestID(tree, 'recovery-loss-ack-checkbox')!.props.onPress as () => void)();
    tree = await app.flush();

    await (findByTestID(tree, 'recovery-save-btn')!.props.onPress as () => Promise<void>)();
    tree = await app.flush();

    expect(mockVaultConfigureInitial).toHaveBeenCalledWith({
      passphrase: 'StrongPass123!',
      enableRecoveryKey: true,
    });
    expect(findByTestID(tree, 'recovery-generated-key-card')).toBeTruthy();
    expect(collectText(tree)).toContain('ABCD-EFGH-JKLM-NPQR');

    (findByTestID(tree, 'recovery-confirm-saved-btn')!.props.onPress as () => void)();
    expect(onCompleted).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  test('3. DriveRestoreFlowScreen (SCR-25) enforces FLAG_SECURE, OD-008 newer local data warning, and atomic restore completion', async () => {
    mockGetConnectionDetails.mockResolvedValue({
      status: 'CONNECTED',
      clientIdConfigured: true,
      scope: 'https://www.googleapis.com/auth/drive.appdata',
      expiresAtUtc: null,
      hasRefreshToken: true,
      needsReauthReason: null,
    });
    mockListAvailableBackups.mockResolvedValue([
      {
        driveFileId: 'drv-99',
        archiveName: 'ruvilo_20261206.rvbak2',
        createdAtUtc: '2026-12-06T12:00:00.000Z',
        lastLocalMutationUtc: '2026-12-06T11:55:00.000Z',
        schemaVersion: 3,
        encryptionSchemeVersion: 2,
        sha256Hex: 'b'.repeat(64),
        sizeBytes: 32768,
      },
    ]);
    mockStageAndVerifyBackup.mockResolvedValue({
      stagingDir: 'staging/1',
      driveFileId: 'drv-99',
      archiveName: 'ruvilo_20261206.rvbak2',
      manifest: {
        formatVersion: 1,
        appVersion: '1.0.0',
        schemaVersion: 3,
        encryptionSchemeVersion: 2,
        createdAtUtc: '2026-12-06T12:00:00.000Z',
        lastLocalMutationUtc: '2026-12-06T11:55:00.000Z',
        snapshotDbFileName: 'ruvilo_snapshot.db',
        snapshotDbSha256Hex: 'c'.repeat(64),
        snapshotDbSizeBytes: 16384,
        snapshotDbKeyHex: null,
        recordCounts: {
          owners: 1,
          businesses: 2,
          employees: 5,
          attendance: 20,
          payrollPeriods: 1,
          incomeTransactions: 12,
          expenseTransactions: 8,
          salaryAdvances: 2,
          cashAdjustments: 1,
          attachments: 3,
        },
        attachments: [],
      },
      extractedDbPath: 'staging/1/ruvilo_snapshot.db',
      attachmentFiles: new Map(),
      localLatestMutationUtc: '2026-12-07T09:00:00.000Z',
      backupTimestampUtc: '2026-12-06T12:00:00.000Z',
      backupIsOlderThanLocal: true,
      cancelAndCleanup: jest.fn(async () => undefined),
    });
    mockConfirmAndApplyRestore.mockResolvedValue({
      status: 'RESTORED',
      manifest: {} as never,
      finalSchemaVersion: 3,
      restoredOwnerCount: 1,
    });

    const onRestoreCompleted = jest.fn();
    const app = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(DriveRestoreFlowScreen, {
          entryPoint: 'settings',
          onBack: jest.fn(),
          onRestoreCompleted,
        }),
      })
    );

    expect(mockUseFlagSecureScreen).toHaveBeenCalledWith('drive_restore', true);
    let tree = app.getTree();
    (findByTestID(tree, 'restore-backup-item-0')!.props.onPress as () => void)();
    tree = await app.flush();

    (findByTestID(tree, 'restore-secret-input')!.props.onChangeText as (t: string) => void)('StrongPass123!');
    tree = await app.flush();

    await (findByTestID(tree, 'restore-verify-stage-btn')!.props.onPress as () => Promise<void>)();
    tree = await app.flush();

    expect(findByTestID(tree, 'restore-newer-local-warning')).toBeTruthy();
    expect(collectText(tree)).toContain('Local Data Is Newer Than This Backup (OD-008)');

    (findByTestID(tree, 'restore-confirm-replace-checkbox')!.props.onPress as () => void)();
    tree = await app.flush();

    await (findByTestID(tree, 'restore-apply-btn')!.props.onPress as () => Promise<void>)();
    tree = await app.flush();

    expect(findByTestID(tree, 'restore-completed-step')).toBeTruthy();
    (findByTestID(tree, 'restore-done-btn')!.props.onPress as () => void)();
    expect(onRestoreCompleted).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  test('4. RestoreRecoveryDiagnosticScreen (SCR-28) & OnboardingScreen (SCR-01) wire redacted diagnostics share & Drive restore entry', async () => {
    mockInspectRecoveryBootDiagnostics.mockResolvedValue({
      hasPendingRestoreMarker: true,
      safetyCopyExists: true,
      safetyDirPath: '/data/user/0/com.ruvilo.app/files/safety',
      startedAtUtc: '2026-12-07T09:10:00.000Z',
      targetArchiveName: 'ruvilo_backup.rvbak2',
    });

    const onRetryInitialization = jest.fn();
    const onOpenDriveRestore = jest.fn();

    const diagApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'dark',
        children: React.createElement(RestoreRecoveryDiagnosticScreen, {
          errorMessage: 'Boot restore rollback occurred with Bearer topsecret123',
          onRetryInitialization,
          onOpenDriveRestore,
        }),
      })
    );

    const diagTree = diagApp.getTree();
    const diagText = collectText(diagTree);
    expect(diagText).toContain('Database Startup Recovery Mode');
    expect(diagText).not.toContain('topsecret123');
    expect(diagText).toContain('Detected');
    await (findByTestID(diagTree, 'recovery-export-diagnostics-btn')!.props.onPress as () => Promise<void>)();
    expect(mockShare).toHaveBeenCalledTimes(1);
    const sharedMsg = String((mockShare.mock.calls[0][0] as { message: string }).message);
    expect(sharedMsg).not.toContain('topsecret123');
    (findByTestID(diagTree, 'recovery-retry-init-btn')!.props.onPress as () => void)();
    expect(onRetryInitialization).toHaveBeenCalledTimes(1);
    diagApp.unmount();

    const onboardingRestore = jest.fn();
    const onboardApp = await mountAndFlush(() =>
      React.createElement(ThemeProvider, {
        initialMode: 'light',
        children: React.createElement(OnboardingScreen, {
          onCompleted: jest.fn(),
          onOpenDriveRestore: onboardingRestore,
        }),
      })
    );
    const onbTree = onboardApp.getTree();
    (findByTestID(onbTree, 'onboarding-restore-drive-btn')!.props.onPress as () => void)();
    expect(onboardingRestore).toHaveBeenCalledTimes(1);
    onboardApp.unmount();
  });
});
