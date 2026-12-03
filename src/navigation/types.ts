export type MainTabKey = 'Home' | 'Money' | 'Team' | 'Reports' | 'More';

export type RootStackParamList = {
  WorkspaceShell: { initialTab?: MainTabKey } | undefined;
  OwnerForm: { mode: 'create' | 'edit' };
  BusinessForm: { mode: 'create' | 'edit'; businessId?: string };
  EmployeeProfile: { mode: 'create' | 'view' | 'edit'; employeeId?: string };
  AttendanceBoard: { initialDate?: string } | undefined;
  AttendanceHistory: { employeeId?: string; periodMonth?: string } | undefined;
  SalaryStructure: { employeeId: string };
};
