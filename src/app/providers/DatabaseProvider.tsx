import React, { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { TenantIsolationError } from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import { RestoreRecoveryDiagnosticScreen } from '@features/restore/screens/RestoreRecoveryDiagnosticScreen';
import { LoadingScreen } from '@shared/components/LoadingScreen';
import { useAppTheme } from '@theme/theme';
import { getAppContainer, initializeAppContainer } from '../container';

export function DatabaseProvider({ children }: { children: React.ReactNode }) {
  const { setThemeMode } = useAppTheme();
  const dbStatus = useSessionStore((s) => s.dbStatus);
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const lastError = useSessionStore((s) => s.lastError);
  const setDatabaseInitializing = useSessionStore((s) => s.setDatabaseInitializing);
  const setDatabaseReady = useSessionStore((s) => s.setDatabaseReady);
  const setDatabaseError = useSessionStore((s) => s.setDatabaseError);
  const setActiveOwner = useSessionStore((s) => s.setActiveOwner);
  const setActiveBusiness = useSessionStore((s) => s.setActiveBusiness);
  const setLocked = useSessionStore((s) => s.setLocked);
  const setLastBackgroundAtMs = useSessionStore((s) => s.setLastBackgroundAtMs);
  const [attempt, setAttempt] = useState(0);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setDatabaseInitializing();
      try {
        const container = await initializeAppContainer();
        if (
          typeof __DEV__ !== 'undefined' &&
          __DEV__ &&
          (!useSessionStore.getState().activeOwnerId || !useSessionStore.getState().activeBusinessId)
        ) {
          let blockedInitialEmptyScope = false;
          try {
            await container.getDashboardSnapshot.execute();
          } catch (probeErr) {
            blockedInitialEmptyScope = probeErr instanceof TenantIsolationError;
          }
          if (!cancelled) {
            Logger.info('F2T03RuntimeCheck', 'Pre-session SessionGuard gate checked', {
              blockedInitialEmptyScope,
            });
          }
        }

        const prefs = await container.securityUseCases.loadPreferences();
        if (!cancelled) {
          setThemeMode(prefs.themeMode);
        }

        const pinEnabled = await container.securityUseCases.isAppLockEnabled();
        if (pinEnabled && !cancelled) {
          setLocked(true);
        }

        const owners = await container.ownerRepo.listActiveOwners();
        if (owners.length > 0) {
          const primaryOwner = owners[0];
          setActiveOwner(primaryOwner.id, primaryOwner.displayName);
          const businesses = await container.businessRepo.listActiveByOwner(primaryOwner.id);
          if (businesses.length > 0) {
            setActiveBusiness(
              businesses[0].id,
              businesses[0].name,
              businesses[0].currencyCode
            );
          }
        }
        if (!cancelled) {
          setDatabaseReady(container.schemaVersion, container.sqlCipherVersion);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        Logger.error('DatabaseProvider', 'Database initialization failed', err);
        if (!cancelled) {
          setDatabaseError(msg);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    attempt,
    setActiveBusiness,
    setActiveOwner,
    setDatabaseError,
    setDatabaseInitializing,
    setDatabaseReady,
    setLocked,
    setThemeMode,
  ]);

  useEffect(() => {
    if (dbStatus !== 'READY') return;
    if (typeof __DEV__ === 'undefined' || !__DEV__) return;

    let cancelled = false;
    (async () => {
      const container = getAppContainer();
      if (!activeOwnerId || !activeBusinessId) {
        let missingScopeBlocked = false;
        try {
          await container.getDashboardSnapshot.execute();
        } catch (err) {
          missingScopeBlocked = err instanceof TenantIsolationError;
        }
        if (!cancelled) {
          Logger.info('F2T03RuntimeCheck', 'Session scope transition verified (no active business)', {
            hasActiveOwner: Boolean(activeOwnerId),
            hasActiveBusiness: Boolean(activeBusinessId),
            missingScopeBlocked,
          });
        }
        return;
      }

      let crossOwnerBlocked = false;
      try {
        await container.getDashboardSnapshot.execute({
          requestedScope: { ownerId: 'cross-owner-probe', businessId: activeBusinessId },
        });
      } catch (err) {
        crossOwnerBlocked = err instanceof TenantIsolationError;
      }

      if (!cancelled) {
        Logger.info('F2T03RuntimeCheck', 'Active workspace SessionGuard boundary verified', {
          crossOwnerBlocked,
        });
      }
    })().catch((err) => {
      if (!cancelled) {
        Logger.error('F2T03RuntimeCheck', 'Dashboard runtime verification failed', err);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [dbStatus, activeOwnerId, activeBusinessId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (useSessionStore.getState().dbStatus !== 'READY') return;

      if (nextState === 'background' || nextState === 'inactive') {
        setLastBackgroundAtMs(Date.now());
      } else if (nextState === 'active' && prev !== 'active') {
        getAppContainer()
          .securityUseCases.handleForegroundResume()
          .catch((err) => Logger.error('DatabaseProvider', 'Foreground relock check failed', err));
      }
    });
    return () => subscription.remove();
  }, [setLastBackgroundAtMs]);

  if (dbStatus === 'UNINITIALIZED' || dbStatus === 'INITIALIZING') {
    return <LoadingScreen message="Unlocking encrypted SQLCipher database..." />;
  }

  if (dbStatus === 'ERROR') {
    return (
      <RestoreRecoveryDiagnosticScreen
        errorMessage={lastError ?? 'Unknown storage error.'}
        onRetryInitialization={() => setAttempt((n) => n + 1)}
      />
    );
  }

  return <>{children}</>;
}
