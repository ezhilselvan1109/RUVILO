import type { BusinessDate } from '@core/domain/BusinessDate';
import {
  computeDashboardAttendanceSummary,
  computeDashboardSnapshot,
  normalizeRecentDashboardActivities,
  type DashboardRecentActivityInput,
} from '@features/dashboard/domain/dashboardPolicy';

describe('Wave 4 Feature 2 — Full Dashboard Domain Policy (FR-DASH-001..002, AC-DASH-001)', () => {
  const today = '2026-12-04' as BusinessDate;

  test('AC-DASH-001 offline active-business dashboard metrics & attendance breakdown', () => {
    const snapshot = computeDashboardSnapshot({
      referenceToday: today,
      activeEmployeeCount: 5,
      todayAttendanceRows: [
        { status: 'PRESENT', isPaid: true },
        { status: 'PRESENT', isPaid: true },
        { status: 'PRESENT', isPaid: true },
        { status: 'ABSENT', isPaid: false },
      ],
      cumulativeNetByMethod: {
        CASH: 150_000, // +₹4,000 income - ₹1,000 expense - ₹1,500 cash advance = ₹1,500 cash
        UPI: 0,
        BANK: 0,
        CARD: 0,
      },
      todayTotals: {
        paymentAggregates: [
          { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 400_000 },
          { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 100_000 },
          {
            paymentMethod: 'CASH',
            direction: 'OUTFLOW',
            sourceType: 'SALARY_ADVANCE',
            totalPaise: 150_000,
          },
        ],
        activeIncomePaise: 400_000,
        nonSalaryExpensePaise: 100_000,
        paidSalaryExpensePaise: 0,
      },
      monthTotals: {
        paymentAggregates: [
          { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 400_000 },
          { paymentMethod: 'CASH', direction: 'OUTFLOW', sourceType: 'EXPENSE', totalPaise: 100_000 },
          {
            paymentMethod: 'CASH',
            direction: 'OUTFLOW',
            sourceType: 'SALARY_ADVANCE',
            totalPaise: 150_000,
          },
        ],
        activeIncomePaise: 400_000,
        nonSalaryExpensePaise: 100_000,
        paidSalaryExpensePaise: 0,
      },
      payableSalariesPaise: 0,
      openAdvanceCount: 1,
      openAdvanceOutstandingPaise: 150_000,
      recentActivities: [
        {
          id: 'act-1',
          activityType: 'INCOME',
          direction: 'INFLOW',
          title: 'Daily Counter Sales',
          subtitle: 'Retail Sales',
          paymentMethod: 'CASH',
          amountPaise: 400_000,
          transactionDate: today,
          createdAtUtc: '2026-12-04T09:00:00.000Z',
          status: 'ACTIVE',
        },
        {
          id: 'act-2',
          activityType: 'EXPENSE',
          direction: 'OUTFLOW',
          title: 'Shop Electricity',
          subtitle: 'Utilities',
          paymentMethod: 'CASH',
          amountPaise: 100_000,
          transactionDate: today,
          createdAtUtc: '2026-12-04T10:00:00.000Z',
          status: 'ACTIVE',
        },
        {
          id: 'act-3',
          activityType: 'SALARY_ADVANCE',
          direction: 'OUTFLOW',
          title: 'Advance: Kiran',
          subtitle: null,
          paymentMethod: 'CASH',
          amountPaise: 150_000,
          transactionDate: today,
          createdAtUtc: '2026-12-04T11:00:00.000Z',
          status: 'ACTIVE',
        },
      ],
    });

    expect(snapshot.hasEmptyBusinessData).toBe(false);
    expect(snapshot.monthStartDate).toBe('2026-12-01');
    expect(snapshot.attendance).toEqual({
      referenceDate: '2026-12-04',
      activeEmployeeCount: 5,
      markedCount: 4,
      unmarkedCount: 1,
      presentCount: 3,
      absentCount: 1,
      halfDayCount: 0,
      leaveCount: 0,
      paidLeaveCount: 0,
      unpaidLeaveCount: 0,
      holidayCount: 0,
    });
    expect(snapshot.openAdvances).toEqual({
      openAdvanceCount: 1,
      totalOutstandingPaise: 150_000,
    });
    // FIN-REC-001 divergence: Cash Balance is ₹1,500 while Cash-Basis Net Profit is ₹3,000!
    expect(snapshot.todaySummary.physicalCashBalancePaise).toBe(150_000);
    expect(snapshot.monthSummary.finRec.cashBasisNetProfitPaise).toBe(300_000);
    expect(snapshot.monthSummary.finRec.operatingSurplusPaise).toBe(300_000);
    expect(snapshot.recentActivities.map((a) => a.id)).toEqual(['act-3', 'act-2', 'act-1']);
  });

  test('FIN-REC-001 preserves separation across owner cash deposits, advances, and unpaid finalized Payable Salaries', () => {
    const snapshot = computeDashboardSnapshot({
      referenceToday: today,
      activeEmployeeCount: 2,
      todayAttendanceRows: [
        { status: 'LEAVE', isPaid: true },
        { status: 'LEAVE', isPaid: false },
      ],
      cumulativeNetByMethod: {
        CASH: 2_500_000, // Opening Cash ₹20,000 + ₹10,000 cash sales - ₹5,000 cash advance
        UPI: 500_000, // ₹5,000 UPI sales
        BANK: -300_000, // ₹3,000 paid salary via Bank
        CARD: 0,
      },
      todayTotals: {
        paymentAggregates: [
          { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 1_000_000 },
          { paymentMethod: 'UPI', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 500_000 },
          {
            paymentMethod: 'BANK',
            direction: 'OUTFLOW',
            sourceType: 'EXPENSE',
            totalPaise: 300_000,
          },
        ],
        activeIncomePaise: 1_500_000,
        nonSalaryExpensePaise: 0,
        paidSalaryExpensePaise: 300_000,
      },
      monthTotals: {
        paymentAggregates: [
          {
            paymentMethod: 'CASH',
            direction: 'INFLOW',
            sourceType: 'CASH_ADJUSTMENT',
            totalPaise: 2_000_000,
          },
          { paymentMethod: 'CASH', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 1_000_000 },
          { paymentMethod: 'UPI', direction: 'INFLOW', sourceType: 'INCOME', totalPaise: 500_000 },
          {
            paymentMethod: 'CASH',
            direction: 'OUTFLOW',
            sourceType: 'SALARY_ADVANCE',
            totalPaise: 500_000,
          },
          {
            paymentMethod: 'BANK',
            direction: 'OUTFLOW',
            sourceType: 'EXPENSE',
            totalPaise: 300_000,
          },
        ],
        activeIncomePaise: 1_500_000, // ₹15,000
        nonSalaryExpensePaise: 200_000, // ₹2,000
        paidSalaryExpensePaise: 300_000, // ₹3,000 paid via Bank
      },
      payableSalariesPaise: 1_200_000, // ₹12,000 unpaid finalized payroll
      openAdvanceCount: 1,
      openAdvanceOutstandingPaise: 500_000,
      recentActivities: [],
    });

    // Physical cash reflects Opening Cash & Salary Advance, unlike Net Profit
    expect(snapshot.monthSummary.physicalCashBalancePaise).toBe(2_500_000);
    // Operating Surplus & Cash-Basis Net Profit exclude Opening Cash, Advances, and UNPAID Payable Salaries
    expect(snapshot.monthSummary.finRec.operatingSurplusPaise).toBe(1_000_000); // 15k - (2k + 3k)
    expect(snapshot.monthSummary.finRec.cashBasisNetProfitPaise).toBe(1_000_000);
    expect(snapshot.monthSummary.finRec.payableSalariesPaise).toBe(1_200_000);
    expect(snapshot.monthSummary.channelClosingNetPaise).toEqual({
      cashPaise: 2_500_000,
      upiPaise: 500_000,
      bankPaise: -300_000,
      cardPaise: 0,
    });
    expect(snapshot.attendance.paidLeaveCount).toBe(1);
    expect(snapshot.attendance.unpaidLeaveCount).toBe(1);
  });

  test('returns clean zeroed metrics and hasEmptyBusinessData = true for a brand new business', () => {
    const snapshot = computeDashboardSnapshot({
      referenceToday: today,
      activeEmployeeCount: 0,
      todayAttendanceRows: [],
      cumulativeNetByMethod: {},
      todayTotals: {
        paymentAggregates: [],
        activeIncomePaise: 0,
        nonSalaryExpensePaise: 0,
        paidSalaryExpensePaise: 0,
      },
      monthTotals: {
        paymentAggregates: [],
        activeIncomePaise: 0,
        nonSalaryExpensePaise: 0,
        paidSalaryExpensePaise: 0,
      },
      payableSalariesPaise: 0,
      openAdvanceCount: 0,
      openAdvanceOutstandingPaise: 0,
      recentActivities: [],
    });

    expect(snapshot.hasEmptyBusinessData).toBe(true);
    expect(snapshot.attendance.unmarkedCount).toBe(0);
    expect(snapshot.todaySummary.physicalCashBalancePaise).toBe(0);
    expect(snapshot.monthSummary.finRec.cashBasisNetProfitPaise).toBe(0);
    expect(snapshot.recentActivities).toEqual([]);
  });

  test('filters reversed/deleted rows and caps sorted recent activities to 10 items', () => {
    const raw: DashboardRecentActivityInput[] = [];
    for (let i = 1; i <= 12; i++) {
      raw.push({
        id: `inc-${String(i).padStart(2, '0')}`,
        activityType: 'INCOME',
        direction: 'INFLOW',
        title: `Sale #${i}`,
        subtitle: null,
        paymentMethod: 'UPI',
        amountPaise: i * 1000,
        transactionDate: '2026-12-04' as BusinessDate,
        createdAtUtc: `2026-12-04T${String(i).padStart(2, '0')}:00:00.000Z`,
        status: i === 12 ? 'REVERSED' : i === 11 ? 'DELETED' : 'ACTIVE',
      });
    }
    raw.push({
      id: 'exp-older',
      activityType: 'EXPENSE',
      direction: 'OUTFLOW',
      title: 'Earlier Rent',
      subtitle: 'Rent',
      paymentMethod: 'BANK',
      amountPaise: 50_000,
      transactionDate: '2026-12-03' as BusinessDate,
      createdAtUtc: '2026-12-03T18:00:00.000Z',
      status: 'ACTIVE',
    });

    const normalized = normalizeRecentDashboardActivities(raw, 10);
    expect(normalized).toHaveLength(10);
    expect(normalized[0].id).toBe('inc-10');
    expect(normalized[9].id).toBe('inc-01');
  });

  test('counts all attendance variants cleanly without throwing on valid statuses', () => {
    const summary = computeDashboardAttendanceSummary({
      referenceDate: today,
      activeEmployeeCount: 7,
      todayRows: [
        { status: 'PRESENT', isPaid: true },
        { status: 'HALF_DAY', isPaid: true },
        { status: 'HOLIDAY', isPaid: true },
        { status: 'LEAVE', isPaid: true },
        { status: 'LEAVE', isPaid: false },
      ],
    });
    expect(summary.markedCount).toBe(5);
    expect(summary.unmarkedCount).toBe(2);
    expect(summary.halfDayCount).toBe(1);
    expect(summary.holidayCount).toBe(1);
    expect(summary.leaveCount).toBe(2);
  });
});
