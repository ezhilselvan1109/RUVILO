import crypto from 'node:crypto';
import { toMoneyPaise } from '@core/domain/MoneyPaise';
import {
  DomainRuleError,
  TenantIsolationError,
  ValidationError,
} from '@core/errors/AppError';
import { useSessionStore } from '@core/session/SessionStore';
import { MigrationRunner } from '@database/MigrationRunner';
import { TransactionManager } from '@database/TransactionManager';
import { APP_MIGRATIONS } from '@database/migrations';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { SQLiteSalaryStructureRepository } from '@features/salary/repositories/SalaryStructureRepository';
import { SalaryUseCases } from '@features/salary/use-cases/SalaryUseCases';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

async function setupHarness() {
  const conn = new NodeSQLiteConnection(':memory:');
  await conn.execAsync('PRAGMA foreign_keys = ON;');
  const txManager = new TransactionManager(conn);
  const runner = new MigrationRunner(conn, txManager, APP_MIGRATIONS);
  await runner.runPendingMigrations();

  const random16 = async () => new Uint8Array(crypto.randomBytes(16));
  const ownerRepo = new SQLiteOwnerRepository(conn, txManager);
  const businessRepo = new SQLiteBusinessRepository(conn, txManager, random16);
  const employeeRepo = new SQLiteEmployeeRepository(conn, txManager);
  const salaryRepo = new SQLiteSalaryStructureRepository(conn, txManager);

  const ownerUseCases = new OwnerUseCases(ownerRepo, businessRepo, undefined, random16);
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const salaryUseCases = new SalaryUseCases(salaryRepo, random16);

  useSessionStore.getState().resetSessionState();

  return {
    conn,
    txManager,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    salaryUseCases,
  };
}

describe('Feature 5 — Salary Configuration & Revision History Integration (SQLite, OD-003, OD-011, Isolation)', () => {
  test('supports all 4 salary types offline and preserves OD-003 / OD-011 defaults (AC-SALARY-001)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, salaryUseCases } =
      await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Salary' });
      const biz = await businessUseCases.createBusiness({
        name: 'Metro Traders',
        businessType: 'Retail Shop',
      });

      const empMonthly = await employeeUseCases.createEmployee({
        fullName: 'Kiran Monthly',
        employeeCode: 'M-01',
        joiningDate: '2026-01-01',
      });
      const empDaily = await employeeUseCases.createEmployee({
        fullName: 'Ravi Daily',
        employeeCode: 'D-01',
        joiningDate: '2026-01-01',
      });
      const empHourly = await employeeUseCases.createEmployee({
        fullName: 'Sita Hourly',
        employeeCode: 'H-01',
        joiningDate: '2026-01-01',
      });
      const empFixed = await employeeUseCases.createEmployee({
        fullName: 'Arjun Fixed',
        employeeCode: 'F-01',
        joiningDate: '2026-01-01',
      });

      const monthly = await salaryUseCases.upsertSalaryStructure({
        employeeId: empMonthly.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 1500000,
        allowancesPaise: 200000,
        standardDeductionsPaise: 50000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 15000,
        effectiveFromDate: '2026-01-01',
      });
      expect(monthly.isRevision).toBe(false);
      expect(monthly.structure.businessId).toBe(biz.id);
      expect(monthly.structure.prorationBasis).toBe('CALENDAR_DAYS');
      expect(monthly.structure.currentVersion).toBe(1);

      const daily = await salaryUseCases.upsertSalaryStructure({
        employeeId: empDaily.id,
        salaryType: 'DAILY',
        baseAmountPaise: 80000,
        halfDayRatioBps: 6000,
        overtimeRateType: 'MANUAL',
        effectiveFromDate: '2026-01-01',
      });
      expect(daily.structure.prorationBasis).toBe('NONE');
      expect(daily.structure.overtimeRateValue).toBe(0);

      const hourly = await salaryUseCases.upsertSalaryStructure({
        employeeId: empHourly.id,
        salaryType: 'HOURLY',
        baseAmountPaise: 25000,
        overtimeRateType: 'MULTIPLIER',
        overtimeRateValue: 15000,
        standardWorkMinutesPerDay: 540,
        effectiveFromDate: '2026-01-01',
      });
      expect(hourly.structure.salaryType).toBe('HOURLY');
      expect(hourly.structure.prorationBasis).toBe('NONE');
      expect(hourly.structure.overtimeRateValue).toBe(15000);
      expect(hourly.structure.standardWorkMinutesPerDay).toBe(540);
      expect(hourly.revision.standardWorkMinutesPerDay).toBe(540);

      const fixed = await salaryUseCases.upsertSalaryStructure({
        employeeId: empFixed.id,
        salaryType: 'FIXED',
        baseAmountPaise: 2500000,
        effectiveFromDate: '2026-01-01',
      });
      // OD-003: Fixed defaults to NONE (no automatic absence proration) & 480 standard min/day
      expect(fixed.structure.prorationBasis).toBe('NONE');
      expect(fixed.structure.halfDayRatioBps).toBe(5000);
      expect(fixed.structure.overtimeRateType).toBe('NONE');
      expect(fixed.structure.standardWorkMinutesPerDay).toBe(480);

      // Employee detail reflects initial revision count cleanly
      const empDetail = await employeeUseCases.getEmployeeDetail(empMonthly.id);
      expect(empDetail.history.salaryStructureCount).toBe(1);
    } finally {
      await conn.closeAsync();
    }
  });

  test('maintains multi-version salary revision history, resolves effective dates accurately, rejects overlapping dates, and never mutates finalized payroll snapshots (AC-SALARY-002)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, salaryUseCases } =
      await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Revision' });
      const biz = await businessUseCases.createBusiness({
        name: 'Precision Textiles',
        businessType: 'Wholesale & Trading',
      });
      const kiran = await employeeUseCases.createEmployee({
        fullName: 'Kiran',
        employeeCode: 'TX-01',
        joiningDate: '2025-12-01',
      });

      // v1: Monthly 15,000 effective 2026-01-01
      await salaryUseCases.upsertSalaryStructure({
        employeeId: kiran.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 1500000,
        allowancesPaise: 100000,
        standardDeductionsPaise: 25000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 10000,
        effectiveFromDate: '2026-01-01',
      });

      // Seed finalized January 2026 payroll period & frozen snapshot with 15,000 base salary
      const ts = '2026-02-01T08:00:00.000Z';
      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-jan26', ?, ?, 'January 2026', '2026-01-01', '2026-01-31', 'FINALIZED', ?, ?, ?);`,
        [biz.id, useSessionStore.getState().activeOwnerId!, ts, ts, ts]
      );
      await conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days, overtime_minutes,
          basic_earned_paise, overtime_pay_paise, gross_pay_paise, unpaid_deduction_paise, standard_deduction_paise,
          controlled_adjustment_paise, manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pi-jan26', ?, 'pp-jan26', ?, 'Kiran', 'TX-01', 'MONTHLY', 1500000, 100000, 25000,
          5000, 'FIXED_HOURLY', 10000, 'CALENDAR_DAYS',
          31, 0, 0, 0, 0, 0, 0, 1500000, 0, 1600000, 0, 25000, 0, 0, 0, 1575000, 0, 'FINALIZED', ?, ?, ?);`,
        [biz.id, kiran.id, ts, ts, ts]
      );

      const snapshotBefore = await conn.getFirstAsync<Record<string, unknown>>(
        `SELECT * FROM payroll_items WHERE id = 'pi-jan26';`
      );

      // Attempting backdated overlap into finalized January 2026 period must fail (FR-SALARY-002)
      await expect(
        salaryUseCases.upsertSalaryStructure({
          employeeId: kiran.id,
          salaryType: 'MONTHLY',
          baseAmountPaise: 1800000,
          effectiveFromDate: '2026-01-15',
        })
      ).rejects.toThrow(DomainRuleError);

      // Attempting same effective_from_date as v1 must fail
      await expect(
        salaryUseCases.upsertSalaryStructure({
          employeeId: kiran.id,
          salaryType: 'MONTHLY',
          baseAmountPaise: 1800000,
          effectiveFromDate: '2026-01-01',
        })
      ).rejects.toThrow(ValidationError);

      // v2: Monthly 18,000 effective 2026-02-01 (closes v1 at 2026-01-31)
      const v2 = await salaryUseCases.upsertSalaryStructure({
        employeeId: kiran.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
        allowancesPaise: 150000,
        standardDeductionsPaise: 25000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 12000,
        effectiveFromDate: '2026-02-01',
      });
      expect(v2.isRevision).toBe(true);
      expect(v2.structure.currentVersion).toBe(2);

      // Attempting overlapping revision earlier than v2 (2026-01-20 or 2026-02-01) fails
      await expect(
        salaryUseCases.upsertSalaryStructure({
          employeeId: kiran.id,
          salaryType: 'MONTHLY',
          baseAmountPaise: 2000000,
          effectiveFromDate: '2026-02-01',
        })
      ).rejects.toThrow(ValidationError);

      // v3: Fixed 22,000 effective 2026-04-15 (closes v2 at 2026-04-14)
      const v3 = await salaryUseCases.upsertSalaryStructure({
        employeeId: kiran.id,
        salaryType: 'FIXED',
        baseAmountPaise: 2200000,
        allowancesPaise: 0,
        standardDeductionsPaise: 0,
        prorationBasis: 'NONE',
        effectiveFromDate: '2026-04-15',
      });
      expect(v3.structure.currentVersion).toBe(3);

      // Verify full immutable revision history timeline
      const history = await salaryUseCases.getSalaryRevisionHistory(kiran.id);
      expect(history).toHaveLength(3);
      expect(history[0].versionNumber).toBe(3);
      expect(history[0].effectiveFromDate).toBe('2026-04-15');
      expect(history[0].effectiveToDate).toBeNull();
      expect(history[0].baseAmountPaise).toBe(toMoneyPaise(2200000));

      expect(history[1].versionNumber).toBe(2);
      expect(history[1].effectiveFromDate).toBe('2026-02-01');
      expect(history[1].effectiveToDate).toBe('2026-04-14');
      expect(history[1].baseAmountPaise).toBe(toMoneyPaise(1800000));

      expect(history[2].versionNumber).toBe(1);
      expect(history[2].effectiveFromDate).toBe('2026-01-01');
      expect(history[2].effectiveToDate).toBe('2026-01-31');
      expect(history[2].baseAmountPaise).toBe(toMoneyPaise(1500000));
      expect(history[2].allowancesPaise).toBe(toMoneyPaise(100000));

      // Historical business-date lookups return exact version active on each date
      expect(await salaryUseCases.getEffectiveSalaryForDate(kiran.id, '2025-12-31')).toBeNull();
      expect((await salaryUseCases.getEffectiveSalaryForDate(kiran.id, '2026-01-15'))?.baseAmountPaise).toBe(
        toMoneyPaise(1500000)
      );
      expect((await salaryUseCases.getEffectiveSalaryForDate(kiran.id, '2026-01-31'))?.versionNumber).toBe(1);
      expect((await salaryUseCases.getEffectiveSalaryForDate(kiran.id, '2026-02-01'))?.baseAmountPaise).toBe(
        toMoneyPaise(1800000)
      );
      expect((await salaryUseCases.getEffectiveSalaryForDate(kiran.id, '2026-04-14'))?.versionNumber).toBe(2);
      expect((await salaryUseCases.getEffectiveSalaryForDate(kiran.id, '2026-04-15'))?.baseAmountPaise).toBe(
        toMoneyPaise(2200000)
      );
      expect((await salaryUseCases.getEffectiveSalaryForDate(kiran.id, '2026-12-01'))?.versionNumber).toBe(3);

      // Finalized January 2026 payroll snapshot remained 100% immutable
      const snapshotAfter = await conn.getFirstAsync<Record<string, unknown>>(
        `SELECT * FROM payroll_items WHERE id = 'pi-jan26';`
      );
      expect(snapshotAfter).toEqual(snapshotBefore);
    } finally {
      await conn.closeAsync();
    }
  });

  test('enforces cross-owner isolation, cross-business isolation, inactive employee guards, archived business read-only rules, and transaction rollback', async () => {
    const { conn, txManager, ownerUseCases, businessUseCases, employeeUseCases, salaryUseCases } =
      await setupHarness();
    try {
      await expect(salaryUseCases.getEmployeeSalaryOverview('missing')).rejects.toThrow(
        TenantIsolationError
      );

      const ownerA = await ownerUseCases.createOwner({ displayName: 'Owner A' });
      const bizA1 = await businessUseCases.createBusiness({
        name: 'Biz A1',
        businessType: 'Retail Shop',
      });
      const bizA2 = await businessUseCases.createBusiness({
        name: 'Biz A2',
        businessType: 'Service Business',
        activateImmediately: false,
      });
      const empA1 = await employeeUseCases.createEmployee({
        fullName: 'Meera A1',
        employeeCode: 'MA-01',
        joiningDate: '2026-01-01',
      });

      await salaryUseCases.upsertSalaryStructure({
        employeeId: empA1.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 1200000,
        effectiveFromDate: '2026-01-01',
      });

      // Switch to Biz A2 -> cannot inspect or revise Biz A1 employee salary
      await businessUseCases.switchActiveBusiness(bizA2.id);
      await expect(salaryUseCases.getEmployeeSalaryOverview(empA1.id)).rejects.toThrow(
        DomainRuleError
      );
      await expect(
        salaryUseCases.upsertSalaryStructure({
          employeeId: empA1.id,
          salaryType: 'FIXED',
          baseAmountPaise: 1400000,
          effectiveFromDate: '2026-02-01',
        })
      ).rejects.toThrow(DomainRuleError);

      // Switch to Owner B -> cross-owner isolation blocks access
      await ownerUseCases.createOwner({ displayName: 'Owner B' });
      await businessUseCases.createBusiness({ name: 'Biz B1', businessType: 'Retail Shop' });
      await expect(salaryUseCases.getSalaryRevisionHistory(empA1.id)).rejects.toThrow(
        DomainRuleError
      );

      // Return to Owner A -> Biz A1, deactivate Meera A1
      await ownerUseCases.switchActiveOwner(ownerA.id);
      await businessUseCases.switchActiveBusiness(bizA1.id);
      await employeeUseCases.deactivateEmployee(empA1.id, '2026-02-15');

      // Inactive employee retains historical salary readability, while mutations are blocked
      const inactiveOverview = await salaryUseCases.getEmployeeSalaryOverview(empA1.id);
      expect(inactiveOverview.currentStructure?.baseAmountPaise).toBe(toMoneyPaise(1200000));
      expect(inactiveOverview.history).toHaveLength(1);

      await expect(
        salaryUseCases.upsertSalaryStructure({
          employeeId: empA1.id,
          salaryType: 'MONTHLY',
          baseAmountPaise: 1500000,
          effectiveFromDate: '2026-03-01',
        })
      ).rejects.toThrow(DomainRuleError);

      // Reactivate -> verify DB rollback leaves salary tables untouched if transaction aborts
      await employeeUseCases.reactivateEmployee(empA1.id);
      await expect(
        txManager.runInTransaction(async (txConn) => {
          await txConn.runAsync(
            `UPDATE salary_structures SET base_amount_paise = 9999999 WHERE employee_id = ?;`,
            [empA1.id]
          );
          throw new Error('Simulated mid-transaction crash');
        })
      ).rejects.toThrow('Simulated mid-transaction crash');

      const postRollback = await salaryUseCases.getEmployeeSalaryOverview(empA1.id);
      expect(postRollback.currentStructure?.baseAmountPaise).toBe(toMoneyPaise(1200000));

      // Archive Biz A1 -> read allowed, writes blocked per OD-001
      await businessUseCases.archiveBusiness(bizA1.id);
      useSessionStore.getState().setActiveBusiness(bizA1.id, bizA1.name, bizA1.currencyCode);
      const archivedOverview = await salaryUseCases.getEmployeeSalaryOverview(empA1.id);
      expect(archivedOverview.isArchivedBusiness).toBe(true);
      expect(archivedOverview.history).toHaveLength(1);
      await expect(
        salaryUseCases.upsertSalaryStructure({
          employeeId: empA1.id,
          salaryType: 'MONTHLY',
          baseAmountPaise: 1600000,
          effectiveFromDate: '2026-03-01',
        })
      ).rejects.toThrow(DomainRuleError);
    } finally {
      await conn.closeAsync();
    }
  });
});
