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
import { APP_MIGRATIONS, LATEST_SCHEMA_VERSION } from '@database/migrations';
import { MIGRATION_0001_INITIAL_MVP_SCHEMA } from '@database/migrations/0001_initial_mvp_schema';
import { SQLiteBusinessRepository } from '@database/repositories/BusinessRepository';
import { SQLiteOwnerRepository } from '@database/repositories/OwnerRepository';
import { BusinessUseCases } from '@features/business/use-cases/BusinessUseCases';
import { SQLiteCategoryRepository } from '@features/business/repositories/CategoryRepository';
import { SQLiteEmployeeRepository } from '@features/employees/repositories/EmployeeRepository';
import { EmployeeUseCases } from '@features/employees/use-cases/EmployeeUseCases';
import { OwnerUseCases } from '@features/owner/use-cases/OwnerUseCases';
import { SQLiteSalaryStructureRepository } from '@features/salary/repositories/SalaryStructureRepository';
import { SQLiteSalaryTemplateRepository } from '@features/salary/repositories/SalaryTemplateRepository';
import { SalaryTemplateUseCases } from '@features/salary/use-cases/SalaryTemplateUseCases';
import { SalaryUseCases } from '@features/salary/use-cases/SalaryUseCases';
import { ApplicationSettingsRepository } from '@features/settings/repositories/ApplicationSettingsRepository';
import { SecurityAndSettingsUseCases } from '@features/settings/use-cases/SecurityAndSettingsUseCases';
import type { SecureKeyStorePort } from '@database/types';
import type { BiometricAuthPort } from '@infra/security/BiometricAuthService';
import type { NativeCryptoProvider } from '@infra/crypto/CryptoService';
import { NodeSQLiteConnection } from '../../helpers/nodeSqliteConnection';

class DummySecureStore implements SecureKeyStorePort {
  private readonly map = new Map<string, string>();
  async getItemAsync(k: string) {
    return this.map.get(k) ?? null;
  }
  async setItemAsync(k: string, v: string) {
    this.map.set(k, v);
  }
  async deleteItemAsync(k: string) {
    this.map.delete(k);
  }
}

async function setupHarness() {
  const conn = new NodeSQLiteConnection(':memory:');
  await conn.execAsync('PRAGMA foreign_keys = ON;');
  const txManager = new TransactionManager(conn);
  const runner = new MigrationRunner(conn, txManager, APP_MIGRATIONS);
  await runner.runPendingMigrations();

  const random16 = async () => new Uint8Array(crypto.randomBytes(16));
  const ownerRepo = new SQLiteOwnerRepository(conn, txManager);
  const businessRepo = new SQLiteBusinessRepository(conn, txManager, random16);
  const categoryRepo = new SQLiteCategoryRepository(conn, txManager);
  const employeeRepo = new SQLiteEmployeeRepository(conn, txManager);
  const salaryRepo = new SQLiteSalaryStructureRepository(conn, txManager);
  const templateRepo = new SQLiteSalaryTemplateRepository(conn, txManager);
  const settingsRepo = new ApplicationSettingsRepository(conn, txManager);

  const ownerUseCases = new OwnerUseCases(ownerRepo, businessRepo, undefined, random16);
  const businessUseCases = new BusinessUseCases(businessRepo, random16);
  const employeeUseCases = new EmployeeUseCases(employeeRepo, random16);
  const salaryUseCases = new SalaryUseCases(salaryRepo, random16);
  const templateUseCases = new SalaryTemplateUseCases(templateRepo, random16);

  const dummyBiometrics: BiometricAuthPort = {
    getCapability: async () => ({
      hasHardware: false,
      isEnrolled: false,
      available: false,
    }),
    authenticate: async () => ({ success: false, reason: 'NOT_AVAILABLE' }),
  };

  const securityUseCases = new SecurityAndSettingsUseCases(
    new DummySecureStore(),
    { providerName: 'TEST' } as unknown as NativeCryptoProvider,
    dummyBiometrics,
    settingsRepo,
    categoryRepo,
    conn,
    txManager
  );

  useSessionStore.getState().resetSessionState();

  return {
    conn,
    txManager,
    ownerUseCases,
    businessUseCases,
    employeeUseCases,
    salaryUseCases,
    templateUseCases,
    securityUseCases,
  };
}

describe('Feature 5 Extension — Salary Templates Integration (SQLite, Migration v2, Assignment, Independence, Isolation)', () => {
  test('supports template create, duplicate rejection, search, edit, and archive scoped by business', async () => {
    const { conn, ownerUseCases, businessUseCases, templateUseCases } = await setupHarness();
    try {
      await expect(templateUseCases.listTemplates()).rejects.toThrow(TenantIsolationError);

      await ownerUseCases.createOwner({ displayName: 'Owner Tpl' });
      const hotel = await businessUseCases.createBusiness({
        name: 'ABC Hotel',
        businessType: 'Restaurant & Hospitality',
      });

      const manager = await templateUseCases.createSalaryTemplate({
        templateName: 'Manager',
        description: 'Senior floor lead',
        salaryType: 'MONTHLY',
        baseAmountPaise: 2500000,
        allowancesPaise: 200000,
      });
      expect(manager.businessId).toBe(hotel.id);
      expect(manager.currentVersion).toBe(1);
      expect(manager.status).toBe('ACTIVE');

      await templateUseCases.createSalaryTemplate({
        templateName: 'Helper',
        salaryType: 'DAILY',
        baseAmountPaise: 70000,
      });

      await expect(
        templateUseCases.createSalaryTemplate({
          templateName: 'manager',
          salaryType: 'MONTHLY',
          baseAmountPaise: 2400000,
        })
      ).rejects.toThrow(ValidationError);

      const searchManager = await templateUseCases.listTemplates({ searchQuery: 'man' });
      expect(searchManager.items).toHaveLength(1);
      expect(searchManager.items[0].template.templateName).toBe('Manager');

      const editedManager = await templateUseCases.updateSalaryTemplate(manager.id, {
        templateName: 'Manager',
        description: 'Updated description',
        salaryType: 'MONTHLY',
        baseAmountPaise: 2600000,
        allowancesPaise: 250000,
      });
      expect(editedManager.currentVersion).toBe(2);
      expect(editedManager.baseSalaryPaise).toBe(toMoneyPaise(2600000));

      const archivedManager = await templateUseCases.archiveSalaryTemplate(manager.id);
      expect(archivedManager.status).toBe('ARCHIVED');
      expect(archivedManager.archivedAtUtc).not.toBeNull();

      await expect(templateUseCases.archiveSalaryTemplate(manager.id)).rejects.toThrow(
        DomainRuleError
      );
      await expect(
        templateUseCases.updateSalaryTemplate(manager.id, {
          templateName: 'Manager',
          salaryType: 'MONTHLY',
          baseAmountPaise: 2700000,
        })
      ).rejects.toThrow(DomainRuleError);

      const activeOnly = await templateUseCases.listTemplates({ includeArchived: false });
      expect(activeOnly.items).toHaveLength(1);
      expect(activeOnly.items[0].template.templateName).toBe('Helper');
    } finally {
      await conn.closeAsync();
    }
  });

  test('executes ABC Hotel Cashier workflow: multi-assign, Ravi customization independence, Cashier edit isolation, explicit apply update, archival safety, and finalized payroll rollback', async () => {
    const { conn, ownerUseCases, businessUseCases, employeeUseCases, salaryUseCases, templateUseCases } =
      await setupHarness();
    try {
      const owner = await ownerUseCases.createOwner({ displayName: 'Owner ABC' });
      const biz = await businessUseCases.createBusiness({
        name: 'ABC Hotel',
        businessType: 'Restaurant',
      });

      const kumar = await employeeUseCases.createEmployee({
        fullName: 'Kumar',
        employeeCode: 'H-01',
        joiningDate: '2026-01-01',
      });
      const ravi = await employeeUseCases.createEmployee({
        fullName: 'Ravi',
        employeeCode: 'H-02',
        joiningDate: '2026-01-01',
      });
      const suresh = await employeeUseCases.createEmployee({
        fullName: 'Suresh',
        employeeCode: 'H-03',
        joiningDate: '2026-01-01',
      });

      // 1. Create Cashier template = Rs 18,000 Monthly (510 std work min/day)
      const cashierV1 = await templateUseCases.createSalaryTemplate({
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1800000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 10000,
        standardWorkMinutesPerDay: 510,
      });
      expect(cashierV1.standardWorkMinutesPerDay).toBe(510);

      // 2. Assign Cashier to Kumar, Ravi, Suresh effective 2026-01-01
      const assignRes = await templateUseCases.assignSalaryTemplate({
        templateId: cashierV1.id,
        employeeIds: [kumar.id, ravi.id, suresh.id],
        effectiveFromDate: '2026-01-01',
      });
      expect(assignRes.appliedCount).toBe(3);

      for (const empId of [kumar.id, ravi.id, suresh.id]) {
        const overview = await salaryUseCases.getEmployeeSalaryOverview(empId);
        expect(overview.currentStructure?.baseAmountPaise).toBe(toMoneyPaise(1800000));
        expect(overview.currentStructure?.standardWorkMinutesPerDay).toBe(510);
        expect(overview.currentStructure?.sourceTemplateId).toBe(cashierV1.id);
        expect(overview.currentStructure?.sourceTemplateVersion).toBe(1);
        expect(overview.currentStructure?.sourceTemplateName).toBe('Cashier');
        expect(overview.history).toHaveLength(1);
      }

      // 3. Customize Ravi independently to Rs 20,000 effective 2026-02-01
      await salaryUseCases.upsertSalaryStructure({
        employeeId: ravi.id,
        salaryType: 'MONTHLY',
        baseAmountPaise: 2000000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 12000,
        effectiveFromDate: '2026-02-01',
      });

      const raviAfterCustom = await salaryUseCases.getEmployeeSalaryOverview(ravi.id);
      expect(raviAfterCustom.currentStructure?.baseAmountPaise).toBe(toMoneyPaise(2000000));
      expect(raviAfterCustom.currentStructure?.sourceTemplateId).toBeNull();
      expect(raviAfterCustom.history).toHaveLength(2);
      // Ravi's v1 still retains Cashier provenance!
      expect(raviAfterCustom.history[1].sourceTemplateName).toBe('Cashier');
      expect(raviAfterCustom.history[1].baseAmountPaise).toBe(toMoneyPaise(1800000));

      // Kumar & Suresh unaffected by Ravi customization
      expect(
        (await salaryUseCases.getEmployeeSalaryOverview(kumar.id)).currentStructure?.baseAmountPaise
      ).toBe(toMoneyPaise(1800000));
      expect(
        (await salaryUseCases.getEmployeeSalaryOverview(suresh.id)).currentStructure?.baseAmountPaise
      ).toBe(toMoneyPaise(1800000));

      // 4. Edit Cashier template to Rs 19,000 (v2): MUST NOT auto-change Kumar, Ravi, or Suresh!
      const cashierV2 = await templateUseCases.updateSalaryTemplate(cashierV1.id, {
        templateName: 'Cashier',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1900000,
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 11000,
      });
      expect(cashierV2.currentVersion).toBe(2);

      expect(
        (await salaryUseCases.getEmployeeSalaryOverview(kumar.id)).currentStructure?.baseAmountPaise
      ).toBe(toMoneyPaise(1800000));
      expect(
        (await salaryUseCases.getEmployeeSalaryOverview(ravi.id)).currentStructure?.baseAmountPaise
      ).toBe(toMoneyPaise(2000000));
      expect(
        (await salaryUseCases.getEmployeeSalaryOverview(suresh.id)).currentStructure?.baseAmountPaise
      ).toBe(toMoneyPaise(1800000));

      const detailsBeforeApply = await templateUseCases.getTemplateDetails(cashierV1.id);
      expect(detailsBeforeApply.assignedEmployeeCount).toBe(2); // Kumar & Suresh
      expect(detailsBeforeApply.outdatedAssignmentCount).toBe(2);
      expect(detailsBeforeApply.historicalCustomizedCount).toBe(1); // Ravi (historical only)

      const raviCandidate = detailsBeforeApply.candidates.find((c) => c.employee.id === ravi.id);
      expect(raviCandidate?.usesThisTemplate).toBe(false);
      expect(raviCandidate?.hasHistoricalTemplateUsage).toBe(true);
      expect(raviCandidate?.lastUsedTemplateVersion).toBe(1);

      const listBeforeApply = await templateUseCases.listTemplates();
      expect(listBeforeApply.items[0].assignedEmployeeCount).toBe(2);
      expect(listBeforeApply.items[0].outdatedAssignmentCount).toBe(2);
      expect(listBeforeApply.items[0].historicalCustomizedCount).toBe(1);

      // 5. Finalize February 2026 payroll ONLY for Kumar (with frozen 18,000 snapshot)
      const ts = '2026-03-01T09:00:00.000Z';
      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-feb26', ?, ?, 'Feb 2026', '2026-02-01', '2026-02-28', 'FINALIZED', ?, ?, ?);`,
        [biz.id, owner.id, ts, ts, ts]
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
        ) VALUES ('pi-feb26-kumar', ?, 'pp-feb26', ?, 'Kumar', 'H-01', 'MONTHLY', 1800000, 0, 0,
          5000, 'FIXED_HOURLY', 10000, 'CALENDAR_DAYS',
          28, 0, 0, 0, 0, 0, 0, 1800000, 0, 1800000, 0, 0, 0, 0, 0, 1800000, 0, 'FINALIZED', ?, ?, ?);`,
        [biz.id, kumar.id, ts, ts, ts]
      );

      // Applying Cashier v2 effective 2026-02-15 to [Suresh, Kumar] must fail on Kumar AND roll back Suresh atomically!
      await expect(
        templateUseCases.applyUpdatedSalaryTemplate({
          templateId: cashierV1.id,
          employeeIds: [suresh.id, kumar.id],
          effectiveFromDate: '2026-02-15',
        })
      ).rejects.toThrow(/Kumar \(H-01\)/);

      // Suresh MUST still be on v1 (18,000) after rollback!
      const sureshAfterRollback = await salaryUseCases.getEmployeeSalaryOverview(suresh.id);
      expect(sureshAfterRollback.currentStructure?.baseAmountPaise).toBe(toMoneyPaise(1800000));
      expect(sureshAfterRollback.history).toHaveLength(1);

      // Applying Cashier v2 effective 2026-03-01 to [Kumar, Suresh] succeeds; Ravi stays Rs 20,000!
      const applyRes = await templateUseCases.applyUpdatedSalaryTemplate({
        templateId: cashierV1.id,
        employeeIds: [kumar.id],
        effectiveFromDate: '2026-03-01',
      });
      expect(applyRes.appliedCount).toBe(1);

      // Partial rollout check: Kumar on v2, Suresh still on v1 (1 outdated remaining), Ravi historical only
      const midList = await templateUseCases.listTemplates();
      expect(midList.items[0].assignedEmployeeCount).toBe(2);
      expect(midList.items[0].outdatedAssignmentCount).toBe(1);
      expect(midList.items[0].historicalCustomizedCount).toBe(1);

      const applySureshRes = await templateUseCases.applyUpdatedSalaryTemplate({
        templateId: cashierV1.id,
        employeeIds: [suresh.id],
        effectiveFromDate: '2026-03-01',
      });
      expect(applySureshRes.appliedCount).toBe(1);

      const postRolloutList = await templateUseCases.listTemplates();
      expect(postRolloutList.items[0].assignedEmployeeCount).toBe(2);
      expect(postRolloutList.items[0].outdatedAssignmentCount).toBe(0);
      expect(postRolloutList.items[0].historicalCustomizedCount).toBe(1);

      const kumarPostApply = await salaryUseCases.getEmployeeSalaryOverview(kumar.id);
      expect(kumarPostApply.currentStructure?.baseAmountPaise).toBe(toMoneyPaise(1900000));
      expect(kumarPostApply.currentStructure?.sourceTemplateVersion).toBe(2);
      expect(kumarPostApply.history).toHaveLength(2);
      // Historical v1 snapshot fully reconstructs applied v1 parameters without template-history table
      expect(kumarPostApply.history[1]).toMatchObject({
        salaryType: 'MONTHLY',
        baseAmountPaise: toMoneyPaise(1800000),
        halfDayRatioBps: 5000,
        overtimeRateType: 'FIXED_HOURLY',
        overtimeRateValue: 10000,
        prorationBasis: 'CALENDAR_DAYS',
        effectiveFromDate: '2026-01-01',
        effectiveToDate: '2026-02-28',
        sourceTemplateId: cashierV1.id,
        sourceTemplateVersion: 1,
        sourceTemplateName: 'Cashier',
      });
      expect(kumarPostApply.history[1].appliedAtUtc).not.toBeNull();

      // Verify February 2026 finalized payroll item snapshot remained 100% immutable!
      const finalizedSnapshot = await conn.getFirstAsync<{ base_amount_snapshot_paise: number }>(
        `SELECT base_amount_snapshot_paise FROM payroll_items WHERE id = 'pi-feb26-kumar';`
      );
      expect(finalizedSnapshot?.base_amount_snapshot_paise).toBe(1800000);

      // Ravi stays untouched at custom Rs 20,000
      expect(
        (await salaryUseCases.getEmployeeSalaryOverview(ravi.id)).currentStructure?.baseAmountPaise
      ).toBe(toMoneyPaise(2000000));

      // 6. Archive Cashier template -> new assignment fails, existing Kumar/Suresh salaries remain valid!
      await templateUseCases.archiveSalaryTemplate(cashierV1.id);
      const freshEmp = await employeeUseCases.createEmployee({
        fullName: 'Vikram',
        employeeCode: 'H-04',
        joiningDate: '2026-03-01',
      });
      await expect(
        templateUseCases.assignSalaryTemplate({
          templateId: cashierV1.id,
          employeeIds: [freshEmp.id],
          effectiveFromDate: '2026-03-01',
        })
      ).rejects.toThrow(DomainRuleError);

      const kumarAfterArchive = await salaryUseCases.getEmployeeSalaryOverview(kumar.id);
      expect(kumarAfterArchive.currentStructure?.baseAmountPaise).toBe(toMoneyPaise(1900000));
      expect(kumarAfterArchive.currentStructure?.sourceTemplateName).toBe('Cashier');
    } finally {
      await conn.closeAsync();
    }
  });

  test('enforces cross-business isolation, inactive rollback, DB provenance tenant trigger, and v1->v2 migration preservation + reset cleanup', async () => {
    // A. Incremental v1 -> v2 migration keeps existing Feature 5 salary data intact
    const migConn = new NodeSQLiteConnection(':memory:');
    await migConn.execAsync('PRAGMA foreign_keys = ON;');
    const migTx = new TransactionManager(migConn);
    await new MigrationRunner(migConn, migTx, [MIGRATION_0001_INITIAL_MVP_SCHEMA]).runPendingMigrations();

    const ts = '2026-01-15T10:00:00.000Z';
    await migConn.runAsync(
      `INSERT INTO owners (id, display_name, status, created_at_utc, updated_at_utc) VALUES ('o1', 'Owner 1', 'ACTIVE', ?, ?);`,
      [ts, ts]
    );
    await migConn.runAsync(
      `INSERT INTO businesses (id, owner_id, name, business_type, status, created_at_utc, updated_at_utc) VALUES ('b1', 'o1', 'Biz 1', 'Retail', 'ACTIVE', ?, ?);`,
      [ts, ts]
    );
    await migConn.runAsync(
      `INSERT INTO employees (id, business_id, owner_id, employee_code, full_name, joining_date, status, created_at_utc, updated_at_utc) VALUES ('e1', 'b1', 'o1', 'E-01', 'Legacy Staff', '2026-01-01', 'ACTIVE', ?, ?);`,
      [ts, ts]
    );
    await migConn.runAsync(
      `INSERT INTO salary_structures (id, business_id, employee_id, salary_type, base_amount_paise, effective_from_date, current_version, created_at_utc, updated_at_utc) VALUES ('ss1', 'b1', 'e1', 'MONTHLY', 1500000, '2026-01-01', 1, ?, ?);`,
      [ts, ts]
    );
    await migConn.runAsync(
      `INSERT INTO salary_structure_history (id, business_id, employee_id, salary_structure_id, version_number, salary_type, base_amount_paise, allowances_paise, standard_deductions_paise, half_day_ratio_bps, overtime_rate_type, overtime_rate_value, proration_basis, effective_from_date, effective_to_date, recorded_at_utc) VALUES ('sh1', 'b1', 'e1', 'ss1', 1, 'MONTHLY', 1500000, 0, 0, 5000, 'NONE', 0, 'CALENDAR_DAYS', '2026-01-01', NULL, ?);`,
      [ts]
    );

    const upgradedVersion = await new MigrationRunner(migConn, migTx, APP_MIGRATIONS).runPendingMigrations();
    expect(upgradedVersion).toBe(LATEST_SCHEMA_VERSION);

    const migratedRow = await migConn.getFirstAsync<{
      base_amount_paise: number;
      source_template_id: string | null;
      standard_work_minutes_per_day: number;
    }>(
      `SELECT base_amount_paise, source_template_id, standard_work_minutes_per_day FROM salary_structures WHERE id = 'ss1';`
    );
    expect(migratedRow).toEqual({
      base_amount_paise: 1500000,
      source_template_id: null,
      standard_work_minutes_per_day: 480,
    });
    await migConn.closeAsync();

    // B. Tenant isolation, inactive batch rollback, DB trigger check, and Danger Zone reset cleanup
    const {
      conn,
      ownerUseCases,
      businessUseCases,
      employeeUseCases,
      salaryUseCases,
      templateUseCases,
      securityUseCases,
    } = await setupHarness();
    try {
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

      const empActive = await employeeUseCases.createEmployee({
        fullName: 'Active Worker',
        employeeCode: 'A-01',
        joiningDate: '2026-01-01',
      });
      const empInactive = await employeeUseCases.createEmployee({
        fullName: 'Past Worker',
        employeeCode: 'A-02',
        joiningDate: '2026-01-01',
      });
      await employeeUseCases.deactivateEmployee(empInactive.id, '2026-02-01');

      const tplA1 = await templateUseCases.createSalaryTemplate({
        templateName: 'Waiter',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1500000,
      });

      // Batch containing 1 active + 1 inactive must reject & roll back active worker cleanly
      await expect(
        templateUseCases.assignSalaryTemplate({
          templateId: tplA1.id,
          employeeIds: [empActive.id, empInactive.id],
          effectiveFromDate: '2026-03-01',
        })
      ).rejects.toThrow(DomainRuleError);

      expect((await salaryUseCases.getEmployeeSalaryOverview(empActive.id)).currentStructure).toBeNull();

      // Switch to Biz A2 -> cannot inspect, edit, or assign Biz A1 template, nor assign Biz A1 employee to Biz A2 template
      await businessUseCases.switchActiveBusiness(bizA2.id);
      await expect(templateUseCases.getTemplateDetails(tplA1.id)).rejects.toThrow(DomainRuleError);
      const tplA2 = await templateUseCases.createSalaryTemplate({
        templateName: 'Waiter',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1600000,
      });
      await expect(
        templateUseCases.assignSalaryTemplate({
          templateId: tplA2.id,
          employeeIds: [empActive.id],
          effectiveFromDate: '2026-03-01',
        })
      ).rejects.toThrow(DomainRuleError);

      // DB triggers block cross-business provenance on salary_structures AND salary_structure_history (INSERT & UPDATE)
      await expect(
        conn.runAsync(
          `INSERT INTO salary_structures (
            id, business_id, employee_id, salary_type, base_amount_paise,
            effective_from_date, current_version, source_template_id, created_at_utc, updated_at_utc
          ) VALUES ('ss-cross', ?, ?, 'MONTHLY', 1500000, '2026-03-01', 1, ?, ?, ?);`,
          [bizA1.id, empActive.id, tplA2.id, ts, ts]
        )
      ).rejects.toThrow(/Cross-business salary template reference rejected/);

      // Assign same-business tplA1 cleanly to empActive in Biz A1 to get a real salary_structure_history row
      await businessUseCases.switchActiveBusiness(bizA1.id);
      const tplA1Second = await templateUseCases.createSalaryTemplate({
        templateName: 'Senior Waiter',
        salaryType: 'MONTHLY',
        baseAmountPaise: 1700000,
      });
      const assignedA1 = await templateUseCases.assignSalaryTemplate({
        templateId: tplA1.id,
        employeeIds: [empActive.id],
        effectiveFromDate: '2026-03-01',
      });
      const ssA1Id = assignedA1.updatedStructures[0].id;
      const histA1Row = await conn.getFirstAsync<{ id: string }>(
        `SELECT id FROM salary_structure_history WHERE salary_structure_id = ? LIMIT 1;`,
        [ssA1Id]
      );
      expect(histA1Row).not.toBeNull();

      // Cross-business INSERT on salary_structure_history must fail (trg_sal_hist_tpl_tenant_ins)
      await expect(
        conn.runAsync(
          `INSERT INTO salary_structure_history (
            id, business_id, employee_id, salary_structure_id, version_number,
            salary_type, base_amount_paise, allowances_paise, standard_deductions_paise,
            half_day_ratio_bps, overtime_rate_type, overtime_rate_value, proration_basis,
            effective_from_date, effective_to_date, source_template_id, recorded_at_utc
          ) VALUES ('sh-cross-ins', ?, ?, ?, 99, 'MONTHLY', 1500000, 0, 0, 5000, 'NONE', 0, 'CALENDAR_DAYS', '2026-04-01', NULL, ?, ?);`,
          [bizA1.id, empActive.id, ssA1Id, tplA2.id, ts]
        )
      ).rejects.toThrow(/Cross-business salary template reference rejected/);

      // Cross-business UPDATE on salary_structure_history.source_template_id must fail (trg_sal_hist_tpl_tenant_upd)
      await expect(
        conn.runAsync(
          `UPDATE salary_structure_history SET source_template_id = ? WHERE id = ?;`,
          [tplA2.id, histA1Row!.id]
        )
      ).rejects.toThrow(/Cross-business salary template reference rejected/);

      // Cross-business UPDATE on salary_structure_history.business_id must also fail (trg_sal_hist_tpl_tenant_upd)
      await expect(
        conn.runAsync(
          `UPDATE salary_structure_history SET business_id = ? WHERE id = ?;`,
          [bizA2.id, histA1Row!.id]
        )
      ).rejects.toThrow(/Cross-business salary template reference rejected/);

      // Valid same-business UPDATE on salary_structure_history (where permitted) succeeds cleanly
      await conn.runAsync(
        `UPDATE salary_structure_history SET source_template_id = ? WHERE id = ? AND business_id = ?;`,
        [tplA1Second.id, histA1Row!.id, bizA1.id]
      );
      const validUpdatedHist = await conn.getFirstAsync<{ source_template_id: string | null }>(
        `SELECT source_template_id FROM salary_structure_history WHERE id = ?;`,
        [histA1Row!.id]
      );
      expect(validUpdatedHist?.source_template_id).toBe(tplA1Second.id);

      // Existing finalized payroll_items immutability protection remains intact
      await conn.runAsync(
        `INSERT INTO payroll_periods (
          id, business_id, owner_id, period_label, period_start_date, period_end_date,
          status, finalized_at_utc, created_at_utc, updated_at_utc
        ) VALUES ('pp-a1-mar', ?, ?, 'Mar 2026', '2026-03-01', '2026-03-31', 'FINALIZED', ?, ?, ?);`,
        [bizA1.id, ownerA.id, ts, ts, ts]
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
        ) VALUES ('pi-a1-mar', ?, 'pp-a1-mar', ?, 'Active Worker', 'A-01', 'MONTHLY', 1500000, 0, 0,
          5000, 'NONE', 0, 'CALENDAR_DAYS',
          31, 0, 0, 0, 0, 0, 0, 1500000, 0, 1500000, 0, 0, 0, 0, 0, 1500000, 0, 'FINALIZED', ?, ?, ?);`,
        [bizA1.id, empActive.id, ts, ts, ts]
      );
      await expect(
        conn.runAsync(`UPDATE payroll_items SET base_amount_snapshot_paise = 2000000 WHERE id = 'pi-a1-mar';`)
      ).rejects.toThrow();

      // Switch to Biz A2 so Danger Zone reset can proceed cleanly below
      await businessUseCases.switchActiveBusiness(bizA2.id);

      // Switch to Owner B -> complete isolation
      await ownerUseCases.createOwner({ displayName: 'Owner B' });
      await businessUseCases.createBusiness({ name: 'Biz B1', businessType: 'Retail Shop' });
      expect((await templateUseCases.listTemplates()).items).toEqual([]);

      // Archived Biz A1 blocks writes while retaining read access (OD-001)
      await ownerUseCases.switchActiveOwner(ownerA.id);
      await businessUseCases.switchActiveBusiness(bizA1.id);
      await businessUseCases.archiveBusiness(bizA1.id);
      useSessionStore.getState().setActiveBusiness(bizA1.id, bizA1.name, bizA1.currencyCode);
      await expect(
        templateUseCases.createSalaryTemplate({
          templateName: 'Blocked',
          salaryType: 'DAILY',
          baseAmountPaise: 50000,
        })
      ).rejects.toThrow(DomainRuleError);

      // Danger Zone full reset removes salary_templates cleanly without FK violations
      await securityUseCases.resetLocalWorkspaceData();
      const leftTemplates = await conn.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM salary_templates;`
      );
      expect(leftTemplates?.cnt).toBe(0);
    } finally {
      await conn.closeAsync();
    }
  });
});
