import type { TenantScope } from '@core/domain/TenantScope';
import { TenantIsolationError } from '@core/errors/AppError';
import { SessionGuard } from '@core/session/SessionGuard';
import {
  resolveReportDateRange,
  type AttendanceReportResult,
  type CashFlowReportResult,
  type EmployeeReportResult,
  type ExpenseReportResult,
  type IncomeReportResult,
  type ReportDateRange,
  type ReportPeriodPreset,
  type SalaryAdvanceReportResult,
  type SalaryPayrollReportResult,
} from '../domain/reportPolicy';
import type {
  AttendanceReportFilter,
  AdvanceReportStatusFilter,
  CashFlowReportOptions,
  EmployeeReportFilter,
  ExpenseReportFilter,
  IncomeReportFilter,
  ReportQueryRepository,
  SalaryAdvanceReportFilter,
  SalaryPayrollReportFilter,
  SalaryReportStatusFilter,
} from '../repositories/ReportQueryRepository';

export type {
  AdvanceReportStatusFilter,
  AttendanceReportFilter,
  CashFlowReportOptions,
  EmployeeReportFilter,
  ExpenseReportFilter,
  IncomeReportFilter,
  SalaryAdvanceReportFilter,
  SalaryPayrollReportFilter,
  SalaryReportStatusFilter,
};

export type ReportDateRangeInput =
  | ReportDateRange
  | {
      readonly preset: ReportPeriodPreset;
      readonly referenceDate?: string;
      readonly periodMonth?: string;
      readonly startDate?: string;
      readonly endDate?: string;
    };

export type BusinessReportRequest = (
  | { readonly reportType: 'INCOME'; readonly filter?: IncomeReportFilter }
  | { readonly reportType: 'EXPENSE'; readonly filter?: ExpenseReportFilter }
  | { readonly reportType: 'CASH_FLOW'; readonly options?: CashFlowReportOptions }
  | { readonly reportType: 'EMPLOYEE'; readonly filter?: EmployeeReportFilter }
  | { readonly reportType: 'ATTENDANCE'; readonly filter?: AttendanceReportFilter }
  | { readonly reportType: 'SALARY_PAYROLL'; readonly filter?: SalaryPayrollReportFilter }
  | { readonly reportType: 'SALARY_ADVANCE'; readonly filter?: SalaryAdvanceReportFilter }
) & {
  readonly dateRange: ReportDateRangeInput;
  /**
   * Optional caller-supplied tenant scope. Never trusted independently; must match the active
   * `SessionGuard` `(ownerId, businessId)` or execution fails closed with `TenantIsolationError`.
   */
  readonly requestedScope?: Partial<TenantScope>;
};

export type BusinessReportExecutionResult<T extends BusinessReportRequest> =
  T['reportType'] extends 'INCOME'
    ? IncomeReportResult
    : T['reportType'] extends 'EXPENSE'
      ? ExpenseReportResult
      : T['reportType'] extends 'CASH_FLOW'
        ? CashFlowReportResult
        : T['reportType'] extends 'EMPLOYEE'
          ? EmployeeReportResult
          : T['reportType'] extends 'ATTENDANCE'
            ? AttendanceReportResult
            : T['reportType'] extends 'SALARY_PAYROLL'
              ? SalaryPayrollReportResult
              : SalaryAdvanceReportResult;

function assertMatchingRequestedScope(
  activeScope: TenantScope,
  requestedScope?: Partial<TenantScope>
): void {
  if (!requestedScope) {
    return;
  }
  if (requestedScope.ownerId !== undefined && requestedScope.ownerId !== activeScope.ownerId) {
    throw new TenantIsolationError(
      'Requested owner scope does not match the active session owner.'
    );
  }
  if (
    requestedScope.businessId !== undefined &&
    requestedScope.businessId !== activeScope.businessId
  ) {
    throw new TenantIsolationError(
      'Requested business scope does not match the active session business.'
    );
  }
}

/**
 * Generates any of the 7 `SCR-22` Business Reports strictly for the active authenticated
 * `SessionGuard` `(ownerId, businessId)` workspace. Supports `ARCHIVED` businesses in
 * read-only mode (`OD-001`) while failing closed on missing sessions or tenant mismatches.
 */
export class GenerateBusinessReportUseCase {
  constructor(private readonly reportQueryRepo: ReportQueryRepository) {}

  async execute<T extends BusinessReportRequest>(
    request: T
  ): Promise<BusinessReportExecutionResult<T>> {
    const activeScope = SessionGuard.requireTenantScope();
    assertMatchingRequestedScope(activeScope, request.requestedScope);

    const dateRange = resolveReportDateRange(request.dateRange);

    switch (request.reportType) {
      case 'INCOME':
        return (await this.reportQueryRepo.getIncomeReport(
          activeScope,
          dateRange,
          request.filter
        )) as BusinessReportExecutionResult<T>;
      case 'EXPENSE':
        return (await this.reportQueryRepo.getExpenseReport(
          activeScope,
          dateRange,
          request.filter
        )) as BusinessReportExecutionResult<T>;
      case 'CASH_FLOW':
        return (await this.reportQueryRepo.getCashFlowReport(
          activeScope,
          dateRange,
          request.options
        )) as BusinessReportExecutionResult<T>;
      case 'EMPLOYEE':
        return (await this.reportQueryRepo.getEmployeeReport(
          activeScope,
          dateRange,
          request.filter
        )) as BusinessReportExecutionResult<T>;
      case 'ATTENDANCE':
        return (await this.reportQueryRepo.getAttendanceReport(
          activeScope,
          dateRange,
          request.filter
        )) as BusinessReportExecutionResult<T>;
      case 'SALARY_PAYROLL':
        return (await this.reportQueryRepo.getSalaryPayrollReport(
          activeScope,
          dateRange,
          request.filter
        )) as BusinessReportExecutionResult<T>;
      case 'SALARY_ADVANCE':
        return (await this.reportQueryRepo.getSalaryAdvanceReport(
          activeScope,
          dateRange,
          request.filter
        )) as BusinessReportExecutionResult<T>;
    }
  }
}
