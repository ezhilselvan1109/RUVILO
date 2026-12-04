import { parsePeriodMonth, type BusinessDate, type PeriodMonth } from '@core/domain/BusinessDate';
import { toMoneyPaise, toNonNegativePaise } from '@core/domain/MoneyPaise';
import { SessionGuard } from '@core/session/SessionGuard';
import { getMonthBoundaries, type PaymentMethod } from '../domain/payrollPolicy';
import { generateUuidV4 } from '@shared/utils/uuid';
import {
  validatePayrollPeriodInput,
  validatePayrollReason,
  validateSalaryPaymentInput,
} from '../domain/payrollPolicy';
import type {
  EmployeePayrollSlipSummary,
  PayrollPeriodDetailResult,
  PayrollPeriodListResult,
  PayrollRepository,
  SalarySlipDetailResult,
} from '../repositories/PayrollRepository';

export class PayrollUseCases {
  constructor(
    private readonly payrollRepo: PayrollRepository,
    private readonly randomBytes16?: () => Promise<Uint8Array>
  ) {}

  private async nextUuid(): Promise<string> {
    return generateUuidV4(this.randomBytes16 ? await this.randomBytes16() : undefined);
  }

  async listPayrollPeriods(): Promise<PayrollPeriodListResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.payrollRepo.listPeriods(scope);
  }

  async listEmployeePayrollSlips(employeeId: string): Promise<EmployeePayrollSlipSummary[]> {
    const scope = SessionGuard.requireTenantScope();
    return this.payrollRepo.listEmployeePayrollSlips(scope, employeeId);
  }

  async getPeriodDetail(periodId: string): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.payrollRepo.getPeriodDetail(scope, periodId);
  }

  async getSalarySlipDetail(payrollItemId: string): Promise<SalarySlipDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.payrollRepo.getSalarySlipDetail(scope, payrollItemId);
  }

  async createMonthlyPayrollDraft(periodMonthRaw: string): Promise<PayrollPeriodDetailResult> {
    const month = parsePeriodMonth(periodMonthRaw.trim()) as PeriodMonth;
    const bounds = getMonthBoundaries(month);
    return this.createPayrollDraft({
      periodStartDate: bounds.startDate,
      periodEndDate: bounds.endDate,
    });
  }

  async createPayrollDraft(input: {
    periodLabel?: string;
    periodStartDate: string;
    periodEndDate: string;
  }): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    const normalized = validatePayrollPeriodInput(input);
    const periodId = await this.nextUuid();

    return this.payrollRepo.createAndCalculatePeriodDraft(scope, {
      periodId,
      input: normalized,
      nextId: () => this.nextUuid(),
    });
  }

  async recalculateDraftPeriod(periodId: string): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.payrollRepo.recalculateDraftPeriod(scope, {
      periodId,
      nextId: () => this.nextUuid(),
    });
  }

  async updateDraftItemOverrides(params: {
    payrollItemId: string;
    manualAdjustmentPaise: number;
    manualOvertimePayPaise: number;
    advanceDeductionCapPaise?: number | null;
  }): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    const manualAdjustmentPaise = toMoneyPaise(params.manualAdjustmentPaise);
    const manualOvertimePayPaise = toNonNegativePaise(params.manualOvertimePayPaise);
    const advanceDeductionCapPaise =
      params.advanceDeductionCapPaise === undefined || params.advanceDeductionCapPaise === null
        ? null
        : toNonNegativePaise(params.advanceDeductionCapPaise);

    return this.payrollRepo.updateDraftItemOverrides(scope, {
      payrollItemId: params.payrollItemId,
      manualAdjustmentPaise,
      manualOvertimePayPaise,
      advanceDeductionCapPaise,
    });
  }

  async discardDraftPeriod(periodId: string): Promise<void> {
    const scope = SessionGuard.requireTenantScope();
    return this.payrollRepo.discardDraftPeriod(scope, periodId);
  }

  async finalizePayrollPeriod(
    periodId: string,
    options?: {
      advanceCapsByEmployeeId?: Readonly<Record<string, number>>;
      advanceOverridesByEmployeeId?: Readonly<Record<string, Record<string, number>>>;
    }
  ): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    return this.payrollRepo.finalizePeriod(scope, {
      periodId,
      advanceCapsByEmployeeId: options?.advanceCapsByEmployeeId,
      advanceOverridesByEmployeeId: options?.advanceOverridesByEmployeeId,
      nextId: () => this.nextUuid(),
    });
  }

  async recordSalaryPayment(input: {
    payrollItemId: string;
    paymentDate: BusinessDate | string;
    paymentMethod: PaymentMethod;
    amountPaise: number;
    referenceNo?: string | null;
    notes?: string | null;
  }): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    const currentDetail = await this.payrollRepo.getSalarySlipDetail(scope, input.payrollItemId);
    const normalized = validateSalaryPaymentInput({
      payrollItemId: input.payrollItemId,
      paymentDate: input.paymentDate,
      paymentMethod: input.paymentMethod,
      amountPaise: input.amountPaise,
      remainingPayablePaise: currentDetail.entry.item.remainingPayablePaise,
      referenceNo: input.referenceNo,
      notes: input.notes,
    });

    const [salaryPaymentId, expenseId, paymentRecordId] = await Promise.all([
      this.nextUuid(),
      this.nextUuid(),
      this.nextUuid(),
    ]);

    return this.payrollRepo.recordSalaryPayment(scope, {
      salaryPaymentId,
      expenseId,
      paymentRecordId,
      input: normalized,
    });
  }

  async reverseSalaryPayment(
    salaryPaymentId: string,
    rawReason: string
  ): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    const reason = validatePayrollReason(rawReason, 'Salary payment reversal');
    return this.payrollRepo.reverseSalaryPayment(scope, {
      salaryPaymentId,
      reason,
    });
  }

  async reversePayrollItem(
    payrollItemId: string,
    rawReason: string
  ): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    const reason = validatePayrollReason(rawReason, 'Payroll item reversal');
    return this.payrollRepo.reversePayrollItem(scope, {
      payrollItemId,
      reason,
    });
  }

  async reversePayrollPeriod(
    periodId: string,
    rawReason: string
  ): Promise<PayrollPeriodDetailResult> {
    const scope = SessionGuard.requireTenantScope();
    const reason = validatePayrollReason(rawReason, 'Payroll period reversal');
    return this.payrollRepo.reversePayrollPeriod(scope, {
      periodId,
      reason,
    });
  }
}
