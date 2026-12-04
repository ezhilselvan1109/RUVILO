import { parseBusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import {
  computeCashAndChannelSummary,
  getCashAdjustmentTypeLabel,
  getLockedDirectionForType,
  resolveCashPeriodRange,
  validateCashAdjustmentInput,
  validateCashReversalReason,
} from '@features/cash/domain/cashPolicy';

describe('Feature 10 — Cash Management Policy Unit Tests', () => {
  test('enforces strict direction rules per adjustment_type (Owner Q1) and rejects non-CASH methods', () => {
    const opening = validateCashAdjustmentInput({
      adjustmentType: 'opening_balance',
      amountPaise: 100000,
      adjustmentDate: '2026-12-01',
      notes: '  Initial till cash ',
    });
    expect(opening).toEqual({
      adjustmentType: 'OPENING_BALANCE',
      direction: 'INFLOW',
      paymentMethod: 'CASH',
      amountPaise: toMoneyPaise(100000),
      adjustmentDate: '2026-12-01',
      periodMonth: '2026-12',
      notes: 'Initial till cash',
    });

    const deposit = validateCashAdjustmentInput({
      adjustmentType: 'OWNER_DEPOSIT',
      direction: 'INFLOW',
      paymentMethod: 'cash',
      amountPaise: 50000,
      adjustmentDate: '2026-12-02',
    });
    expect(deposit.direction).toBe('INFLOW');

    const withdrawal = validateCashAdjustmentInput({
      adjustmentType: 'OWNER_WITHDRAWAL',
      amountPaise: 25000,
      adjustmentDate: '2026-12-03',
    });
    expect(withdrawal.direction).toBe('OUTFLOW');

    const corrIn = validateCashAdjustmentInput({
      adjustmentType: 'DRAWER_CORRECTION',
      direction: 'INFLOW',
      amountPaise: 1200,
      adjustmentDate: '2026-12-04',
    });
    const corrOut = validateCashAdjustmentInput({
      adjustmentType: 'DRAWER_CORRECTION',
      direction: 'OUTFLOW',
      amountPaise: 1200,
      adjustmentDate: '2026-12-04',
    });
    expect(corrIn.direction).toBe('INFLOW');
    expect(corrOut.direction).toBe('OUTFLOW');
    expect(getCashAdjustmentTypeLabel('DRAWER_CORRECTION')).toBe('Drawer Correction');
    expect(getLockedDirectionForType('DRAWER_CORRECTION')).toBeNull();

    // Contradictory directions must fail cleanly
    expect(() =>
      validateCashAdjustmentInput({
        adjustmentType: 'OPENING_BALANCE',
        direction: 'OUTFLOW',
        amountPaise: 1000,
        adjustmentDate: '2026-12-01',
      })
    ).toThrow(DomainRuleError);

    expect(() =>
      validateCashAdjustmentInput({
        adjustmentType: 'OWNER_DEPOSIT',
        direction: 'OUTFLOW',
        amountPaise: 1000,
        adjustmentDate: '2026-12-01',
      })
    ).toThrow(DomainRuleError);

    expect(() =>
      validateCashAdjustmentInput({
        adjustmentType: 'OWNER_WITHDRAWAL',
        direction: 'INFLOW',
        amountPaise: 1000,
        adjustmentDate: '2026-12-01',
      })
    ).toThrow(DomainRuleError);

    // Non-CASH methods must fail cleanly (OD-014)
    for (const method of ['UPI', 'BANK', 'CARD']) {
      expect(() =>
        validateCashAdjustmentInput({
          adjustmentType: 'OWNER_DEPOSIT',
          paymentMethod: method,
          amountPaise: 1000,
          adjustmentDate: '2026-12-01',
        })
      ).toThrow(DomainRuleError);
    }
  });

  test('validates amounts, dates, notes bounds, reversal reason, and period presets', () => {
    expect(() =>
      validateCashAdjustmentInput({
        adjustmentType: 'DRAWER_CORRECTION',
        amountPaise: 1000,
        adjustmentDate: '2026-12-04',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateCashAdjustmentInput({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 0,
        adjustmentDate: '2026-12-04',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateCashAdjustmentInput({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 12.5,
        adjustmentDate: '2026-12-04',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateCashAdjustmentInput({
        adjustmentType: 'OWNER_DEPOSIT',
        amountPaise: 1000,
        adjustmentDate: '2026-02-29',
      })
    ).toThrow(ValidationError);

    expect(() => validateCashReversalReason('   ')).toThrow(ValidationError);
    expect(validateCashReversalReason('  Audit recount fix  ')).toBe('Audit recount fix');

    const refToday = parseBusinessDate('2026-12-04');
    expect(resolveCashPeriodRange('TODAY', undefined, refToday)).toEqual({
      preset: 'TODAY',
      asOfDate: '2026-12-04',
      startDate: '2026-12-04',
      endDate: '2026-12-04',
    });
    expect(resolveCashPeriodRange('THIS_MONTH', undefined, refToday)).toEqual({
      preset: 'THIS_MONTH',
      asOfDate: '2026-12-31',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });
    expect(resolveCashPeriodRange('ALL_TIME', undefined, refToday)).toEqual({
      preset: 'ALL_TIME',
      asOfDate: '9999-12-31',
      startDate: null,
      endDate: null,
    });
    expect(() =>
      resolveCashPeriodRange('CUSTOM', { startDate: '2026-12-10', endDate: '2026-12-01' })
    ).toThrow(ValidationError);
  });

  test('reconciles AC-CASH-001 single-day multi-channel flows accurately', () => {
    // 5,000 Cash sale, 3,000 UPI sale, 2,000 Bank sale, 1,000 Card sale, 1,500 Cash expense
    const summary = computeCashAndChannelSummary({
      asOfDate: parseBusinessDate('2026-12-04'),
      startDate: parseBusinessDate('2026-12-04'),
      endDate: parseBusinessDate('2026-12-04'),
      cumulativeNetByMethod: {
        CASH: 350000,
        UPI: 300000,
        BANK: 200000,
        CARD: 100000,
      },
      periodPaymentAggregates: [
        { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 500000 },
        { paymentMethod: 'UPI', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 300000 },
        { paymentMethod: 'BANK', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 200000 },
        { paymentMethod: 'CARD', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 100000 },
        { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 150000 },
      ],
      activeIncomePaise: 1100000,
      nonSalaryExpensePaise: 150000,
      paidSalaryExpensePaise: 0,
      payableSalariesPaise: 0,
    });

    expect(summary.cashBreakdown.cashReceivedPaise).toBe(toMoneyPaise(500000));
    expect(summary.cashBreakdown.cashPaidPaise).toBe(toMoneyPaise(150000));
    expect(summary.physicalCashBalancePaise).toBe(toMoneyPaise(350000));
    expect(summary.hasNegativeCashBalance).toBe(false);
    expect(summary.channels.UPI.netPaise).toBe(toMoneyPaise(300000));
    expect(summary.channels.BANK.netPaise).toBe(toMoneyPaise(200000));
    expect(summary.channels.CARD.netPaise).toBe(toMoneyPaise(100000));
    expect(summary.finRec.cashBasisNetProfitPaise).toBe(toMoneyPaise(950000));
  });

  test('reconciles AC-CASH-002 & FIN-REC-001 Option A separation and flags negative cash cleanly (Q5)', () => {
    // Opening Cash = 1,000; Cash Sale = 5,000; UPI Sale = 6,000;
    // Cash Expense = 1,500; Cash Salary Advance = 2,000; Paid Bank Salary = 4,000; Unpaid Payroll = 3,000
    const summary = computeCashAndChannelSummary({
      asOfDate: parseBusinessDate('2026-12-31'),
      startDate: parseBusinessDate('2026-12-01'),
      endDate: parseBusinessDate('2026-12-31'),
      cumulativeNetByMethod: {
        CASH: 250000, // 1,000 + 5,000 - 1,500 - 2,000
        UPI: 600000,
        BANK: -400000,
        CARD: 0,
      },
      periodPaymentAggregates: [
        {
          paymentMethod: 'CASH',
          direction: 'INFLOW',
          sourceType: 'CASH_ADJUSTMENT',
          totalPaise: 100000,
        },
        { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 500000 },
        { paymentMethod: 'UPI', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 600000 },
        { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 150000 },
        {
          paymentMethod: 'CASH',
          direction: 'OUTFLOW',
          sourceType: 'SALARY_ADVANCE',
          totalPaise: 200000,
        },
        { paymentMethod: 'BANK', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 400000 },
      ],
      activeIncomePaise: 1100000,
      nonSalaryExpensePaise: 150000,
      paidSalaryExpensePaise: 400000,
      payableSalariesPaise: 300000,
    });

    expect(summary.physicalCashBalancePaise).toBe(toMoneyPaise(250000));
    expect(summary.hasNegativeCashBalance).toBe(false);
    expect(summary.cashBreakdown.openingAndDrawerInflowsPaise).toBe(toMoneyPaise(100000));
    expect(summary.cashBreakdown.operatingCashInflowsPaise).toBe(toMoneyPaise(500000));
    expect(summary.cashBreakdown.operatingCashOutflowsPaise).toBe(toMoneyPaise(150000));
    expect(summary.cashBreakdown.advanceCashOutflowsPaise).toBe(toMoneyPaise(200000));
    expect(summary.finRec.operatingSurplusPaise).toBe(toMoneyPaise(550000));
    expect(summary.finRec.cashBasisNetProfitPaise).toBe(toMoneyPaise(550000));
    expect(summary.finRec.payableSalariesPaise).toBe(toMoneyPaise(300000));

    // Negative cash drawer balance sets non-blocking warning flag
    const negative = computeCashAndChannelSummary({
      asOfDate: parseBusinessDate('2026-12-04'),
      startDate: parseBusinessDate('2026-12-04'),
      endDate: parseBusinessDate('2026-12-04'),
      cumulativeNetByMethod: { CASH: -50000 },
      periodPaymentAggregates: [
        {
          paymentMethod: 'CASH',
          direction: 'OUTFLOW',
          sourceType: 'CASH_ADJUSTMENT',
          totalPaise: 50000,
        },
      ],
      activeIncomePaise: 0,
      nonSalaryExpensePaise: 0,
      paidSalaryExpensePaise: 0,
      payableSalariesPaise: 0,
    });
    expect(negative.physicalCashBalancePaise).toBe(toMoneyPaise(-50000));
    expect(negative.hasNegativeCashBalance).toBe(true);
  });
});
