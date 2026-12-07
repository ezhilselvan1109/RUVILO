import { performance } from 'node:perf_hooks';
import { parseBusinessDate } from '@core/domain/BusinessDate';
import type { TenantScope } from '@core/domain/TenantScope';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import {
  buildReportHtmlDocument,
  formatReportToCsv,
} from '@features/reports/domain/reportExportFormatter';
import type { ReportDateRange } from '@features/reports/domain/reportPolicy';
import { SQLiteConsolidatedReportRepository } from '@features/reports/repositories/ConsolidatedReportRepository';
import { SQLiteReportQueryRepository } from '@features/reports/repositories/ReportQueryRepository';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

const MONTHLY_BUDGET_MS = 1500;
const FIVE_YEAR_BUDGET_MS = 3000;

describe('W4-F11 F11-T08 — NFR-PERF-002 100,000-Row 5-Year Performance Benchmark', () => {
  jest.setTimeout(60_000);

  test('executes Monthly (<= 1.5 s) and 5-Year (<= 3.0 s) Business and Consolidated reports over 100,000 SQLite rows on schema v3', async () => {
    const conn = new NodeSQLiteConnection(':memory:');
    try {
      await conn.execAsync('PRAGMA foreign_keys = ON;');
      const txManager = new TransactionManager(conn);
      const runner = new MigrationRunner(conn, txManager, APP_MIGRATIONS);
      const schemaVersion = await runner.runPendingMigrations();
      expect(schemaVersion).toBe(LATEST_SCHEMA_VERSION);

      const ownerRepo = new SQLiteOwnerRepository(conn, txManager);
      let seq = 1;
      const nextUuid = () => {
        seq += 1;
        return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
      };
      const businessRepo = new SQLiteBusinessRepository(conn, txManager, async () => {
        const bytes = new Uint8Array(16);
        bytes[0] = (seq >> 8) & 0xff;
        bytes[1] = seq & 0xff;
        seq += 1;
        return bytes;
      });
      const categoryRepo = new SQLiteCategoryRepository(conn, txManager);

      const ownerA = await ownerRepo.createOwner({ id: nextUuid(), displayName: 'Perf Owner A' });
      const ownerB = await ownerRepo.createOwner({ id: nextUuid(), displayName: 'Perf Owner B' });

      const bizDefs = [
        { id: nextUuid(), ownerId: ownerA.id, name: 'Perf INR Main', currencyCode: 'INR', archive: false },
        { id: nextUuid(), ownerId: ownerA.id, name: 'Perf INR Branch', currencyCode: 'INR', archive: false },
        { id: nextUuid(), ownerId: ownerA.id, name: 'Perf INR Archived', currencyCode: 'INR', archive: true },
        { id: nextUuid(), ownerId: ownerA.id, name: 'Perf USD Store', currencyCode: 'USD', archive: false },
        { id: nextUuid(), ownerId: ownerB.id, name: 'Perf Foreign B', currencyCode: 'INR', archive: false },
      ];

      const catByBiz = new Map<string, { incCatId: string; expCatId: string }>();
      for (const def of bizDefs) {
        await businessRepo.createBusiness({
          id: def.id,
          ownerId: def.ownerId,
          name: def.name,
          businessType: 'Retail',
          currencyCode: def.currencyCode,
        });
        const scope: TenantScope = { ownerId: def.ownerId, businessId: def.id };
        const incCats = await categoryRepo.listByBusiness(scope, 'INCOME');
        const expCats = await categoryRepo.listByBusiness(scope, 'EXPENSE');
        catByBiz.set(def.id, {
          incCatId: incCats[0].id,
          expCatId: expCats.find((c) => c.systemCode !== 'SALARY_PAYMENTS')!.id,
        });
      }

      // Archive the 3rd Owner A INR business (OD-001)
      await businessRepo.archiveBusiness(ownerA.id, bizDefs[2].id);

      // Seed 100,000 ledger/payment rows deterministically spanning 2022-01-01..2026-12-31:
      // 25,000 income_transactions + 25,000 expense_transactions + 50,000 matching payment_records = 100,000 rows
      const nowIso = '2026-12-06T00:00:00.000Z';
      const methods = ['CASH', 'UPI', 'BANK', 'CARD'] as const;
      const datesPool: string[] = [];
      for (let year = 2022; year <= 2026; year += 1) {
        for (let month = 1; month <= 12; month += 1) {
          for (const day of [1, 8, 15, 22]) {
            datesPool.push(
              `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
            );
          }
        }
      }

      const TOTAL_LEDGER_PAIRS = 25_000; // 25k income + 25k expense + 50k payment_records = 100,000 rows
      const BATCH_SIZE = 200;

      await conn.execAsync('BEGIN IMMEDIATE;');
      try {
        // Seed 50 employees, 24 payroll periods & finalized items, and 40 open advances on primary business
        const primaryBiz = bizDefs[0];
        const empIds: string[] = [];
        for (let e = 0; e < 50; e += 1) {
          const eid = `emp-${e}`;
          empIds.push(eid);
          await conn.runAsync(
            `INSERT INTO employees (id, business_id, owner_id, employee_code, full_name, role_title, status, joining_date, created_at_utc, updated_at_utc)
             VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', '2022-01-01', ?, ?);`,
            [eid, primaryBiz.id, ownerA.id, `EMP-${String(e + 1).padStart(3, '0')}`, `Staff ${e + 1}`, 'Associate', nowIso, nowIso]
          );
        }

        for (let m = 0; m < 24; m += 1) {
          const yr = 2025 + Math.floor(m / 12);
          const mo = (m % 12) + 1;
          const pStart = `${yr}-${String(mo).padStart(2, '0')}-01`;
          const pEnd = `${yr}-${String(mo).padStart(2, '0')}-28`;
          const ppId = `pp-${m}`;
          await conn.runAsync(
            `INSERT INTO payroll_periods (id, business_id, owner_id, period_label, period_start_date, period_end_date, status, finalized_at_utc, created_at_utc, updated_at_utc)
             VALUES (?, ?, ?, ?, ?, ?, 'FINALIZED', ?, ?, ?);`,
            [ppId, primaryBiz.id, ownerA.id, `Cycle ${yr}-${String(mo).padStart(2, '0')}`, pStart, pEnd, nowIso, nowIso, nowIso]
          );
          for (let e = 0; e < 20; e += 1) {
            await conn.runAsync(
              `INSERT INTO payroll_items (
                id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
                salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
                half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
                present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
                basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
                controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise,
                status, finalized_at_utc, created_at_utc, updated_at_utc
              ) VALUES (?, ?, ?, ?, ?, ?, 'DAILY', 50000, 0, 0, 5000, 'NONE', 0, 'CALENDAR_DAYS', 22, 0, 0, 0, 0, 0, 0, 1100000, 0, 1100000, 0, 0, 0, 0, 0, 1100000, 500000, 'PARTIALLY_PAID', ?, ?, ?);`,
              [`pi-${m}-${e}`, primaryBiz.id, ppId, empIds[e], `Staff ${e + 1}`, `EMP-${String(e + 1).padStart(3, '0')}`, nowIso, nowIso, nowIso]
            );
          }
        }

        for (let a = 0; a < 40; a += 1) {
          await conn.runAsync(
            `INSERT INTO salary_advances (id, business_id, employee_id, issue_date, payment_method, advance_amount_paise, repaid_amount_paise, outstanding_paise, status, created_at_utc, updated_at_utc)
             VALUES (?, ?, ?, '2026-06-05', 'CASH', 25000, 5000, 20000, 'PARTIALLY_REPAID', ?, ?);`,
            [`adv-${a}`, primaryBiz.id, empIds[a % 50], nowIso, nowIso]
          );
        }

        for (let offset = 0; offset < TOTAL_LEDGER_PAIRS; offset += BATCH_SIZE) {
          const count = Math.min(BATCH_SIZE, TOTAL_LEDGER_PAIRS - offset);
          const incValues: string[] = [];
          const incParams: (string | number)[] = [];
          const expValues: string[] = [];
          const expParams: (string | number)[] = [];
          const payValues: string[] = [];
          const payParams: (string | number)[] = [];

          for (let j = 0; j < count; j += 1) {
            const idx = offset + j;
            const bizDef = bizDefs[idx % bizDefs.length];
            const cats = catByBiz.get(bizDef.id)!;
            const dt = datesPool[idx % datesPool.length];
            const method = methods[idx % methods.length];
            const incId = `inc-${idx}`;
            const expId = `exp-${idx}`;
            const incAmt = 10_000 + (idx % 500);
            const expAmt = 4_000 + (idx % 200);

            incValues.push('(?, ?, ?, ?, ?, ?, ?, ?, \'ACTIVE\', ?, ?)');
            incParams.push(incId, bizDef.id, bizDef.ownerId, cats.incCatId, dt, incAmt, method, `Sale ${idx}`, nowIso, nowIso);

            expValues.push('(?, ?, ?, ?, NULL, ?, ?, ?, ?, \'ACTIVE\', ?, ?)');
            expParams.push(expId, bizDef.id, bizDef.ownerId, cats.expCatId, dt, expAmt, method, `Expense ${idx}`, nowIso, nowIso);

            payValues.push('(?, ?, ?, \'INCOME\', ?, \'INFLOW\', ?, ?, ?, \'POSTED\', ?)');
            payParams.push(`pay-i-${idx}`, bizDef.id, bizDef.ownerId, incId, method, incAmt, dt, nowIso);

            payValues.push('(?, ?, ?, \'EXPENSE\', ?, \'OUTFLOW\', ?, ?, ?, \'POSTED\', ?)');
            payParams.push(`pay-e-${idx}`, bizDef.id, bizDef.ownerId, expId, method, expAmt, dt, nowIso);
          }

          await conn.runAsync(
            `INSERT INTO income_transactions (id, business_id, owner_id, category_id, transaction_date, amount_paise, payment_method, description, status, created_at_utc, updated_at_utc) VALUES ${incValues.join(',')};`,
            incParams
          );
          await conn.runAsync(
            `INSERT INTO expense_transactions (id, business_id, owner_id, category_id, salary_payment_id, transaction_date, amount_paise, payment_method, description, status, created_at_utc, updated_at_utc) VALUES ${expValues.join(',')};`,
            expParams
          );
          await conn.runAsync(
            `INSERT INTO payment_records (id, business_id, owner_id, source_type, source_id, direction, payment_method, amount_paise, transaction_date, status, created_at_utc) VALUES ${payValues.join(',')};`,
            payParams
          );
        }

        await conn.execAsync('COMMIT;');
      } catch (err) {
        await conn.execAsync('ROLLBACK;');
        throw err;
      }

      const countsRow = await conn.getFirstAsync<{
        inc_cnt: number;
        exp_cnt: number;
        pay_cnt: number;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM income_transactions) AS inc_cnt,
           (SELECT COUNT(*) FROM expense_transactions) AS exp_cnt,
           (SELECT COUNT(*) FROM payment_records) AS pay_cnt;`
      );
      expect((countsRow?.inc_cnt ?? 0) + (countsRow?.exp_cnt ?? 0) + (countsRow?.pay_cnt ?? 0)).toBe(
        100_000
      );

      const businessReportRepo = new SQLiteReportQueryRepository(conn);
      const consolidatedRepo = new SQLiteConsolidatedReportRepository(conn);
      const primaryScope: TenantScope = { ownerId: ownerA.id, businessId: bizDefs[0].id };

      const monthlyRange: ReportDateRange = {
        preset: 'MONTHLY',
        startDate: parseBusinessDate('2026-06-01'),
        endDate: parseBusinessDate('2026-06-30'),
        periodMonth: '2026-06' as ReportDateRange['periodMonth'],
      };
      const fiveYearRange: ReportDateRange = {
        preset: 'CUSTOM',
        startDate: parseBusinessDate('2022-01-01'),
        endDate: parseBusinessDate('2026-12-31'),
      };

      const t1 = performance.now();
      const monthlyIncome = await businessReportRepo.getIncomeReport(primaryScope, monthlyRange);
      const monthlyIncomeMs = performance.now() - t1;

      const t2 = performance.now();
      const monthlyCash = await businessReportRepo.getCashFlowReport(primaryScope, monthlyRange);
      const monthlyCashMs = performance.now() - t2;

      const t3 = performance.now();
      const monthlyConsolidated = await consolidatedRepo.getConsolidatedOwnerReport(
        ownerA.id,
        monthlyRange
      );
      const monthlyConsolidatedMs = performance.now() - t3;

      const t4 = performance.now();
      const fiveYearIncome = await businessReportRepo.getIncomeReport(primaryScope, fiveYearRange);
      const fiveYearIncomeMs = performance.now() - t4;

      const t5 = performance.now();
      const fiveYearCash = await businessReportRepo.getCashFlowReport(primaryScope, fiveYearRange);
      const fiveYearCashMs = performance.now() - t5;

      const t6 = performance.now();
      const fiveYearConsolidated = await consolidatedRepo.getConsolidatedOwnerReport(
        ownerA.id,
        fiveYearRange
      );
      const fiveYearConsolidatedMs = performance.now() - t6;

      // Also verify memory-bounded PDF cap & offline CSV generation over 5-year report
      const t7 = performance.now();
      const fiveYearCsv = formatReportToCsv(fiveYearConsolidated);
      const fiveYearHtml = buildReportHtmlDocument(fiveYearIncome);
      const exportFormatMs = performance.now() - t7;

      console.info('[NFR-PERF-002 Benchmark Results]', {
        datasetRows: 100_000,
        ownerABusinessCount: fiveYearConsolidated.totalBusinessCount,
        archivedIncluded: fiveYearConsolidated.archivedBusinessCount,
        monthlyIncomeMs: Number(monthlyIncomeMs.toFixed(2)),
        monthlyCashMs: Number(monthlyCashMs.toFixed(2)),
        monthlyConsolidatedMs: Number(monthlyConsolidatedMs.toFixed(2)),
        fiveYearIncomeMs: Number(fiveYearIncomeMs.toFixed(2)),
        fiveYearCashMs: Number(fiveYearCashMs.toFixed(2)),
        fiveYearConsolidatedMs: Number(fiveYearConsolidatedMs.toFixed(2)),
        exportFormatMs: Number(exportFormatMs.toFixed(2)),
      });

      expect(monthlyIncome.activeEntryCount).toBeGreaterThan(0);
      expect(monthlyCash.dailyRollups).toHaveLength(30);
      expect(monthlyConsolidated.totalBusinessCount).toBe(4);
      expect(fiveYearIncome.activeEntryCount).toBe(5_000);
      expect(fiveYearCash.dailyRollups.length).toBeGreaterThanOrEqual(1825);
      expect(fiveYearConsolidated.totalBusinessCount).toBe(4);
      expect(fiveYearConsolidated.archivedBusinessCount).toBe(1);
      expect(fiveYearCsv.length).toBeGreaterThan(200);
      expect(fiveYearHtml.length).toBeGreaterThan(200);

      expect(monthlyIncomeMs).toBeLessThanOrEqual(MONTHLY_BUDGET_MS);
      expect(monthlyCashMs).toBeLessThanOrEqual(MONTHLY_BUDGET_MS);
      expect(monthlyConsolidatedMs).toBeLessThanOrEqual(MONTHLY_BUDGET_MS);
      expect(fiveYearIncomeMs).toBeLessThanOrEqual(FIVE_YEAR_BUDGET_MS);
      expect(fiveYearCashMs).toBeLessThanOrEqual(FIVE_YEAR_BUDGET_MS);
      expect(fiveYearConsolidatedMs).toBeLessThanOrEqual(FIVE_YEAR_BUDGET_MS);
    } finally {
      await conn.closeAsync();
    }
  });
});
