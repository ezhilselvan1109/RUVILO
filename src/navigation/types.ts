import type { CashAdjustmentType } from '@features/cash/domain/cashPolicy';

export type MainTabKey = 'Home' | 'Money' | 'Team' | 'Reports' | 'More';

export type RootStackParamList = {
  WorkspaceShell: { initialTab?: MainTabKey } | undefined;
  OwnerForm: { mode: 'create' | 'edit' };
  BusinessForm: { mode: 'create' | 'edit'; businessId?: string };
  EmployeeProfile: { mode: 'create' | 'view' | 'edit'; employeeId?: string };
  AttendanceBoard: { initialDate?: string } | undefined;
  AttendanceHistory: { employeeId?: string; periodMonth?: string } | undefined;
  SalaryStructure: { employeeId: string };
  SalaryManagement: undefined;
  SalaryTemplateList: undefined;
  SalaryTemplateForm: { mode: 'create' | 'edit'; templateId?: string };
  SalaryTemplateDetails: { templateId: string };
  AssignSalaryTemplate: { templateId: string; mode: 'assign' | 'apply_update' };
  SalaryAdvanceLedger: { employeeId?: string; initialOpenIssue?: boolean } | undefined;
  PayrollPeriods: { employeeId?: string } | undefined;
  PayrollPeriodDetail: { periodId: string };
  SalarySlip: { payrollItemId: string };
  IncomeLedger: { initialOpenAdd?: boolean; filterCategoryId?: string } | undefined;
  IncomeDetail: { incomeId: string };
  ExpenseLedger: { initialOpenAdd?: boolean; filterCategoryId?: string } | undefined;
  ExpenseDetail: { expenseId: string };
  ClosedPeriods: undefined;
  CashAdjustment: { initialType?: CashAdjustmentType } | undefined;
  BackupRestoreHub: undefined;
  DriveRestoreFlow: { entryPoint?: 'settings' | 'onboarding' | 'recovery' } | undefined;
  RecoveryCredentials: undefined;
  RestoreRecoveryDiagnostic: { errorMessage?: string | null } | undefined;
};
