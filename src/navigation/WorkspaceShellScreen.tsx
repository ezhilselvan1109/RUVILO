import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import { DashboardScreen } from '@features/dashboard/screens/DashboardScreen';
import { EmployeeDirectoryScreen } from '@features/employees/screens/EmployeeDirectoryScreen';
import { MoneyOverviewScreen } from '@features/income/screens/MoneyOverviewScreen';
import { SettingsHubScreen } from '@features/settings/screens/SettingsHubScreen';
import type { MainTabKey, RootStackParamList } from '@navigation/types';
import {
  BusinessSwitcherModal,
  type BusinessSwitcherItem,
  ContextHeader,
  EmptyState,
  OwnerSwitcherModal,
  type OwnerSwitcherItem,
  ToastBanner,
} from '@shared/components';
import { AppLockScreen } from '@features/settings/screens/AppLockScreen';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'WorkspaceShell'>;

const CANONICAL_TABS: ReadonlyArray<{ key: MainTabKey; label: string; glyph: string }> = [
  { key: 'Home', label: 'Home', glyph: '⌂' },
  { key: 'Money', label: 'Money', glyph: '₹' },
  { key: 'Team', label: 'Team', glyph: '◎' },
  { key: 'Reports', label: 'Reports', glyph: '▤' },
  { key: 'More', label: 'More', glyph: '⋯' },
];

export function WorkspaceShellScreen({
  navigation,
  onWorkspaceReset,
}: Props & { onWorkspaceReset: () => void }) {
  const { tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const isLocked = useSessionStore((s) => s.isLocked);

  const [activeTab, setActiveTab] = useState<MainTabKey>('Home');
  const [showOwnerSheet, setShowOwnerSheet] = useState(false);
  const [showBusinessSheet, setShowBusinessSheet] = useState(false);
  const [pendingSwitchOwnerId, setPendingSwitchOwnerId] = useState<string | null>(null);
  const [owners, setOwners] = useState<OwnerSwitcherItem[]>([]);
  const [businesses, setBusinesses] = useState<BusinessSwitcherItem[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  const refreshSwitcherData = useCallback(async () => {
    const container = getAppContainer();
    const [ownerRows, pinEnabled] = await Promise.all([
      container.ownerUseCases.listOwnersWithCounts(),
      container.securityUseCases.isAppLockEnabled(),
    ]);
    setOwners(
      ownerRows.map((o) => ({
        id: o.id,
        displayName: o.displayName,
        businessCount: o.businessCount,
        isPinProtected: pinEnabled,
      }))
    );

    if (activeOwnerId) {
      const bizRows = await container.businessUseCases.listBusinesses(true);
      setBusinesses(
        bizRows.map((b) => ({
          id: b.id,
          name: b.name,
          currencyCode: b.currencyCode,
          status: b.status,
        }))
      );
    } else {
      setBusinesses([]);
    }
  }, [activeOwnerId]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      setFocusTick((t) => t + 1);
      refreshSwitcherData().catch(() => undefined);
    });
    refreshSwitcherData().catch(() => undefined);
    return unsub;
  }, [navigation, refreshSwitcherData, activeOwnerId, activeBusinessId]);

  const handleOpenOwnerSwitcher = () => {
    refreshSwitcherData().catch(() => undefined);
    setShowOwnerSheet(true);
  };

  const handleOpenBusinessSwitcher = () => {
    refreshSwitcherData().catch(() => undefined);
    setShowBusinessSheet(true);
  };

  const handleSelectOwner = async (item: OwnerSwitcherItem) => {
    try {
      const res = await getAppContainer().ownerUseCases.switchActiveOwner(item.id);
      if (res.status === 'PIN_REQUIRED') {
        setPendingSwitchOwnerId(item.id);
      } else {
        setToastMsg(`Switched owner to ${res.targetOwner.displayName}`);
      }
      await refreshSwitcherData();
    } catch (err) {
      setToastMsg(err instanceof Error ? err.message : 'Unable to switch owner.');
    }
  };

  const handleSelectBusiness = async (item: BusinessSwitcherItem) => {
    try {
      await getAppContainer().businessUseCases.switchActiveBusiness(item.id);
      setToastMsg(`Active business: ${item.name} (${item.currencyCode})`);
    } catch (err) {
      setToastMsg(err instanceof Error ? err.message : 'Unable to switch business.');
    }
  };

  const handlePendingOwnerPinUnlocked = async () => {
    if (!pendingSwitchOwnerId) return;
    const ownerId = pendingSwitchOwnerId;
    setPendingSwitchOwnerId(null);
    const res = await getAppContainer().ownerUseCases.switchActiveOwner(ownerId, {
      pinVerified: true,
    });
    if (res.status === 'SWITCHED') {
      setToastMsg(`Switched owner to ${res.targetOwner.displayName}`);
      await refreshSwitcherData();
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: tokens.colors.background }]}
    >
      <ContextHeader
        onPressOwnerSwitcher={handleOpenOwnerSwitcher}
        onPressBusinessSwitcher={handleOpenBusinessSwitcher}
      />

      {toastMsg ? (
        <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }}>
          <ToastBanner
            visible
            tone="info"
            title="Workspace Updated"
            message={toastMsg}
            durationMs={3000}
            onDismiss={() => setToastMsg(null)}
          />
        </View>
      ) : null}

      <View style={styles.content}>
        {activeTab === 'Home' ? (
          <DashboardScreen
            refreshTrigger={focusTick}
            onOpenOwnerSwitcher={handleOpenOwnerSwitcher}
            onOpenBusinessSwitcher={handleOpenBusinessSwitcher}
            onCreateBusiness={() => navigation.navigate('BusinessForm', { mode: 'create' })}
            onEditActiveBusiness={(id) =>
              navigation.navigate('BusinessForm', { mode: 'edit', businessId: id })
            }
            onOpenSecuritySettings={() => setActiveTab('More')}
            onMarkAttendance={() => navigation.navigate('AttendanceBoard', {})}
            onAddEmployee={() => navigation.navigate('EmployeeProfile', { mode: 'create' })}
            onRecordIncome={() => navigation.navigate('IncomeLedger', { initialOpenAdd: true })}
            onRecordExpense={() => navigation.navigate('ExpenseLedger', { initialOpenAdd: true })}
            onOpenCashDrawer={() => navigation.navigate('CashAdjustment')}
            onOpenAdvances={() =>
              navigation.navigate('SalaryAdvanceLedger', { initialOpenIssue: true })
            }
            onOpenPayroll={() => navigation.navigate('PayrollPeriods', {})}
            onOpenMoneyTab={() => setActiveTab('Money')}
          />
        ) : activeTab === 'Money' ? (
          <MoneyOverviewScreen
            refreshTrigger={focusTick}
            onOpenIncomeLedger={(openAddImmediately) =>
              navigation.navigate('IncomeLedger', { initialOpenAdd: openAddImmediately })
            }
            onSelectIncome={(incomeId) => navigation.navigate('IncomeDetail', { incomeId })}
            onOpenExpenseLedger={(openAddImmediately) =>
              navigation.navigate('ExpenseLedger', { initialOpenAdd: openAddImmediately })
            }
            onSelectExpense={(expenseId) => navigation.navigate('ExpenseDetail', { expenseId })}
            onOpenClosedPeriods={() => navigation.navigate('ClosedPeriods')}
            onOpenCashAdjustments={() => navigation.navigate('CashAdjustment')}
            onManageBusinesses={handleOpenBusinessSwitcher}
          />
        ) : activeTab === 'More' ? (
          <SettingsHubScreen
            onOpenOwnerSwitcher={handleOpenOwnerSwitcher}
            onOpenBusinessSwitcher={handleOpenBusinessSwitcher}
            onEditActiveOwner={() => navigation.navigate('OwnerForm', { mode: 'edit' })}
            onEditActiveBusiness={(id) =>
              navigation.navigate('BusinessForm', { mode: 'edit', businessId: id })
            }
            onWorkspaceReset={onWorkspaceReset}
          />
        ) : activeTab === 'Team' ? (
          <EmployeeDirectoryScreen
            refreshTrigger={focusTick}
            onAddEmployee={() => navigation.navigate('EmployeeProfile', { mode: 'create' })}
            onSelectEmployee={(empId) =>
              navigation.navigate('EmployeeProfile', { mode: 'view', employeeId: empId })
            }
            onOpenDailyAttendance={() => navigation.navigate('AttendanceBoard', {})}
            onOpenAttendanceHistory={() => navigation.navigate('AttendanceHistory', {})}
            onOpenSalaryManagement={() => navigation.navigate('SalaryManagement')}
            onOpenSalaryAdvances={() => navigation.navigate('SalaryAdvanceLedger', {})}
            onOpenPayroll={() => navigation.navigate('PayrollPeriods', {})}
            onManageBusinesses={handleOpenBusinessSwitcher}
          />
        ) : (
          <View style={{ flex: 1, padding: tokens.spacing.md, justifyContent: 'center' }}>
            <EmptyState
              title={`${activeTab} Module`}
              description="Business & Owner Consolidated Reports (`OD-010`) arrive in Wave 4."
              actionLabel="Manage Workspace & Settings"
              onAction={() => setActiveTab('More')}
              secondaryActionLabel="Return to Home"
              onSecondaryAction={() => setActiveTab('Home')}
            />
          </View>
        )}
      </View>

      {/* Canonical 5 Bottom Tabs */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: tokens.colors.surface, borderTopColor: tokens.colors.border },
        ]}
      >
        {CANONICAL_TABS.map((tab) => {
          const selected = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${tab.label} tab`}
              onPress={() => setActiveTab(tab.key)}
              style={[styles.tabItem, { minHeight: tokens.minTouchTargetDp }]}
            >
              <Text
                style={{
                  color: selected ? tokens.colors.primary : tokens.colors.textMuted,
                  fontSize: 16,
                  fontWeight: '700',
                }}
              >
                {tab.glyph}
              </Text>
              <Text
                style={{
                  color: selected ? tokens.colors.primary : tokens.colors.textMuted,
                  fontSize: 11,
                  fontWeight: selected ? '700' : '500',
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <OwnerSwitcherModal
        visible={showOwnerSheet}
        onClose={() => setShowOwnerSheet(false)}
        owners={owners}
        onSelectOwner={handleSelectOwner}
        onCreateOwner={() => navigation.navigate('OwnerForm', { mode: 'create' })}
        onRequirePinChallenge={(ownerId) => setPendingSwitchOwnerId(ownerId)}
      />

      <BusinessSwitcherModal
        visible={showBusinessSheet}
        onClose={() => setShowBusinessSheet(false)}
        businesses={businesses}
        onSelectBusiness={handleSelectBusiness}
        onCreateBusiness={() => navigation.navigate('BusinessForm', { mode: 'create' })}
      />

      <AppLockScreen
        visible={isLocked || pendingSwitchOwnerId !== null}
        onUnlocked={() => {
          if (pendingSwitchOwnerId) {
            handlePendingOwnerPinUnlocked().catch(() => undefined);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { flex: 1 },
  tabBar: {
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 4,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
});
