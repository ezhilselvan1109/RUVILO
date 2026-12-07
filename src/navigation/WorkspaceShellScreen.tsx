import { useCallback, useEffect, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import { DashboardScreen } from '@features/dashboard/screens/DashboardScreen';
import { EmployeeDirectoryScreen } from '@features/employees/screens/EmployeeDirectoryScreen';
import { MoneyOverviewScreen } from '@features/income/screens/MoneyOverviewScreen';
import { BusinessReportsScreen } from '@features/reports/screens/BusinessReportsScreen';
import { ConsolidatedReportsScreen } from '@features/reports/screens/ConsolidatedReportsScreen';
import { AppLockScreen } from '@features/settings/screens/AppLockScreen';
import { SettingsHubScreen } from '@features/settings/screens/SettingsHubScreen';
import type { MainTabKey, RootStackParamList } from '@navigation/types';
import {
  BottomTabBar,
  BusinessSwitcherModal,
  type BusinessSwitcherItem,
  ContextHeader,
  OwnerSwitcherModal,
  type OwnerSwitcherItem,
  SegmentedControl,
  ToastBanner,
} from '@shared/components';
import { useAppTheme } from '@theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'WorkspaceShell'>;

export function WorkspaceShellScreen({
  navigation,
  route,
  onWorkspaceReset,
}: Props & { onWorkspaceReset: () => void }) {
  const { tokens } = useAppTheme();
  const [isShellFocused, setIsShellFocused] = useState(() =>
    typeof navigation.isFocused === 'function' ? navigation.isFocused() : true
  );
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const activeBusinessId = useSessionStore((s) => s.activeBusinessId);
  const isLocked = useSessionStore((s) => s.isLocked);

  const initialTabParam = route?.params?.initialTab;
  const [activeTab, setActiveTab] = useState<MainTabKey>(initialTabParam ?? 'Home');
  const [reportsMode, setReportsMode] = useState<'BUSINESS' | 'CONSOLIDATED'>('BUSINESS');
  const [showOwnerSheet, setShowOwnerSheet] = useState(false);
  const [showBusinessSheet, setShowBusinessSheet] = useState(false);
  const [pendingSwitchOwnerId, setPendingSwitchOwnerId] = useState<string | null>(null);
  const [owners, setOwners] = useState<OwnerSwitcherItem[]>([]);
  const [businesses, setBusinesses] = useState<BusinessSwitcherItem[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  useEffect(() => {
    if (initialTabParam) {
      setActiveTab(initialTabParam);
    }
  }, [initialTabParam]);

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
    const unsubFocus = navigation.addListener('focus', () => {
      setIsShellFocused(true);
      setFocusTick((t) => t + 1);
      refreshSwitcherData().catch(() => undefined);
    });
    const unsubBlur = navigation.addListener('blur', () => {
      setIsShellFocused(false);
    });
    refreshSwitcherData().catch(() => undefined);
    return () => {
      unsubFocus();
      unsubBlur();
    };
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

  const pendingTargetOwner = pendingSwitchOwnerId
    ? owners.find((o) => o.id === pendingSwitchOwnerId)
    : undefined;

  return (
    <View style={[styles.root, { backgroundColor: tokens.colors.background }]}>
      {isShellFocused && !isLocked && pendingSwitchOwnerId === null ? (
        <StatusBar
          barStyle="light-content"
          backgroundColor={tokens.colors.primaryGradient[0]}
        />
      ) : null}

      <ContextHeader
        includeTopSafeArea
        overlapBottom
        onPressOwnerSwitcher={handleOpenOwnerSwitcher}
        onPressBusinessSwitcher={handleOpenBusinessSwitcher}
      />

      <View
        style={[
          styles.sheetSurface,
          {
            backgroundColor: tokens.colors.background,
            borderTopLeftRadius: tokens.radius.modal,
            borderTopRightRadius: tokens.radius.modal,
            marginTop: -tokens.spacing.mdCompact,
          },
        ]}
      >
        {toastMsg ? (
          <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.mdCompact }}>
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
              onOpenBackupHub={() => navigation.navigate('BackupRestoreHub')}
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
            <View style={styles.content}>
              <View
                style={{
                  paddingHorizontal: tokens.spacing.md,
                  paddingTop: tokens.spacing.sm,
                }}
              >
                <SegmentedControl<'BUSINESS' | 'CONSOLIDATED'>
                  testID="reports-tab-mode-control"
                  value={reportsMode}
                  onChange={setReportsMode}
                  options={[
                    { label: 'Business', value: 'BUSINESS', testID: 'reports-mode-business' },
                    {
                      label: 'Consolidated',
                      value: 'CONSOLIDATED',
                      testID: 'reports-mode-consolidated',
                    },
                  ]}
                />
              </View>
              {reportsMode === 'BUSINESS' ? (
                <BusinessReportsScreen
                  refreshTrigger={focusTick}
                  onOpenIncomeDetail={(incomeId) =>
                    navigation.navigate('IncomeDetail', { incomeId })
                  }
                  onOpenExpenseDetail={(expenseId) =>
                    navigation.navigate('ExpenseDetail', { expenseId })
                  }
                  onOpenSalarySlip={(payrollItemId) =>
                    navigation.navigate('SalarySlip', { payrollItemId })
                  }
                  onOpenBusinessSwitcher={handleOpenBusinessSwitcher}
                />
              ) : (
                <ConsolidatedReportsScreen refreshTrigger={focusTick} />
              )}
            </View>
          )}
        </View>
      </View>

      <BottomTabBar
        testID="workspace-bottom-tab-bar"
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        includeBottomSafeArea
      />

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

      {/* Global lock overlay is owned exclusively by RootNavigator; WorkspaceShell mounts only the pending owner-switch challenge (D4). */}
      <AppLockScreen
        testID="owner-switch-lock-challenge"
        visible={!isLocked && pendingSwitchOwnerId !== null}
        subtitleOverride={
          pendingTargetOwner
            ? `Verify App PIN to switch to ${pendingTargetOwner.displayName}`
            : 'Verify App PIN to complete owner switch'
        }
        onCancel={() => setPendingSwitchOwnerId(null)}
        onUnlocked={() => {
          if (pendingSwitchOwnerId) {
            handlePendingOwnerPinUnlocked().catch(() => undefined);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  sheetSurface: {
    flex: 1,
    overflow: 'hidden',
  },
  content: { flex: 1 },
});
