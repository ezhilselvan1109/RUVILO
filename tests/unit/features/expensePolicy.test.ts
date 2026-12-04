import { parseBusinessDate } from '@core/domain/BusinessDate';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import { DomainRuleError, ValidationError } from '@core/errors/AppError';
import {
  assertExpenseMutableForManualOperation,
  assertSelectableManualExpenseCategory,
  getExpensePaymentMethodLabel,
  isProtectedSalaryCategory,
  SALARY_PAYMENTS_SYSTEM_CODE,
  toExpensePeriodMonthFromDate,
  validateExpenseInput,
  validateExpenseReversalReason,
  validatePeriodCloseNotes,
  validatePeriodUnlockReason,
  type ExpensePaymentMethod,
} from '@features/expenses/domain/expensePolicy';
import { computeFinRecSummary } from '@features/income/domain/incomePolicy';

describe('Feature 9 — Expense & Month Closing Policy Unit Tests', () => {
  test('normalizes valid expense inputs, trims optional vendor/notes, and maps methods/months', () => {
    const normalized = validateExpenseInput({
      categoryId: ' cat-electricity ',
      transactionDate: '2026-12-04',
      amountPaise: 180000,
      paymentMethod: 'cash' as ExpensePaymentMethod,
      vendorName: '  BESCOM Utility  ',
      description: '  Shop meter bill  ',
    });

    expect(normalized).toEqual({
      categoryId: 'cat-electricity',
      transactionDate: '2026-12-04',
      periodMonth: '2026-12',
      amountPaise: toMoneyPaise(180000),
      paymentMethod: 'CASH',
      vendorName: 'BESCOM Utility',
      description: 'Shop meter bill',
    });
    expect(getExpensePaymentMethodLabel('CASH')).toBe('Cash');
    expect(getExpensePaymentMethodLabel('UPI')).toBe('UPI');
    expect(getExpensePaymentMethodLabel('BANK')).toBe('Bank');
    expect(getExpensePaymentMethodLabel('CARD')).toBe('Card');
    expect(toExpensePeriodMonthFromDate(parseBusinessDate('2026-11-30'))).toBe('2026-11');
  });

  test('rejects invalid expense amounts, non-integers, invalid dates, missing categories, and bad methods', () => {
    expect(() =>
      validateExpenseInput({
        categoryId: ' ',
        transactionDate: '2026-12-04',
        amountPaise: 1000,
        paymentMethod: 'CASH',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateExpenseInput({
        categoryId: 'cat-rent',
        transactionDate: '2026-12-04',
        amountPaise: 0,
        paymentMethod: 'CASH',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateExpenseInput({
        categoryId: 'cat-rent',
        transactionDate: '2026-12-04',
        amountPaise: -250,
        paymentMethod: 'UPI',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateExpenseInput({
        categoryId: 'cat-rent',
        transactionDate: '2026-12-04',
        amountPaise: 99.5,
        paymentMethod: 'BANK',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateExpenseInput({
        categoryId: 'cat-rent',
        transactionDate: '2026-02-30',
        amountPaise: 5000,
        paymentMethod: 'CARD',
      })
    ).toThrow(ValidationError);

    expect(() =>
      validateExpenseInput({
        categoryId: 'cat-rent',
        transactionDate: '2026-12-04',
        amountPaise: 5000,
        paymentMethod: 'WALLET' as ExpensePaymentMethod,
      })
    ).toThrow(ValidationError);
  });

  test('blocks manual selection of protected SALARY_PAYMENTS or inactive categories and payroll-linked mutations', () => {
    expect(isProtectedSalaryCategory({ systemCode: SALARY_PAYMENTS_SYSTEM_CODE })).toBe(true);
    expect(isProtectedSalaryCategory({ systemCode: null })).toBe(false);

    expect(() =>
      assertSelectableManualExpenseCategory({
        systemCode: SALARY_PAYMENTS_SYSTEM_CODE,
        status: 'ACTIVE',
      })
    ).toThrow(DomainRuleError);

    expect(() =>
      assertSelectableManualExpenseCategory({
        systemCode: null,
        status: 'INACTIVE',
      })
    ).toThrow(DomainRuleError);

    expect(() =>
      assertExpenseMutableForManualOperation({
        salaryPaymentId: 'sal-pay-1',
        status: 'ACTIVE',
      })
    ).toThrow(DomainRuleError);

    expect(() =>
      assertExpenseMutableForManualOperation({
        salaryPaymentId: null,
        status: 'DELETED',
      })
    ).toThrow(DomainRuleError);
  });

  test('enforces non-empty bounded reversal reasons, OD-007 period unlock reasons, and close notes', () => {
    expect(() => validateExpenseReversalReason('   ')).toThrow(ValidationError);
    expect(validateExpenseReversalReason('  Wrong vendor invoice  ')).toBe('Wrong vendor invoice');

    expect(() => validatePeriodUnlockReason('')).toThrow(ValidationError);
    expect(() => validatePeriodUnlockReason('   ')).toThrow(ValidationError);
    expect(validatePeriodUnlockReason('  Late electricity bill adjustment  ')).toBe(
      'Late electricity bill adjustment'
    );

    expect(validatePeriodCloseNotes('   ')).toBeNull();
    expect(validatePeriodCloseNotes('  Month end books reconciled  ')).toBe(
      'Month end books reconciled'
    );
  });

  test('FIN-REC-001 expense impact: only CASH lowers Physical Cash Balance while all channels lower Surplus/Net Profit', () => {
    const asOfDate = parseBusinessDate('2026-12-04');
    const summary = computeFinRecSummary({
      asOfDate,
      startDate: null,
      endDate: null,
      postedPayments: [
        {
          paymentMethod: 'CASH',
          direction: 'INFLOW',
          sourceType: 'INCOME',
          amountPaise: 500000,
          transactionDate: asOfDate,
        },
        {
          paymentMethod: 'CASH',
          direction: 'OUTFLOW',
          sourceType: 'EXPENSE',
          amountPaise: 180000,
          transactionDate: asOfDate,
        },
        {
          paymentMethod: 'UPI',
          direction: 'OUTFLOW',
          sourceType: 'EXPENSE',
          amountPaise: 120000,
          transactionDate: asOfDate,
        },
      ],
      activeIncomePaise: 500000,
      nonSalaryExpensePaise: 300000,
      paidSalaryExpensePaise: 0,
      payableSalariesPaise: 150000,
    });

    expect(summary.physicalCashBalancePaise).toBe(toMoneyPaise(320000));
    expect(summary.channelNetPaise.upiPaise).toBe(toMoneyPaise(-120000));
    expect(summary.operatingSurplusPaise).toBe(toMoneyPaise(200000));
    expect(summary.cashBasisNetProfitPaise).toBe(toMoneyPaise(200000));
    expect(summary.payableSalariesPaise).toBe(toMoneyPaise(150000));
  });
});
