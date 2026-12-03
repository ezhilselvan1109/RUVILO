import { parseBusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { ValidationError } from '@core/errors/AppError';
import {
  computeFinRecSummary,
  getPaymentMethodLabel,
  toPeriodMonthFromDate,
  validateIncomeInput,
  validateReversalReason,
} from '@features/income/domain/incomePolicy';

describe('Feature 8 — Income Policy Unit Tests', () => {
  test('validates income amount, payment methods, dates, reference, and descriptions cleanly', () => {
    const ok = validateIncomeInput({
      categoryId: 'cat-sales',
      transactionDate: '2026-12-03',
      amountPaise: 350000,
      paymentMethod: 'upi',
      referenceNo: '  UPI-10293 ',
      description: '  Daily counter counter close  ',
    });

    expect(ok).toEqual({
      categoryId: 'cat-sales',
      transactionDate: '2026-12-03',
      periodMonth: '2026-12',
      amountPaise: toMoneyPaise(350000),
      paymentMethod: 'UPI',
      referenceNo: 'UPI-10293',
      description: 'Daily counter counter close',
    });
    expect(getPaymentMethodLabel('BANK')).toBe('Bank');
    expect(toPeriodMonthFromDate(parseBusinessDate('2026-02-28'))).toBe('2026-02');
  });

  test('rejects zero/negative/float paise amounts, invalid dates, empty categories, and invalid payment methods', () => {
    expect(() =>
      validateIncomeInput({
        categoryId: '  ',
        transactionDate: '2026-12-03',
        amountPaise: 1000,
        paymentMethod: 'CASH',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateIncomeInput({
        categoryId: 'cat-1',
        transactionDate: '2026-12-03',
        amountPaise: 0,
        paymentMethod: 'CASH',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateIncomeInput({
        categoryId: 'cat-1',
        transactionDate: '2026-12-03',
        amountPaise: -500,
        paymentMethod: 'CASH',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateIncomeInput({
        categoryId: 'cat-1',
        transactionDate: '2026-12-03',
        amountPaise: 12.5,
        paymentMethod: 'CASH',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateIncomeInput({
        categoryId: 'cat-1',
        transactionDate: '2026-02-29',
        amountPaise: 1000,
        paymentMethod: 'CASH',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateIncomeInput({
        categoryId: 'cat-1',
        transactionDate: '2026-12-03',
        amountPaise: 1000,
        paymentMethod: 'CRYPTO',
      })
    ).toThrow(ValidationError);
  });

  test('requires non-empty bounded reversal reason for audit trail', () => {
    expect(() => validateReversalReason('   ')).toThrow(ValidationError);
    expect(validateReversalReason('  Duplicate bill  ')).toBe('Duplicate bill');
  });

  test('computes FIN-REC-001 metrics preserving Physical Cash separation, Operating Surplus, Cash-Basis Net Profit, and Payable Salaries', () => {
    const summary = computeFinRecSummary({
      asOfDate: parseBusinessDate('2026-12-31'),
      startDate: parseBusinessDate('2026-12-01'),
      endDate: parseBusinessDate('2026-12-31'),
      postedPayments: [
        {
          paymentMethod: 'CASH',
          direction: 'INFLOW',
          sourceType: 'CASH_ADJUSTMENT',
          amountPaise: 1500000,
          transactionDate: parseBusinessDate('2026-12-01'),
        },
        {
          paymentMethod: 'UPI',
          direction: 'INFLOW',
          sourceType: 'INCOME',
          amountPaise: 350000,
          transactionDate: parseBusinessDate('2026-12-02'),
        },
        {
          paymentMethod: 'CASH',
          direction: 'INFLOW',
          sourceType: 'INCOME',
          amountPaise: 200000,
          transactionDate: parseBusinessDate('2026-12-03'),
        },
        {
          paymentMethod: 'CASH',
          direction: 'OUTFLOW',
          sourceType: 'SALARY_ADVANCE',
          amountPaise: 50000,
          transactionDate: parseBusinessDate('2026-12-04'),
        },
      ],
      activeIncomePaise: 550000,
      nonSalaryExpensePaise: 100000,
      paidSalaryExpensePaise: 150000,
      payableSalariesPaise: 400000,
    });

    // Cash = 15,000 (opening) + 2,000 (cash income) - 500 (advance) = 16,500
    expect(summary.physicalCashBalancePaise).toBe(toMoneyPaise(1650000));
    expect(summary.channelInflowsPaise).toEqual({
      cashPaise: toMoneyPaise(200000),
      upiPaise: toMoneyPaise(350000),
      bankPaise: toMoneyPaise(0),
      cardPaise: toMoneyPaise(0),
    });
    // Operating Surplus & Cash-Basis Net Profit = 5,500 - 1,000 - 1,500 = 3,000
    expect(summary.operatingSurplusPaise).toBe(toMoneyPaise(300000));
    expect(summary.cashBasisNetProfitPaise).toBe(toMoneyPaise(300000));
    expect(summary.payableSalariesPaise).toBe(toMoneyPaise(400000));
  });
});

