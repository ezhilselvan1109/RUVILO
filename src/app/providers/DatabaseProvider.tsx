import React, { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { TenantIsolationError } from '@core/errors/AppError';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import { LoadingScreen } from '@shared/components/LoadingScreen';
import { AppTheme, useAppTheme } from '@theme/theme';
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
        let blockedInitialEmptyScope = false;
        try {
          await container.getDashboardSnapshot.execute();
        } catch (probeErr) {
          blockedInitialEmptyScope = probeErr instanceof TenantIsolationError;
        }
        Logger.info('F2T03RuntimeCheck', 'Pre-session SessionGuard gate checked', {
          blockedInitialEmptyScope,
        });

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

      const startMs = Date.now();
      const snapshot = await container.getDashboardSnapshot.execute({
        requestedScope: { ownerId: activeOwnerId, businessId: activeBusinessId },
      });
      const elapsedMs = Date.now() - startMs;

      if (!cancelled) {
        Logger.info('F2T03RuntimeCheck', 'Dashboard snapshot loaded cleanly on Android runtime', {
          activeOwnerId,
          activeBusinessId,
          crossOwnerBlocked,
          elapsedMs,
          activeEmployeeCount: snapshot.attendance.activeEmployeeCount,
          physicalCashBalancePaise: snapshot.todaySummary.physicalCashBalancePaise,
          monthIncomePaise: snapshot.monthSummary.finRec.totalActiveIncomePaise,
          payableSalariesPaise: snapshot.monthSummary.finRec.payableSalariesPaise,
          openAdvanceCount: snapshot.openAdvances.openAdvanceCount,
          recentCount: snapshot.recentActivities.length,
          hasEmptyBusinessData: snapshot.hasEmptyBusinessData,
          isArchivedBusiness: snapshot.isArchivedBusiness,
        });
      }
    })().catch((err) => {
      Logger.error('F2T03RuntimeCheck', 'Dashboard runtime verification failed', err);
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
      <View style={styles.errorContainer}>
        <Text style={styles.title}>Database Initialization Failed</Text>
        <Text style={styles.detail}>{lastError ?? 'Unknown storage error.'}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.retryBtn}
          onPress={() => setAttempt((n) => n + 1)}
        >
          <Text style={styles.retryText}>Retry Initialization</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    backgroundColor: AppTheme.colors.background,
    padding: AppTheme.spacing.lg,
    justifyContent: 'center',
  },
  title: { color: AppTheme.colors.error, fontSize: 18, fontWeight: '700', marginBottom: 8 },
  detail: { color: AppTheme.colors.textSecondary, fontSize: 14, marginBottom: 20 },
  retryBtn: {
    minHeight: AppTheme.minTouchTargetDp,
    backgroundColor: AppTheme.colors.primary,
    borderRadius: AppTheme.radius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryText: { color: AppTheme.colors.primaryText, fontWeight: '600' },
});
