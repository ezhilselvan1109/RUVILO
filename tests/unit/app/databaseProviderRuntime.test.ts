const capturedEffects: Array<() => void | (() => void)> = [];

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === 'function' ? (initial as () => T)() : initial,
      jest.fn(),
    ],
    useRef: <T>(initial: T) => ({ current: initial }),
    useEffect: (effect: () => void | (() => void)) => {
      capturedEffects.push(effect);
    },
  };
});

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  StyleSheet: {
    create: <T>(styles: T): T => styles,
  },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

const mockSetThemeMode = jest.fn();
const mockThemeObject = {
  colors: {
    background: '#ffffff',
    error: '#dc2626',
    textPrimary: '#111111',
    textSecondary: '#666666',
    primary: '#1e3a8a',
    primaryText: '#ffffff',
    textOnPrimary: '#ffffff',
  },
  spacing: {
    lg: 24,
  },
  radius: {
    md: 8,
  },
  minTouchTargetDp: 48,
};

jest.mock('@theme/theme', () => ({
  AppTheme: mockThemeObject,
  useAppTheme: () => ({
    setThemeMode: mockSetThemeMode,
    theme: mockThemeObject,
  }),
}));

jest.mock('@shared/components/LoadingScreen', () => ({
  LoadingScreen: 'LoadingScreen',
}));

jest.mock('@features/restore/screens/RestoreRecoveryDiagnosticScreen', () => ({
  RestoreRecoveryDiagnosticScreen: 'RestoreRecoveryDiagnosticScreen',
}));

const mockSessionState = {
  dbStatus: 'UNINITIALIZED' as 'UNINITIALIZED' | 'INITIALIZING' | 'READY' | 'ERROR',
  activeOwnerId: null as string | null,
  activeBusinessId: null as string | null,
  lastError: null as string | null,
  setDatabaseInitializing: jest.fn(),
  setDatabaseReady: jest.fn(),
  setDatabaseError: jest.fn(),
  setActiveOwner: jest.fn(),
  setActiveBusiness: jest.fn(),
  setLocked: jest.fn(),
  setLastBackgroundAtMs: jest.fn(),
};

jest.mock('@core/session/SessionStore', () => ({
  useSessionStore: Object.assign(
    <T>(selector: (state: typeof mockSessionState) => T): T => selector(mockSessionState),
    {
      getState: () => mockSessionState,
    }
  ),
}));

const mockGetDashboardSnapshotExecute = jest.fn();
const mockInitializeAppContainer = jest.fn();
const mockGetAppContainer = jest.fn();

jest.mock('@app/container', () => ({
  initializeAppContainer: () => mockInitializeAppContainer(),
  getAppContainer: () => mockGetAppContainer(),
}));

import { TenantIsolationError } from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import { DatabaseProvider } from '@app/providers/DatabaseProvider';

function setGlobalDevFlag(value: boolean | undefined): void {
  Object.defineProperty(globalThis, '__DEV__', {
    value,
    writable: true,
    configurable: true,
  });
}

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('DatabaseProvider Runtime Diagnostics & Release Hygiene', () => {
  const globalRecord = globalThis as Record<string, unknown>;
  const originalDev = globalRecord.__DEV__ as boolean | undefined;

  beforeEach(() => {
    capturedEffects.length = 0;
    jest.clearAllMocks();

    mockSessionState.dbStatus = 'UNINITIALIZED';
    mockSessionState.activeOwnerId = null;
    mockSessionState.activeBusinessId = null;
    mockSessionState.lastError = null;

    const fakeContainer = {
      schemaVersion: 9,
      sqlCipherVersion: '4.7.0 community',
      getDashboardSnapshot: {
        execute: mockGetDashboardSnapshotExecute,
      },
      securityUseCases: {
        loadPreferences: jest.fn(async () => ({ themeMode: 'light' })),
        isAppLockEnabled: jest.fn(async () => false),
      },
      ownerRepo: {
        listActiveOwners: jest.fn(async () => [{ id: 'own-secret-1', displayName: 'Owner One' }]),
      },
      businessRepo: {
        listActiveByOwner: jest.fn(async () => [
          { id: 'biz-secret-1', name: 'Biz One', currencyCode: 'INR' },
        ]),
      },
    };

    mockInitializeAppContainer.mockResolvedValue(fakeContainer);
    mockGetAppContainer.mockReturnValue(fakeContainer);
    mockGetDashboardSnapshotExecute.mockImplementation(
      async (input?: { requestedScope?: { ownerId: string; businessId: string } }) => {
        if (!mockSessionState.activeOwnerId || !mockSessionState.activeBusinessId) {
          throw new TenantIsolationError('Missing active tenant scope');
        }
        if (
          input?.requestedScope &&
          input.requestedScope.ownerId !== mockSessionState.activeOwnerId
        ) {
          throw new TenantIsolationError('Cross-owner probe rejected');
        }
        return {
          attendance: { activeEmployeeCount: 5 },
          todaySummary: { physicalCashBalancePaise: 999900 },
          monthSummary: {
            finRec: {
              totalActiveIncomePaise: 888800,
              payableSalariesPaise: 444400,
            },
          },
          openAdvances: { openAdvanceCount: 2 },
          recentActivities: [],
          hasEmptyBusinessData: false,
          isArchivedBusiness: false,
        };
      }
    );
  });

  afterAll(() => {
    setGlobalDevFlag(originalDev);
  });

  test('Release mode (__DEV__ = false) runs zero F2T03RuntimeCheck probes or dashboard snapshot queries', async () => {
    setGlobalDevFlag(false);
    const infoSpy = jest.spyOn(Logger, 'info').mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);

    DatabaseProvider({ children: null });
    expect(capturedEffects.length).toBeGreaterThanOrEqual(2);

    // Trigger startup initialization effect
    capturedEffects[0]();
    await flushMicrotasks();

    // Simulate READY session with active owner & business and re-render to capture fresh READY closure
    mockSessionState.dbStatus = 'READY';
    mockSessionState.activeOwnerId = 'own-secret-1';
    mockSessionState.activeBusinessId = 'biz-secret-1';
    capturedEffects.length = 0;
    DatabaseProvider({ children: null });
    capturedEffects[1]();
    await flushMicrotasks();

    expect(mockInitializeAppContainer).toHaveBeenCalledTimes(1);
    expect(mockSessionState.setDatabaseReady).toHaveBeenCalledWith(9, '4.7.0 community');
    expect(mockGetDashboardSnapshotExecute).not.toHaveBeenCalled();

    const runtimeCheckLogs = infoSpy.mock.calls.filter(([scope]) => scope === 'F2T03RuntimeCheck');
    expect(runtimeCheckLogs).toHaveLength(0);
    expect(errorSpy).not.toHaveBeenCalled();

    infoSpy.mockRestore();
    errorSpy.mockRestore();
  });

  test('Dev mode (__DEV__ = true) verifies only zero-SQL SessionGuard boundaries and never runs authorized snapshot queries or logs tenant/financial fields', async () => {
    setGlobalDevFlag(true);
    const infoSpy = jest.spyOn(Logger, 'info').mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(Logger, 'error').mockImplementation(() => undefined);

    // 1. Startup pre-session probe
    DatabaseProvider({ children: null });
    capturedEffects[0]();
    await flushMicrotasks();

    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(1);
    expect(mockGetDashboardSnapshotExecute).toHaveBeenNthCalledWith(1);

    // 2. READY with missing business scope
    mockSessionState.dbStatus = 'READY';
    mockSessionState.activeOwnerId = 'own-secret-1';
    mockSessionState.activeBusinessId = null;
    capturedEffects.length = 0;
    DatabaseProvider({ children: null });
    capturedEffects[1]();
    await flushMicrotasks();

    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(2);

    // 3. READY with active owner + active business -> ONLY cross-owner-probe, NEVER authorized snapshot
    mockSessionState.activeBusinessId = 'biz-secret-1';
    capturedEffects.length = 0;
    DatabaseProvider({ children: null });
    capturedEffects[1]();
    await flushMicrotasks();

    expect(mockGetDashboardSnapshotExecute).toHaveBeenCalledTimes(3);
    expect(mockGetDashboardSnapshotExecute).toHaveBeenNthCalledWith(3, {
      requestedScope: {
        ownerId: 'cross-owner-probe',
        businessId: 'biz-secret-1',
      },
    });

    const runtimeCheckCalls = infoSpy.mock.calls.filter(([scope]) => scope === 'F2T03RuntimeCheck');
    expect(runtimeCheckCalls).toHaveLength(3);
    expect(runtimeCheckCalls[0][2]).toEqual({ blockedInitialEmptyScope: true });
    expect(runtimeCheckCalls[1][2]).toEqual({
      hasActiveOwner: true,
      hasActiveBusiness: false,
      missingScopeBlocked: true,
    });
    expect(runtimeCheckCalls[2][2]).toEqual({ crossOwnerBlocked: true });

    const serializedLogs = JSON.stringify(infoSpy.mock.calls);
    expect(serializedLogs).not.toContain('own-secret-1');
    expect(serializedLogs).not.toContain('biz-secret-1');
    expect(serializedLogs).not.toContain('physicalCashBalancePaise');
    expect(serializedLogs).not.toContain('monthIncomePaise');
    expect(serializedLogs).not.toContain('totalActiveIncomePaise');
    expect(serializedLogs).not.toContain('payableSalariesPaise');
    expect(serializedLogs).not.toContain('999900');
    expect(serializedLogs).not.toContain('888800');
    expect(serializedLogs).not.toContain('444400');
    expect(errorSpy).not.toHaveBeenCalled();

    infoSpy.mockRestore();
    errorSpy.mockRestore();
  });

  test('Dev mode effect cleanup cancels deferred F2T03RuntimeCheck logging after unmount', async () => {
    setGlobalDevFlag(true);
    const infoSpy = jest.spyOn(Logger, 'info').mockImplementation(() => undefined);

    let rejectCrossOwnerProbe!: (reason: unknown) => void;
    mockGetDashboardSnapshotExecute.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectCrossOwnerProbe = reject;
        })
    );

    mockSessionState.dbStatus = 'READY';
    mockSessionState.activeOwnerId = 'own-secret-1';
    mockSessionState.activeBusinessId = 'biz-secret-1';

    DatabaseProvider({ children: null });
    const cleanup = capturedEffects[1]();
    expect(typeof cleanup).toBe('function');
    if (typeof cleanup === 'function') {
      cleanup();
    }

    rejectCrossOwnerProbe(new TenantIsolationError('Cross-owner probe rejected'));
    await flushMicrotasks();

    const runtimeCheckCalls = infoSpy.mock.calls.filter(([scope]) => scope === 'F2T03RuntimeCheck');
    expect(runtimeCheckCalls).toHaveLength(0);

    infoSpy.mockRestore();
  });
});
