# RUVILO — Wave 2 Feature 5 Extension (Salary Templates & Bulk Assignment) Report

- **Date:** `2026-12-03`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev`
- **Task ID & Status:** `W2-F5-EXT` -> **`APPROVAL_PENDING`** (Extension to `W2-F5` `APPROVAL_PENDING` at Feature 5 Owner Gate; Features 6, 7, 8, 9, and 10 untouched)
- **Preserved Governance:** `W2-F3` (`OWNER_APPROVED`), `W2-F4` (`OWNER_APPROVED`), `W2-F5` (`APPROVAL_PENDING`), `WAVE-2` (`IN_PROGRESS`), `TASK-004` (`REVIEW`), `STEP-7.7` (`DEFERRED`), `PHASE-4` (`IN_PROGRESS`)

---

## 1. Objective & Scope

Extended offline-first **Feature 5 — Salary Configuration & Revision History (`SCR-12`)** with reusable **Salary Templates Management**, safe multi-employee assignment, independent employee salary customization, explicit template update rollout, and template provenance tracking across active `(owner_id, business_id)` tenant isolation without introducing Feature 6+ workflows or rebuilding the existing Feature 5 salary module.

---

## 2. Database Migration `v2` & Schema Integrity

- **Migration:** Forward-only [0002_salary_templates.ts](file:///d:/learning/RUVILO/src/database/migrations/0002_salary_templates.ts) registered in [index.ts](file:///d:/learning/RUVILO/src/database/migrations/index.ts) (`LATEST_SCHEMA_VERSION = 2`).
- **`salary_templates` Table:** Stores per-business role templates (`Manager`, `Cashier`, `Helper`, `Waiter`, etc.) with `UNIQUE (id, business_id)`, `UNIQUE (business_id, template_name)`, `FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`, `current_version`, `is_archived`, integer `*_paise` money fields, `half_day_ratio_bps`, `overtime_rate_type`, `overtime_rate_value`, `proration_basis`, and audit timestamps.
- **Provenance Columns on `salary_structures` & `salary_structure_history`:** Added nullable `source_template_id`, `source_template_version`, `source_template_name_snapshot`, and `applied_from_template_at_utc` (`REFERENCES salary_templates(id) ON DELETE RESTRICT`) preserving every historical salary revision's template lineage even when the employee customizes later or when the template version advances/archives.
- **Cross-Tenant Enforcement:** Added `trg_sal_struct_tpl_tenant_ins`, `trg_sal_struct_tpl_tenant_upd`, and `trg_sal_hist_tpl_tenant_ins` triggers aborting any insert/update where `source_template_id` belongs to a different `business_id` (`SQLite ALTER TABLE ADD COLUMN` cannot declare composite FKs inline).
- **Lifecycle Hooks:** Updated `HISTORICAL_CHILD_TABLES` in [BusinessRepository.ts](file:///d:/learning/RUVILO/src/database/repositories/BusinessRepository.ts) (`OD-001` empty-delete protection / archive safety) and `resetLocalWorkspaceData()` in [SecurityAndSettingsUseCases.ts](file:///d:/learning/RUVILO/src/features/settings/use-cases/SecurityAndSettingsUseCases.ts).

---

## 3. Core Behaviors & Guardrails

1. **Template CRUD, Versioning & Archival:**
   - Creating/editing validates compensation rules through shared `validateCompensationFields` ([salaryPolicy.ts](file:///d:/learning/RUVILO/src/features/salary/domain/salaryPolicy.ts), reused by [salaryTemplatePolicy.ts](file:///d:/learning/RUVILO/src/features/salary/domain/salaryTemplatePolicy.ts)).
   - Editing increments `current_version` without modifying any employee's active salary structure or revision history.
   - Archiving marks `is_archived = 1`, keeps assigned employee salaries & history intact, and blocks future assignments from archived templates (`OD-001` archived-business read-only guard also applies).
2. **Multi-Employee Atomic Assignment & Update Rollout:**
   - Reuses shared `applySalaryStructureMutationInTx` ([SalaryStructureRepository.ts](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryStructureRepository.ts)) inside `BEGIN IMMEDIATE` transactions ([SalaryTemplateRepository.ts](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryTemplateRepository.ts)) so initial setup or versioned `vN -> vN+1` rollout across multiple employees commits all-or-nothing.
   - Validates inactive employees (`ACTIVE` required), existing same-day/future active salary dates, and finalized payroll periods (`FR-SALARY-002`) before committing.
   - Customizing an assigned employee via `SCR-12` preserves full independence and updates provenance cleanly (`sourceTemplateId = null`, showing `Custom Salary Revision` while historical template-sourced versions retain `From Template: <name> v<version>`).
3. **UI & Navigation:**
   - Added `Team -> Salary Management · Templates & Pay` ([EmployeeDirectoryScreen.tsx](file:///d:/learning/RUVILO/src/features/employees/screens/EmployeeDirectoryScreen.tsx)) leading to [SalaryManagementScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/SalaryManagementScreen.tsx), [SalaryTemplateListScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/SalaryTemplateListScreen.tsx), [SalaryTemplateFormScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/SalaryTemplateFormScreen.tsx), [SalaryTemplateDetailsScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/SalaryTemplateDetailsScreen.tsx), and [AssignSalaryTemplateScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/AssignSalaryTemplateScreen.tsx) (sharing [CompensationFieldsSection.tsx](file:///d:/learning/RUVILO/src/features/salary/components/CompensationFieldsSection.tsx)).
   - Updated [EmployeeProfileScreen.tsx](file:///d:/learning/RUVILO/src/features/employees/screens/EmployeeProfileScreen.tsx) (`SCR-10`) and [SalaryStructureScreen.tsx](file:///d:/learning/RUVILO/src/features/salary/screens/SalaryStructureScreen.tsx) (`SCR-12`) to render template provenance vs custom status.

---

## 4. Verification Summary

- **`npm run typecheck`:** `PASS` (`tsc --noEmit`, exit `0`)
- **`npm run lint`:** `PASS` (`eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"`, exit `0`)
- **`npm test`:** **`PASS` — `16/16` suites, `68/68` tests passed** (`0` failed, `0` skipped):
  - [salaryTemplatePolicy.test.ts](file:///d:/learning/RUVILO/tests/unit/features/salaryTemplatePolicy.test.ts): Template validation, OT/proration/ratio bounds, candidate effective-date conflict checks.
  - [salaryTemplates.test.ts](file:///d:/learning/RUVILO/tests/integration/features/salaryTemplates.test.ts): Role templates (`Manager`, `Cashier`, `Helper`, `Waiter`), multi-employee ABC Hotel atomic assignment, independent `₹20,000` custom employee independence, non-mutating template `v2` edit (`₹19,000`), finalized-payroll atomic batch rollback, explicit `"Apply Updated Template"`, archive safety, `v1 -> v2` pre-populated upgrade preservation, cross-business trigger rejection, and Danger Zone reset.
  - [databaseFoundation.test.ts](file:///d:/learning/RUVILO/tests/integration/database/databaseFoundation.test.ts): Verifies `v1` (`25`-table baseline) -> `v2` (`27` objects + `salary_templates`) upgrade and rollback on `LATEST_SCHEMA_VERSION + 1`.
- **Android Build & Physical OPPO A16 (`CPH2269`, `LRDYR8SKTW6HFE4D`):**
  - Clean Expo prebuild + `arm64-v8a` Release APK (`GRADLE_EXIT=0`, `45,163,561` bytes).
  - Installed onto `LRDYR8SKTW6HFE4D` over existing `v1` app DB and observed live SQLCipher `4.7.0 community` `v1 -> v2` migration logcat (`Created pre-migration safety backup for v1.`, `Applying migration v2: 0002_salary_templates`, `Migrations completed cleanly at schema v2.`).
  - Observed post-migration **Dashboard (`SCR-04`)** reporting `Schema v2`, **Employee Profile (`SCR-10`)** showing preserved `Kiran Kumar` (`EMP-001`) `v2` salary (`₹18,000.00`) + `Source: Custom Salary Configuration`, and **Salary Structure (`SCR-12`)** showing `Custom Salary Revision`.

---

## 5. Known Gaps / Deferred Device QA

1. **Interactive Template Screens on Physical OPPO A16 (`CPH2269`):** After `v1 -> v2` migration, Dashboard, `SCR-10`, and `SCR-12` were verified on `LRDYR8SKTW6HFE4D`, the device was disconnected (`device 'LRDYR8SKTW6HFE4D' not found`) before interactive walkthrough/screenshot capture of `SalaryManagement`, `SalaryTemplateList`, `SalaryTemplateForm`, `SalaryTemplateDetails`, and `AssignSalaryTemplate` could be completed on hardware. Full functional, transactional, rollback, and tenant-isolation coverage of those workflows passed in automated tests (`salaryTemplates.test.ts`).
2. **Preserved Open / Deferred QA Items:** `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED`, on-device `200`-employee scroll benchmark (`NFR-PERF-001`), and `STEP-7.7` physical 2-device restore (`DEFERRED`).
