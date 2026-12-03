import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Logger } from '@core/logging/Logger';
import { useSessionStore } from '@core/session/SessionStore';
import { LoadingScreen } from '@shared/components/LoadingScreen';
import { AppTheme } from '@theme/theme';
import { initializeAppContainer } from '../container';

export function DatabaseProvider({ children }: { children: React.ReactNode }) {
  const dbStatus = useSessionStore((s) => s.dbStatus);
  const lastError = useSessionStore((s) => s.lastError);
  const setDatabaseInitializing = useSessionStore((s) => s.setDatabaseInitializing);
  const setDatabaseReady = useSessionStore((s) => s.setDatabaseReady);
  const setDatabaseError = useSessionStore((s) => s.setDatabaseError);
  const setActiveOwner = useSessionStore((s) => s.setActiveOwner);
  const setActiveBusiness = useSessionStore((s) => s.setActiveBusiness);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setDatabaseInitializing();
      try {
        const container = await initializeAppContainer();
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
  }, [attempt, setActiveBusiness, setActiveOwner, setDatabaseError, setDatabaseInitializing, setDatabaseReady]);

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
