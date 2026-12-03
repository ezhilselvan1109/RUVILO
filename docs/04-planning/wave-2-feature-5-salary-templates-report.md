# RUVILO — Wave 2 Feature 5 Extension (Salary Templates & Bulk Assignment) Report

- **Date:** `2026-12-03`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev`
- **Task ID & Status:** `W2-F5-EXT` -> **`APPROVAL_PENDING`** (Extension to `W2-F5` `APPROVAL_PENDING` at Feature 5 Owner Gate; Features 6, 7, 8, 9, and 10 untouched)
- **Preserved Governance:** `W2-F3` (`OWNER_APPROVED`), `W2-F4` (`OWNER_APPROVED`), `W2-F5` (`APPROVAL_PENDING`), `WAVE-2` (`IN_PROGRESS`), `TASK-004` (`REVIEW`), `STEP-7.7` (`DEFERRED`), `PHASE-4` (`IN_PROGRESS`)

---

## 1. Objective & Scope

Extended offline-first **Feature 5 — Salary Configuration & Revision History (`SCR-12`)** with reusable **Salary Templates Management**, safe multi-employee assignment, independent employee salary customization, explicit template update rollout, unambiguous assignment/outdated/historical counts, and tenant-isolated provenance tracking across active `(owner_id, business_id)` scope without introducing Feature 6+ workflows or rebuilding the existing Feature 5 salary module.

---

## 2. Database Migration `v2` & Schema Integrity

- **Migration:** Forward-only [0002_salary_templates.ts](file:///d:/learning/RUVILO/src/database/migrations/0002_salary_templates.ts) registered in [index.ts](file:///d:/learning/RUVILO/src/database/migrations/index.ts) (`LATEST_SCHEMA_VERSION = 2`).
- **`salary_templates` Table:** Stores per-business role templates (`Manager`, `Cashier`, `Helper`, `Waiter`, etc.) with `UNIQUE (id, business_id)`, `UNIQUE (business_id, template_name)`, `FOREIGN KEY (business_id, owner_id) REFERENCES businesses(id, owner_id) ON DELETE RESTRICT`, `current_version`, `status IN ('ACTIVE', 'ARCHIVED')`, `archived_at_utc`, integer `*_paise` money fields (`base_salary_paise`, `allowances_paise`, `standard_deductions_paise`), `proration_method`, `half_day_ratio_bps`, `overtime_rate_type`, `overtime_rate_value`, and audit timestamps.
- **Provenance Columns on `salary_structures` & `salary_structure_history`:** Added nullable `source_template_id`, `source_template_version`, `source_template_name_snapshot`, and `applied_from_template_at_utc` (`REFERENCES salary_templates(id) ON DELETE RESTRICT`).
- **Cross-Tenant Enforcement (`salary_structures` & `salary_structure_history` INSERT + UPDATE):**
  - Because SQLite `ALTER TABLE ADD COLUMN` cannot declare composite multi-column FKs inline, migration `v2` defines four triggers:
    - `trg_sal_struct_tpl_tenant_ins` (`BEFORE INSERT ON salary_structures`)
    - `trg_sal_struct_tpl_tenant_upd` (`BEFORE UPDATE OF source_template_id, business_id ON salary_structures`)
    - `trg_sal_hist_tpl_tenant_ins` (`BEFORE INSERT ON salary_structure_history`)
    - `trg_sal_hist_tpl_tenant_upd` (`BEFORE UPDATE OF source_template_id, business_id ON salary_structure_history`)
  - `trg_sal_hist_tpl_tenant_upd` is necessary because `0001_initial_mvp_schema.ts` only locks `payroll_items` (`trg_payroll_items_immutable_snapshot`); `salary_structure_history` permits controlled `effective_to_date` updates when closing prior revisions. All valid same-business updates succeed, cross-business template provenance references are rejected with `'Cross-business salary template reference rejected.'`, and existing finalized `payroll_items` immutability triggers remain unchanged.
- **Lifecycle Hooks:** Updated `HISTORICAL_CHILD_TABLES` in [BusinessRepository.ts](file:///d:/learning/RUVILO/src/database/repositories/BusinessRepository.ts) (`OD-001` empty-delete protection / archive safety) and `resetLocalWorkspaceData()` in [SecurityAndSettingsUseCases.ts](file:///d:/learning/RUVILO/src/features/settings/use-cases/SecurityAndSettingsUseCases.ts).

---

## 3. Template Version Semantics & Self-Contained Snapshots

Every salary record created or revised (from a template or custom input) stores full compensation & policy values in both `salary_structures` and immutable `salary_structure_history`:
- **Applied Compensation Columns:** `salary_type`, `base_amount_paise`, `allowances_paise`, `standard_deductions_paise`, `half_day_ratio_bps`, `overtime_rate_type`, `overtime_rate_value`, `proration_basis`, `effective_from_date` (`+ effective_to_date` in history).
- **Provenance Columns:** `source_template_id`, `source_template_version`, `source_template_name_snapshot`, `applied_from_template_at_utc`.

Because each `salary_structure_history` row (and any finalized `payroll_items` snapshot) retains all applied compensation numbers alongside `source_template_version` and `source_template_name_snapshot`, an employee's exact applied package can be completely reconstructed even after the source template is edited or archived; **no separate `salary_template_history` table is required**.

| Lifecycle Action | What Happens to `salary_templates` | What Happens to Employee `salary_structures` & `salary_structure_history` | Assignment Counts Impact |
|---|---|---|---|
| **1. Template created (`v1`)** | Inserted with `current_version = 1`, `status = 'ACTIVE'`. | No employee rows inserted or changed. | `0` current, `0` older version, `0` historical. |
| **2. Template edited (`v2`)** | Updates template fields in place and increments `current_version` (`1 -> 2`). | Existing employee active salaries & revision histories are **not modified**. | Currently assigned employees on `v1` automatically surface in `outdatedAssignmentCount`. |
| **3. Employee remains on `v1`** | Template remains `v2`. | Retains original `v1` compensation values and `source_template_version = 1`. | Included in `assignedEmployeeCount` and `outdatedAssignmentCount`. |
| **4. Employee explicitly updated (`v2`)** | Template untouched (`v2`). | Atomically closes prior `v1` history row (`effective_to_date = effectiveFromDate - 1`) and appends new revision with `source_template_version = 2` and `v2` values; blocked if `effectiveFromDate <= latestFinalizedPeriodEndDate`. | Stays in `assignedEmployeeCount`; `outdatedAssignmentCount` decreases by `1`. |
| **5. Employee gets custom revision (`SCR-12`)** | Template untouched. | Closes prior template-sourced history row (keeping its `source_template_id`/`source_template_version` intact) and creates new revision with `source_template_id = NULL` (`Custom`). | Removed from `assignedEmployeeCount` & `outdatedAssignmentCount`; counted in `historicalCustomizedCount`. |
| **6. Template archived** | Sets `status = 'ARCHIVED'`, `archived_at_utc = now`. Blocks future edits & assignments. | All existing active salaries, historical template revisions, and finalized payroll snapshots stay valid and readable. | Existing current/older/historical counts remain accurate for visibility. |

---

## 4. Assignment Count Separation & UI Clarity

In [SalaryTemplateRepository.ts](file:///d:/learning/RUVILO/src/features/salary/repositories/SalaryTemplateRepository.ts) (`listTemplates` & `getTemplateDetails`), three strictly separate metrics are computed:
1. **`assignedEmployeeCount` (`X current` / `Currently Assigned`):** Counts only `salary_structures` rows whose **current active salary** has `source_template_id = template.id`. Historical revisions are **never** counted as current assignments.
2. **`outdatedAssignmentCount` (`Y older version`):** Subset of currently assigned employees whose `source_template_version < template.current_version`. Customized employees are never counted.
3. **`historicalCustomizedCount` (`Z historical` / `Historical · Customized`):** Distinct employees with at least one `salary_structure_history` revision sourced from `template.id` whose current active `salary_structures` row is now custom or from a different template (`Historically Sourced · Customized Later` card on `SalaryTemplateDetailsScreen`).

---

## 5. Automated Verification Results

Executed cleanly with exit code `0`:
- **`npm run typecheck`:** `PASS` (`tsc --noEmit`, exit `0`)
- **`npm run lint`:** `PASS` (`eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"`, exit `0`)
- **`npm test`:** **`PASS` — `16/16` suites passed, `68/68` tests passed** (`0` failed, `0` skipped):
  - [salaryTemplatePolicy.test.ts](file:///d:/learning/RUVILO/tests/unit/features/salaryTemplatePolicy.test.ts): Template validation, OT/proration/ratio bounds, candidate effective-date conflict checks.
  - [salaryTemplates.test.ts](file:///d:/learning/RUVILO/tests/integration/features/salaryTemplates.test.ts): Role templates (`Manager`, `Cashier`, `Helper`, `Waiter`), ABC Hotel multi-assign, Ravi `₹20,000` custom independence + partial `v2` rollout counts (`assigned=2`, `outdated=1`, `historical=1`), self-contained `v1` snapshot reconstruction after template edit & archive, finalized-payroll atomic rollback, `v1 -> v2` pre-populated upgrade preservation, `trg_sal_hist_tpl_tenant_ins` + `trg_sal_hist_tpl_tenant_upd` valid same-business update & cross-business rejection (`source_template_id` and `business_id`), immutable `payroll_items`, and Danger Zone reset.
  - [databaseFoundation.test.ts](file:///d:/learning/RUVILO/tests/integration/database/databaseFoundation.test.ts): `v1 -> v2` upgrade (`25` -> `27` tables) and rollback verification on `LATEST_SCHEMA_VERSION + 1`.

---

## 6. Android Build & Physical OPPO A16 (`CPH2269`, `LRDYR8SKTW6HFE4D`) QA Walkthrough

- **Android Release Build:** `.\gradlew.bat assembleRelease --no-daemon "-PreactNativeArchitectures=arm64-v8a"` -> `BUILD SUCCESSFUL` (`45,167,065` bytes `app-release.apk`).
- **End-to-End Hardware Walkthrough (`LRDYR8SKTW6HFE4D`):**
  1. Opened `Team -> Salary Management · Templates & Pay` (`f5_tpl_management.png`) after registering `Kumar (EMP-001)`, `Ravi (EMP-002)`, and `Suresh (EMP-003)`.
  2. Created `Cashier` template (`Monthly`, `₹18,000.00` Base, `v1`) with soft numeric keyboard active verifying `Create Salary Template` CTA stayed unobstructed above keyboard (`f5_tpl_form_keyboard.png`), inspected list & details (`f5_tpl_list_v1.png`, `f5_tpl_details_v1.png`).
  3. Assigned `Cashier v1` atomically to `Kumar`, `Ravi`, and `Suresh` (`f5_tpl_assign_selected.png`, `f5_tpl_assign_confirm.png`, `f5_tpl_details_assigned3.png` showing `Currently Assigned: 3 employees`).
  4. Verified `Ravi` independent provenance (`f5_tpl_ravi_v1_provenance.png`: `Cashier (v1)`), customized `Ravi` on `SCR-12` to `₹20,000.00` effective `04 Dec 2026` (`f5_tpl_ravi_customized_v2.png`), and verified `SalaryTemplateDetails` updated counts (`f5_tpl_details_after_custom.png`: `Currently Assigned: 2 employees` [`Kumar`, `Suresh`], `Historical · Customized: 1 employee` [`Ravi`]).
  5. Edited `Cashier` template to `₹19,000.00` (`v2`) and verified `Kumar` (`f5_tpl_kumar_unchanged_v1.png`) and `Suresh` stayed untouched on `₹18,000.00` (`f5_tpl_details_v2_outdated.png`: `2 employees (2 older version)`).
  6. Opened `Apply Updated Template (2 older version)` and verified effective-date restriction blocking on `03 Dec 2026` (`f5_tpl_apply_date_restriction.png`, `f5_tpl_apply_date_blocked.png`: `Kumar (EMP-001): Effective date must be after current active effective date (2026-12-03)`), changed date to `04 Dec 2026` (noting `Ravi` still blocked for `2026-12-04`), and explicitly applied `v2` to `Kumar` only (`f5_tpl_apply_v2_kumar_only.png`), verifying mixed state (`f5_tpl_details_partial_v2.png`: `Kumar` `Current v2` `₹19,000`, `Suresh` `On v1 · v2 ready` `₹18,000`, `Ravi` `Historical v1 · Now Custom` `₹20,000`).
  7. Archived `Cashier` template (`f5_tpl_archived.png`: `Assign`/`Apply Updated Template`/`Edit` disabled while all 3 employee salaries stayed intact on `Salary Management`: `f5_tpl_management_dark.png`).
  8. Verified Android hardware `Back` navigation across `SalaryStructure` -> `SalaryTemplateDetails` -> `SalaryTemplateList` -> `SalaryManagement` -> `Team`, and verified both **Dark Ledger** and **Daylight Light** themes (`f5_tpl_light_list.png`, `f5_tpl_light_details.png` showing unambiguous `2 current`, `1 older version`, `1 historical` badges).

---

## 7. Preserved Open / Deferred QA Items

- `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED` (Phase 6 QA)
- On-device `200`-employee scroll benchmark (`NFR-PERF-001`)
- `STEP-7.7` physical two-device backup/restore (`DEFERRED`)
