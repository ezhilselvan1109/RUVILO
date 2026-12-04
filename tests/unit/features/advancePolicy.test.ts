import { parseBusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import {
  allocateAdvanceDeductionsFifo,
  assertAdvanceBalanceInvariant,
  assertAdvanceCanCancel,
  assertManualRepaymentCanReverse,
  computeRecomputedAdvanceFromAppliedSum,
  computeUpdatedAdvanceAfterRepayment,
  deriveActiveAdvanceStatus,
  validateAdvanceReversalReason,
  validateCreateAdvanceInput,
  validateManualRepaymentInput,
  willCashAdvanceCauseNegativeBalance,
} from '@features/advances/domain/advancePolicy';

describe('Wave 3 Feature 6 — Salary Advance Policy Unit Tests', () => {
  test('validates advance creation across CASH, UPI, BANK, CARD and trims notes', () => {
    const cashAdv = validateCreateAdvanceInput({
      employeeId: 'emp-1',
      issueDate: '2026-12-04',
      paymentMethod: 'cash',
      advanceAmountPaise: 200000,
      notes: '  Medical urgent advance  ',
    });
    expect(cashAdv).toEqual({
      employeeId: 'emp-1',
      issueDate: '2026-12-04',
      periodMonth: '2026-12',
      paymentMethod: 'CASH',
      advanceAmountPaise: toMoneyPaise(200000),
      notes: 'Medical urgent advance',
    });

    for (const method of ['upi', 'BANK', 'Card']) {
      const res = validateCreateAdvanceInput({
        employeeId: 'emp-2',
        issueDate: '2026-12-04',
        paymentMethod: method,
        advanceAmountPaise: 150000,
      });
      expect(res.paymentMethod).toBe(method.toUpperCase());
      expect(res.notes).toBeNull();
    }

    expect(() =>
      validateCreateAdvanceInput({
        employeeId: '',
        issueDate: '2026-12-04',
        paymentMethod: 'CASH',
        advanceAmountPaise: 1000,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateCreateAdvanceInput({
        employeeId: 'emp-1',
        issueDate: '2026-12-04',
        paymentMethod: 'CRYPTO',
        advanceAmountPaise: 1000,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateCreateAdvanceInput({
        employeeId: 'emp-1',
        issueDate: '2026-12-04',
        paymentMethod: 'CASH',
        advanceAmountPaise: 0,
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateCreateAdvanceInput({
        employeeId: 'emp-1',
        issueDate: '2026-12-04',
        paymentMethod: 'CASH',
        advanceAmountPaise: 100.5,
      })
    ).toThrow(ValidationError);
  });

  test('validates manual repayment inputs and enforces balance transitions & over-repayment block', () => {
    const repInput = validateManualRepaymentInput({
      salaryAdvanceId: 'adv-1',
      repaymentDate: '2026-12-05',
      paymentMethod: 'upi',
      amountPaise: 75000,
      notes: 'Partial repayment via UPI',
    });
    expect(repInput.paymentMethod).toBe('UPI');
    expect(repInput.periodMonth).toBe('2026-12');

    const total = toMoneyPaise(200000);
    const partial = computeUpdatedAdvanceAfterRepayment(
      total,
      toMoneyPaise(0),
      total,
      'CREATED',
      toMoneyPaise(75000)
    );
    expect(partial).toEqual({
      newRepaidPaise: toMoneyPaise(75000),
      newOutstandingPaise: toMoneyPaise(125000),
      newStatus: 'PARTIALLY_REPAID',
    });

    const settled = computeUpdatedAdvanceAfterRepayment(
      total,
      partial.newRepaidPaise,
      partial.newOutstandingPaise,
      partial.newStatus,
      toMoneyPaise(125000)
    );
    expect(settled).toEqual({
      newRepaidPaise: total,
      newOutstandingPaise: toMoneyPaise(0),
      newStatus: 'FULLY_REPAID',
    });

    // Reject over-repayment (> 125000)
    expect(() =>
      computeUpdatedAdvanceAfterRepayment(
        total,
        partial.newRepaidPaise,
        partial.newOutstandingPaise,
        partial.newStatus,
        toMoneyPaise(150000)
      )
    ).toThrow(DomainRuleError);

    // Reject repayment on settled / cancelled advances
    expect(() =>
      computeUpdatedAdvanceAfterRepayment(
        total,
        total,
        toMoneyPaise(0),
        'FULLY_REPAID',
        toMoneyPaise(100)
      )
    ).toThrow(DomainRuleError);
  });

  test('enforces balance invariants, cancellation rules (W3-Q2), and reversal validation', () => {
    const total = toMoneyPaise(100000);
    expect(deriveActiveAdvanceStatus(total, toMoneyPaise(0))).toBe('CREATED');
    expect(deriveActiveAdvanceStatus(total, toMoneyPaise(40000))).toBe('PARTIALLY_REPAID');
    expect(deriveActiveAdvanceStatus(total, total)).toBe('FULLY_REPAID');

    expect(() =>
      assertAdvanceBalanceInvariant(total, toMoneyPaise(40000), toMoneyPaise(50000), 'PARTIALLY_REPAID')
    ).toThrow(DomainRuleError);

    // Zero-repaid CREATED advance can be cancelled
    expect(() => assertAdvanceCanCancel('CREATED', toMoneyPaise(0))).not.toThrow();
    // Partially or fully repaid advances cannot be cancelled
    expect(() => assertAdvanceCanCancel('PARTIALLY_REPAID', toMoneyPaise(10000))).toThrow(
      DomainRuleError
    );
    expect(() => assertAdvanceCanCancel('CREATED', toMoneyPaise(1))).toThrow(DomainRuleError);

    // Recompute balance after manual repayment reversal
    const recomputed = computeRecomputedAdvanceFromAppliedSum(total, toMoneyPaise(0));
    expect(recomputed).toEqual({
      repaidAmountPaise: toMoneyPaise(0),
      outstandingPaise: total,
      status: 'CREATED',
    });

    // Guard payroll-deducted vs manual repayment reversal
    expect(() => assertManualRepaymentCanReverse('MANUAL', 'APPLIED', 'PARTIALLY_REPAID')).not.toThrow();
    expect(() =>
      assertManualRepaymentCanReverse('PAYROLL_DEDUCTION', 'APPLIED', 'PARTIALLY_REPAID')
    ).toThrow(DomainRuleError);
    expect(() => assertManualRepaymentCanReverse('MANUAL', 'REVERSED', 'CREATED')).toThrow(
      DomainRuleError
    );

    // Mandatory >= 3 char reversal reason
    expect(validateAdvanceReversalReason('  Duplicate entry  ')).toBe('Duplicate entry');
    expect(() => validateAdvanceReversalReason('')).toThrow(ValidationError);
    expect(() => validateAdvanceReversalReason('no')).toThrow(ValidationError);
  });

  test('detects non-blocking negative cash balance on CASH advances only (W3-Q3)', () => {
    expect(
      willCashAdvanceCauseNegativeBalance('CASH', toMoneyPaise(50000), toMoneyPaise(75000))
    ).toBe(true);
    expect(
      willCashAdvanceCauseNegativeBalance('CASH', toMoneyPaise(50000), toMoneyPaise(50000))
    ).toBe(false);
    expect(
      willCashAdvanceCauseNegativeBalance('UPI', toMoneyPaise(0), toMoneyPaise(75000))
    ).toBe(false);
  });

  test('allocates multiple concurrent advances deterministically FIFO & validates overrides (FR-ADVANCE-003)', () => {
    const advances = [
      {
        advanceId: 'adv-b',
        issueDate: parseBusinessDate('2026-12-02'),
        createdAtUtc: '2026-12-02T10:00:00.000Z',
        outstandingPaise: toMoneyPaise(100000),
      },
      {
        advanceId: 'adv-a',
        issueDate: parseBusinessDate('2026-12-01'),
        createdAtUtc: '2026-12-01T09:00:00.000Z',
        outstandingPaise: toMoneyPaise(150000),
      },
      {
        advanceId: 'adv-c',
        issueDate: parseBusinessDate('2026-12-01'),
        createdAtUtc: '2026-12-01T11:00:00.000Z',
        outstandingPaise: toMoneyPaise(50000),
      },
    ];

    // Cap 180000 should consume adv-a (150000) then partial adv-c (30000)
    const fifo = allocateAdvanceDeductionsFifo(advances, toMoneyPaise(180000));
    expect(fifo.totalAllocatedPaise).toBe(toMoneyPaise(180000));
    expect(fifo.allocations).toEqual([
      {
        advanceId: 'adv-a',
        allocatedPaise: toMoneyPaise(150000),
        remainingOutstandingPaise: toMoneyPaise(0),
      },
      {
        advanceId: 'adv-c',
        allocatedPaise: toMoneyPaise(30000),
        remainingOutstandingPaise: toMoneyPaise(20000),
      },
    ]);

    // Overrides allow targeted recovery within cap
    const custom = allocateAdvanceDeductionsFifo(advances, toMoneyPaise(120000), {
      'adv-b': 100000,
    });
    expect(custom.totalAllocatedPaise).toBe(toMoneyPaise(100000));
    expect(custom.allocations).toHaveLength(1);

    // Reject override above cap or above advance outstanding
    expect(() =>
      allocateAdvanceDeductionsFifo(advances, toMoneyPaise(90000), { 'adv-b': 100000 })
    ).toThrow(DomainRuleError);
    expect(() =>
      allocateAdvanceDeductionsFifo(advances, toMoneyPaise(300000), { 'adv-c': 60000 })
    ).toThrow(DomainRuleError);
  });
});
