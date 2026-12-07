import { useCallback, useEffect, useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'react-native';
import { getAppContainer } from '@app/container';
import { useSessionStore } from '@core/session/SessionStore';
import { syncFlagSecurePreference } from '@infra/security/FlagSecureService';
import { BusinessFormScreen } from '@features/business/screens/BusinessFormScreen';
import { AttendanceBoardScreen } from '@features/attendance/screens/AttendanceBoardScreen';
import { AttendanceHistoryScreen } from '@features/attendance/screens/AttendanceHistoryScreen';
import { EmployeeProfileScreen } from '@features/employees/screens/EmployeeProfileScreen';
import { AssignSalaryTemplateScreen } from '@features/salary/screens/AssignSalaryTemplateScreen';
import { SalaryAdvanceLedgerScreen } from '@features/advances/screens/SalaryAdvanceLedgerScreen';
import { PayrollPeriodDetailScreen } from '@features/payroll/screens/PayrollPeriodDetailScreen';
import { PayrollPeriodsScreen } from '@features/payroll/screens/PayrollPeriodsScreen';
import { SalarySlipScreen } from '@features/payroll/screens/SalarySlipScreen';
import { SalaryManagementScreen } from '@features/salary/screens/SalaryManagementScreen';
import { SalaryStructureScreen } from '@features/salary/screens/SalaryStructureScreen';
import { SalaryTemplateDetailsScreen } from '@features/salary/screens/SalaryTemplateDetailsScreen';
import { SalaryTemplateFormScreen } from '@features/salary/screens/SalaryTemplateFormScreen';
import { SalaryTemplateListScreen } from '@features/salary/screens/SalaryTemplateListScreen';
import { IncomeDetailScreen } from '@features/income/screens/IncomeDetailScreen';
import { IncomeLedgerScreen } from '@features/income/screens/IncomeLedgerScreen';
import { ClosedPeriodsScreen } from '@features/expenses/screens/ClosedPeriodsScreen';
import { ExpenseDetailScreen } from '@features/expenses/screens/ExpenseDetailScreen';
import { ExpenseLedgerScreen } from '@features/expenses/screens/ExpenseLedgerScreen';
import { CashAdjustmentScreen } from '@features/cash/screens/CashAdjustmentScreen';
import { OnboardingScreen } from '@features/owner/screens/OnboardingScreen';
import { OwnerFormScreen } from '@features/owner/screens/OwnerFormScreen';
import { AppLockScreen } from '@features/settings/screens/AppLockScreen';
import { BackupRestoreHubScreen } from '@features/backup/screens/BackupRestoreHubScreen';
import { RecoveryCredentialsScreen } from '@features/backup/screens/RecoveryCredentialsScreen';
import { DriveRestoreFlowScreen } from '@features/restore/screens/DriveRestoreFlowScreen';
import { RestoreRecoveryDiagnosticScreen } from '@features/restore/screens/RestoreRecoveryDiagnosticScreen';
import { BottomSheetPortalProvider } from '@shared/components/BottomSheetModal';
import { AppTheme, useAppTheme } from '@theme/theme';
import type { RootStackParamList } from './types';
import { WorkspaceShellScreen } from './WorkspaceShellScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

export function RootNavigator() {
  const { mode, tokens } = useAppTheme();
  const activeOwnerId = useSessionStore((s) => s.activeOwnerId);
  const isLocked = useSessionStore((s) => s.isLocked);
  const [hasOwners, setHasOwners] = useState<boolean | null>(null);
  const [showOnboardingRestore, setShowOnboardingRestore] = useState(false);

  const checkOwners = useCallback(async () => {
    const owners = await getAppContainer().ownerUseCases.listOwnersWithCounts();
    setHasOwners(owners.length > 0);
  }, []);

  useEffect(() => {
    checkOwners().catch(() => setHasOwners(false));
    getAppContainer()
      .securityUseCases.loadPreferences()
      .then((prefs) => syncFlagSecurePreference(prefs.security.flagSecureEnabled))
      .catch(() => undefined);
  }, [checkOwners, activeOwnerId]);

  if (hasOwners === null) {
    return null;
  }

  return (
    <NavigationContainer>
      <StatusBar
        barStyle={mode === 'light' ? 'dark-content' : 'light-content'}
        backgroundColor={isLocked || !hasOwners ? tokens.colors.background : tokens.colors.surface}
      />
      {!hasOwners ? (
        <BottomSheetPortalProvider>
          {showOnboardingRestore ? (
            <DriveRestoreFlowScreen
              entryPoint="onboarding"
              onBack={() => setShowOnboardingRestore(false)}
              onRestoreCompleted={async () => {
                await checkOwners();
                setShowOnboardingRestore(false);
              }}
            />
          ) : (
            <OnboardingScreen
              onCompleted={() => setHasOwners(true)}
              onOpenDriveRestore={() => setShowOnboardingRestore(true)}
            />
          )}
        </BottomSheetPortalProvider>
      ) : (
        <>
          <BottomSheetPortalProvider disabled={isLocked}>
            <Stack.Navigator
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: tokens.colors.background ?? AppTheme.colors.background },
              }}
            >
              <Stack.Screen name="WorkspaceShell">
                {(props) => (
                  <WorkspaceShellScreen
                    {...props}
                    onWorkspaceReset={() => setHasOwners(false)}
                  />
                )}
              </Stack.Screen>
              <Stack.Screen name="OwnerForm" component={OwnerFormScreen} />
              <Stack.Screen name="BusinessForm" component={BusinessFormScreen} />
              <Stack.Screen name="EmployeeProfile" component={EmployeeProfileScreen} />
              <Stack.Screen name="AttendanceBoard" component={AttendanceBoardScreen} />
              <Stack.Screen name="AttendanceHistory" component={AttendanceHistoryScreen} />
              <Stack.Screen name="SalaryStructure" component={SalaryStructureScreen} />
              <Stack.Screen name="SalaryManagement" component={SalaryManagementScreen} />
              <Stack.Screen name="SalaryTemplateList" component={SalaryTemplateListScreen} />
              <Stack.Screen name="SalaryTemplateForm" component={SalaryTemplateFormScreen} />
              <Stack.Screen name="SalaryTemplateDetails" component={SalaryTemplateDetailsScreen} />
              <Stack.Screen name="AssignSalaryTemplate" component={AssignSalaryTemplateScreen} />
              <Stack.Screen name="SalaryAdvanceLedger" component={SalaryAdvanceLedgerScreen} />
              <Stack.Screen name="PayrollPeriods" component={PayrollPeriodsScreen} />
              <Stack.Screen name="PayrollPeriodDetail" component={PayrollPeriodDetailScreen} />
              <Stack.Screen name="SalarySlip" component={SalarySlipScreen} />
              <Stack.Screen name="IncomeLedger" component={IncomeLedgerScreen} />
              <Stack.Screen name="IncomeDetail" component={IncomeDetailScreen} />
              <Stack.Screen name="ExpenseLedger" component={ExpenseLedgerScreen} />
              <Stack.Screen name="ExpenseDetail" component={ExpenseDetailScreen} />
              <Stack.Screen name="ClosedPeriods" component={ClosedPeriodsScreen} />
              <Stack.Screen name="CashAdjustment" component={CashAdjustmentScreen} />
              <Stack.Screen name="BackupRestoreHub">
                {(props) => (
                  <BackupRestoreHubScreen
                    onBack={() => props.navigation.goBack()}
                    onOpenRecoveryCredentials={() => props.navigation.navigate('RecoveryCredentials')}
                    onOpenDriveRestore={() =>
                      props.navigation.navigate('DriveRestoreFlow', { entryPoint: 'settings' })
                    }
                    onOpenRecoveryDiagnostics={() =>
                      props.navigation.navigate('RestoreRecoveryDiagnostic', { errorMessage: null })
                    }
                  />
                )}
              </Stack.Screen>
              <Stack.Screen name="RecoveryCredentials">
                {(props) => (
                  <RecoveryCredentialsScreen
                    onBack={() => props.navigation.goBack()}
                    onCompleted={() => props.navigation.goBack()}
                  />
                )}
              </Stack.Screen>
              <Stack.Screen name="DriveRestoreFlow">
                {(props) => (
                  <DriveRestoreFlowScreen
                    entryPoint={props.route.params?.entryPoint ?? 'settings'}
                    onBack={() => props.navigation.goBack()}
                    onRestoreCompleted={async () => {
                      await checkOwners();
                      props.navigation.reset({
                        index: 0,
                        routes: [{ name: 'WorkspaceShell' }],
                      });
                    }}
                  />
                )}
              </Stack.Screen>
              <Stack.Screen name="RestoreRecoveryDiagnostic">
                {(props) => (
                  <RestoreRecoveryDiagnosticScreen
                    errorMessage={props.route.params?.errorMessage ?? null}
                    onRetryInitialization={() => props.navigation.goBack()}
                    onOpenDriveRestore={() =>
                      props.navigation.navigate('DriveRestoreFlow', { entryPoint: 'recovery' })
                    }
                    onDismiss={() => props.navigation.goBack()}
                  />
                )}
              </Stack.Screen>
            </Stack.Navigator>
          </BottomSheetPortalProvider>
          <AppLockScreen visible={isLocked} />
        </>
      )}
    </NavigationContainer>
  );
}
