import crypto from 'node:crypto';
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

  const ownerUseCases = new OwnerUseCases(ownerRepo, businessRepo, undefined, random16);
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);

  useSessionStore.getState().resetSessionState();

  return {
    conn,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    employeeRepo,
  };
}

describe('Feature 3 — Employee Management Integration (SQLite & Tenant Isolation)', () => {
  test('registers employees offline, auto-generates codes, and isolates employee_code uniqueness per business (AC-EMPLOYEE-001)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases } = await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner A' });
      const biz1 = await businessUseCases.createBusiness({
        name: 'Shop One',
        businessType: 'Retail Shop',
      });
      const biz2 = await businessUseCases.createBusiness({
        name: 'Cafe Two',
        businessType: 'Restaurant & Cafe',
        activateImmediately: false,
      });

      const emp1 = await employeeUseCases.createEmployee({
        fullName: 'Kiran Kumar',
        roleTitle: 'Cashier',
        phone: '+91 98765 00001',
        joiningDate: '2026-10-01',
      });
      expect(emp1.employeeCode).toBe('EMP-001');
      expect(emp1.status).toBe('ACTIVE');
      expect(emp1.businessId).toBe(biz1.id);

      const emp2 = await employeeUseCases.createEmployee({
        fullName: 'Meena R',
        employeeCode: 'kiran_custom',
        joiningDate: '2026-10-15',
      });
      expect(emp2.employeeCode).toBe('KIRAN_CUSTOM');

      // Duplicate employee_code within the same business is rejected.
      await expect(
        employeeUseCases.createEmployee({
          fullName: 'Duplicate Attempt',
          employeeCode: 'EMP-001',
          joiningDate: '2026-11-01',
        })
      ).rejects.toThrow(DomainRuleError);

      // Identical employee_code in a separate business under the same owner succeeds.
      await businessUseCases.switchActiveBusiness(biz2.id);
      const biz2Emp = await employeeUseCases.createEmployee({
        fullName: 'Ravi B2',
        employeeCode: 'EMP-001',
        joiningDate: '2026-11-01',
      });
      expect(biz2Emp.businessId).toBe(biz2.id);
      expect(biz2Emp.employeeCode).toBe('EMP-001');

      const biz2List = await employeeUseCases.listEmployees({ status: 'ALL' });
      expect(biz2List.map((e) => e.fullName)).toEqual(['Ravi B2']);

      // Switching back to biz1 shows only biz1 staff.
      await businessUseCases.switchActiveBusiness(biz1.id);
      const biz1List = await employeeUseCases.listEmployees({ status: 'ALL' });
      expect(biz1List.map((e) => e.employeeCode)).toEqual(['EMP-001', 'KIRAN_CUSTOM']);
    } finally {
      await conn.closeAsync();
    }
  });

  test('edits employee metadata safely and guards joining date against finalized payroll periods (FR-EMPLOYEE-002)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases } = await setupHarness();
    try {
      const owner = await ownerUseCases.createOwner({ displayName: 'Owner Edit' });
      const biz = await businessUseCases.createBusiness({
        name: 'Textile Store',
        businessType: 'Retail Shop',
      });

      const emp = await employeeUseCases.createEmployee({
        fullName: 'Arun Verma',
        employeeCode: 'TX-10',
        joiningDate: '2026-01-01',
      });

      // Seed a finalized January 2026 payroll snapshot referencing the employee.
      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date, status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-jan', ?, ?, 'Jan 2026', '2026-01-01', '2026-01-31', 'FINALIZED', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z');`,
        [biz.id, owner.id]
      );
      await conn.runAsync(
        `INSERT INTO payroll_items (
          id, business_id, payroll_period_id, employee_id, employee_name_snapshot, employee_code_snapshot,
          salary_type_snapshot, base_amount_snapshot_paise, allowances_snapshot_paise, standard_deductions_snapshot_paise,
          half_day_ratio_bps_snapshot, overtime_rate_type_snapshot, overtime_rate_value_snapshot, proration_basis_snapshot,
          present_days, absent_days, half_days, paid_leave_days, unpaid_leave_days, holiday_days,
          overtime_minutes, basic_earned_paise, overtime_pay_paise, gross_pay_paise,
          unpaid_deduction_paise, standard_deduction_paise, controlled_adjustment_paise,
          manual_adjustment_paise, advance_deduction_paise, net_payable_paise, paid_paise, status,
          finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES (
          'pi-jan', ?, 'pp-jan', ?, 'Arun Verma', 'TX-10',
          'MONTHLY', 1500000, 0, 0, 5000, 'NONE', 0, 'CALENDAR_DAYS',
          26, 0, 0, 0, 0, 5, 0, 1500000, 0, 1500000, 0, 0, 0, 0, 0, 1500000, 1500000, 'FULLY_PAID',
          '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z'
        );`,
        [biz.id, emp.id]
      );

      // Updating name/role/phone updates current employee without touching historical snapshot text.
      const updated = await employeeUseCases.updateEmployee({
        employeeId: emp.id,
        fullName: 'Arun K Verma',
        employeeCode: 'TX-10',
        roleTitle: 'Senior Tailor',
        phone: '9999988888',
        joiningDate: '2026-01-01',
      });
      expect(updated.fullName).toBe('Arun K Verma');

      const snap = await conn.getFirstAsync<{ employee_name_snapshot: string }>(
        `SELECT employee_name_snapshot FROM payroll_items WHERE id = 'pi-jan';`
      );
      expect(snap?.employee_name_snapshot).toBe('Arun Verma');

      // Moving joining_date later across finalized payroll period is blocked.
      await expect(
        employeeUseCases.updateEmployee({
          employeeId: emp.id,
          fullName: 'Arun K Verma',
          employeeCode: 'TX-10',
          joiningDate: '2026-02-15',
        })
      ).rejects.toThrow(DomainRuleError);
    } finally {
      await conn.closeAsync();
    }
  });

  test('searches, filters, deactivates with exit date & history preservation, and reactivates (AC-EMPLOYEE-002)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases } = await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Lifecycle' });
      const biz = await businessUseCases.createBusiness({
        name: 'Depot Works',
        businessType: 'Wholesale & Trading',
      });

      const empA = await employeeUseCases.createEmployee({
        fullName: 'Kiran Rao',
        employeeCode: 'DEP-01',
        roleTitle: 'Dispatcher',
        phone: '9111122222',
        joiningDate: '2026-09-01',
      });
      await employeeUseCases.createEmployee({
        fullName: 'Priya % Admin',
        employeeCode: 'DEP-02',
        roleTitle: 'Accountant',
        joiningDate: '2026-09-05',
      });

      // Seed historical attendance & open advance for empA to verify AC-EMPLOYEE-002 preservation + open advance visibility.
      await conn.runAsync(
        `INSERT INTO attendance (
          id, business_id, employee_id, attendance_date, status, is_paid, overtime_minutes, created_at_utc, updated_at_utc
        ) VALUES ('att-1', ?, ?, '2026-10-01', 'PRESENT', 1, 0, '2026-10-01T10:00:00Z', '2026-10-01T10:00:00Z');`,
        [biz.id, empA.id]
      );
      await conn.runAsync(
        `INSERT INTO salary_advances (
          id, business_id, employee_id, issue_date, payment_method, advance_amount_paise,
          repaid_amount_paise, outstanding_paise, status, created_at_utc, updated_at_utc
        ) VALUES ('adv-1', ?, ?, '2026-10-02', 'CASH', 200000, 75000, 125000, 'PARTIALLY_REPAID', '2026-10-02T10:00:00Z', '2026-10-02T10:00:00Z');`,
        [biz.id, empA.id]
      );

      // Search handles special LIKE characters safely without SQL injection or wildcard leakage.
      const pctMatches = await employeeUseCases.listEmployees({ status: 'ALL', searchQuery: '%' });
      expect(pctMatches.map((e) => e.employeeCode)).toEqual(['DEP-02']);

      const roleMatches = await employeeUseCases.listEmployees({
        status: 'ACTIVE',
        searchQuery: 'dispatcher',
      });
      expect(roleMatches.map((e) => e.id)).toEqual([empA.id]);

      // Rejects exit date before joining date.
      await expect(employeeUseCases.deactivateEmployee(empA.id, '2026-08-31')).rejects.toThrow(
        ValidationError
      );

      // Deactivates cleanly while preserving history & open advance counts.
      const deactivated = await employeeUseCases.deactivateEmployee(empA.id, '2026-11-30');
      expect(deactivated.status).toBe('INACTIVE');
      expect(deactivated.exitDate).toBe('2026-11-30');

      const activeList = await employeeUseCases.listEmployees({ status: 'ACTIVE' });
      expect(activeList.map((e) => e.employeeCode)).toEqual(['DEP-02']);

      const detail = await employeeUseCases.getEmployeeDetail(empA.id);
      expect(detail.history.attendanceCount).toBe(1);
      expect(detail.history.openAdvanceCount).toBe(1);
      expect(detail.history.openAdvanceTotalPaise).toBe(125000);

      // Reactivate clears exit_date and restores employee to ACTIVE roster.
      const reactivated = await employeeUseCases.reactivateEmployee(empA.id);
      expect(reactivated.status).toBe('ACTIVE');
      expect(reactivated.exitDate).toBeNull();

      const counts = await employeeUseCases.getRosterCounts();
      expect(counts).toEqual({ total: 2, active: 2, inactive: 0 });
    } finally {
      await conn.closeAsync();
    }
  });

  test('enforces cross-owner isolation, contextless guard, and archived business read-only rules (OD-001)', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases } = await setupHarness();
    try {
      // Contextless calls fail closed.
      await expect(employeeUseCases.listEmployees()).rejects.toThrow(TenantIsolationError);

      await ownerUseCases.createOwner({ displayName: 'Owner Alpha' });
      const alphaBiz = await businessUseCases.createBusiness({
        name: 'Alpha Studio',
        businessType: 'Service Business',
      });
      const alphaEmp = await employeeUseCases.createEmployee({
        fullName: 'Alpha Staff',
        joiningDate: '2026-10-01',
      });

      // Switch to Owner Beta (activeBusinessId cleared cleanly).
      await ownerUseCases.createOwner({ displayName: 'Owner Beta' });
      await expect(employeeUseCases.listEmployees()).rejects.toThrow(TenantIsolationError);

      await businessUseCases.createBusiness({
        name: 'Beta Mart',
        businessType: 'Retail Shop',
      });
      // Owner Beta cannot read, edit, or deactivate Alpha's employee.
      expect(await employeeUseCases.listEmployees({ status: 'ALL' })).toEqual([]);
      await expect(employeeUseCases.getEmployeeDetail(alphaEmp.id)).rejects.toThrow(DomainRuleError);
      await expect(employeeUseCases.deactivateEmployee(alphaEmp.id)).rejects.toThrow(DomainRuleError);

      // Switch back to Owner Alpha and archive Alpha Studio (has alphaEmp child record -> OD-001).
      const owners = await ownerUseCases.listOwnersWithCounts();
      const alphaOwner = owners.find((o) => o.displayName === 'Owner Alpha')!;
      await ownerUseCases.switchActiveOwner(alphaOwner.id);
      await businessUseCases.archiveBusiness(alphaBiz.id);

      // Verify archived business blocks employee writes cleanly while remaining readable.
      useSessionStore.getState().setActiveBusiness(alphaBiz.id, alphaBiz.name, alphaBiz.currencyCode);
      expect((await employeeUseCases.listEmployees({ status: 'ALL' })).map((e) => e.id)).toEqual([
        alphaEmp.id,
      ]);
      await expect(
        employeeUseCases.createEmployee({
          fullName: 'Blocked On Archived',
          joiningDate: '2026-12-01',
        })
      ).rejects.toThrow(DomainRuleError);
      await expect(employeeUseCases.deactivateEmployee(alphaEmp.id)).rejects.toThrow(DomainRuleError);
    } finally {
      await conn.closeAsync();
    }
  });

  test('allocates unique auto employee codes under concurrent creation and protects explicit code collisions', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases } = await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Concurrent' });
      const biz1 = await businessUseCases.createBusiness({
        name: 'Warehouse A',
        businessType: 'Wholesale & Trading',
      });
      const biz2 = await businessUseCases.createBusiness({
        name: 'Warehouse B',
        businessType: 'Wholesale & Trading',
        activateImmediately: false,
      });

      // Fire 10 simultaneous creates without explicit employeeCode inside biz1.
      const created = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          employeeUseCases.createEmployee({
            fullName: `Concurrent Staff ${idx + 1}`,
            joiningDate: '2026-11-01',
          })
        )
      );

      expect(created).toHaveLength(10);
      const codes = created.map((e) => e.employeeCode).sort();
      expect(codes).toEqual([
        'EMP-001',
        'EMP-002',
        'EMP-003',
        'EMP-004',
        'EMP-005',
        'EMP-006',
        'EMP-007',
        'EMP-008',
        'EMP-009',
        'EMP-010',
      ]);
      expect((await employeeUseCases.getRosterCounts()).total).toBe(10);

      // Simultaneous duplicate explicit code requests: 1 succeeds, 1 rejects cleanly without corrupting DB.
      const dupResults = await Promise.allSettled([
        employeeUseCases.createEmployee({
          fullName: 'Explicit One',
          employeeCode: 'EXPLICIT-01',
          joiningDate: '2026-11-01',
        }),
        employeeUseCases.createEmployee({
          fullName: 'Explicit Two',
          employeeCode: 'EXPLICIT-01',
          joiningDate: '2026-11-01',
        }),
      ]);
      expect(dupResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejectedDup = dupResults.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );
      expect(rejectedDup).toHaveLength(1);
      expect(rejectedDup[0].reason).toBeInstanceOf(DomainRuleError);

      // Separate business maintains independent auto-code numbering from EMP-001.
      await businessUseCases.switchActiveBusiness(biz2.id);
      const biz2Created = await Promise.all([
        employeeUseCases.createEmployee({ fullName: 'B2 A', joiningDate: '2026-11-01' }),
        employeeUseCases.createEmployee({ fullName: 'B2 B', joiningDate: '2026-11-01' }),
        employeeUseCases.createEmployee({ fullName: 'B2 C', joiningDate: '2026-11-01' }),
      ]);
      expect(biz2Created.map((e) => e.employeeCode).sort()).toEqual([
        'EMP-001',
        'EMP-002',
        'EMP-003',
      ]);
      expect(biz1.id).not.toBe(biz2.id);
    } finally {
      await conn.closeAsync();
    }
  });

  test('enforces lifecycle state validation across activate, deactivate, exitDate omitted/present, and invalid exit dates', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases } = await setupHarness();
    try {
      await ownerUseCases.createOwner({ displayName: 'Owner Transitions' });
      await businessUseCases.createBusiness({
        name: 'Service Hub',
        businessType: 'Service Business',
      });

      const emp = await employeeUseCases.createEmployee({
        fullName: 'Sita Nair',
        employeeCode: 'SVC-01',
        joiningDate: '2026-09-01',
      });

      // Reactivating an already ACTIVE employee is rejected.
      await expect(employeeUseCases.reactivateEmployee(emp.id)).rejects.toThrow(DomainRuleError);

      // Malformed / non-existent / pre-joining exit dates are rejected cleanly.
      await expect(employeeUseCases.deactivateEmployee(emp.id, 'bad-date')).rejects.toThrow(
        ValidationError
      );
      await expect(employeeUseCases.deactivateEmployee(emp.id, '2026-02-30')).rejects.toThrow(
        ValidationError
      );
      await expect(employeeUseCases.deactivateEmployee(emp.id, '2026-08-31')).rejects.toThrow(
        ValidationError
      );

      // Deactivating WITHOUT an exit date preserves status INACTIVE and exitDate null.
      const deactivatedNoDate = await employeeUseCases.deactivateEmployee(emp.id);
      expect(deactivatedNoDate.status).toBe('INACTIVE');
      expect(deactivatedNoDate.exitDate).toBeNull();

      // Deactivating an already INACTIVE employee is rejected and does not alter exitDate.
      await expect(employeeUseCases.deactivateEmployee(emp.id, '2026-12-01')).rejects.toThrow(
        DomainRuleError
      );
      expect((await employeeUseCases.getEmployeeDetail(emp.id)).employee.exitDate).toBeNull();

      // Reactivate restores ACTIVE cleanly.
      const reactivated = await employeeUseCases.reactivateEmployee(emp.id);
      expect(reactivated.status).toBe('ACTIVE');
      expect(reactivated.exitDate).toBeNull();

      // Deactivating WITH a valid exit date persists that exit date and still blocks duplicate deactivation.
      const deactivatedWithDate = await employeeUseCases.deactivateEmployee(emp.id, '2026-11-30');
      expect(deactivatedWithDate.status).toBe('INACTIVE');
      expect(deactivatedWithDate.exitDate).toBe('2026-11-30');
      await expect(employeeUseCases.deactivateEmployee(emp.id, '2026-12-02')).rejects.toThrow(
        DomainRuleError
      );
      expect((await employeeUseCases.getEmployeeDetail(emp.id)).employee.exitDate).toBe(
        '2026-11-30'
      );
    } finally {
      await conn.closeAsync();
    }
  });
});
