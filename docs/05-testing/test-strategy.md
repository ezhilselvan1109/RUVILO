# RUVILO Master Test Strategy & Traceability Plan (Step 14)

**Document Version:** `1.0.0` (`2026-12-03`)  
**Phase / Step:** Phase 3 — Step 14 (`COMPLETED` pending Phase 3 Owner Gate)  
**Target Platform:** Android (`API 26+` / `NFR-COMPAT-001`; physical device OPPO A16 `CPH2269`, Android `12` / API `31`)  
**iOS Testing:** `SKIPPED — OUT OF SCOPE`  
**Owner Deferral Exception:** `Step 7.7` physical 2-device Device A → Device B restore is scheduled explicitly under **Backup & Restore Physical QA** when Device B is available (`DEFERRED` on `2026-12-03`).

---

## 1. Automated & Manual Verification Coverage (`14` Required Test Categories)

| # | Test Category | Tooling & Target Location | Verification Method & Passing Criteria |
|---|---|---|---|
| **1** | **Unit Tests** | Jest (`tests/unit/**/*.test.ts`) | Pure domain logic (`MoneyPaise`, `BusinessDate`, `PayrollCalculator`, `AdvanceBalance`, `FinancialSummary`, `Logger` redaction, `QuickCryptoProvider` fail-closed guard, `SessionStore`). Zero DB/UI dependencies (`NFR-MAINTAINABILITY-001`). |
| **2** | **Integration Tests** | Jest (`tests/integration/**/*.test.ts`, Node `node:sqlite`) | Repository + `TransactionManager` (`BEGIN IMMEDIATE`) + Use Cases exercising SQL across multiple tables (`CreateBusiness` seeding categories, `FinalizePayroll` + advance deduction, `PaySalaryInstallment` 1:1 expense/cash). |
| **3** | **SQLite / SQLCipher Database Integrity Tests** | Jest + `expo-sqlite` guard (`tests/unit/database/expoSqliteClientGuard.test.ts`, `tests/integration/database/databaseFoundation.test.ts`) + OPPO A16 runtime | Enforces `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, fail-closed zero plaintext fallback (`PRAGMA cipher_version` required), composite tenant FKs (`UNIQUE (id, business_id)`), `MigrationRunner` upgrade/rollback + `VACUUM INTO` safety copy, `OD-001` delete guard. |
| **4** | **End-to-End (E2E) Workflow Tests** | Android UI Automator / ADB Instrumentation + Screen Integration Suites (`tests/e2e/`) | Full user flows on Android Debug/Release builds: First Workspace Setup -> Add Employee -> Bulk Attendance -> Generate & Finalize Payroll -> Installment Pay -> Cash & Consolidated Reports -> Encrypted Backup & Restore. |
| **5** | **Offline-Only Tests (`NFR-OFFLINE-001`)** | Physical OPPO A16 in Airplane Mode + Wi-Fi OFF | Execute every core operational workflow (Owners, Businesses, Employees, Attendance, Salary, Advances, Payroll, Income, Expenses, Cash Drawer, Reports & PDF/CSV export) with zero network errors or blocked UI states. Confirm Backup/Restore surfaces clear offline guidance without corrupting data. |
| **6** | **Multi-Owner & Multi-Business Isolation Tests (`FR-OWNER-004`)** | Jest integration + UI session switch tests (`tests/integration/isolation/`) | Create Owner A (`Biz A1`, `Biz A2`) and Owner B (`Biz B1`). Assert zero cross-owner queries, consolidated report leakage, cross-business composite FK bypasses, or stale stack routes surviving switch. |
| **7** | **Payroll Calculation & Immutability Tests (`OD-002`, `OD-003`, `OD-005`, `OD-011`)** | Jest (`tests/unit/payroll/`, `tests/integration/payroll/`) | Verify `Monthly` (`CALENDAR_DAYS`) vs `Fixed` (`NONE`) proration, `Daily`/`Hourly`, `half_day_ratio_bps`, OT multipliers, `OD-012` paid/unpaid Leave & Holiday; prove `trg_payroll_items_immutable_snapshot` rejects `UPDATE` to snapshots while permitting `paid_paise`/`status`; verify `OD-002` correction history + carry-forward `payroll_adjustments`. |
| **8** | **Advance Balance Reconciliation Tests (`OD-004`)** | Jest (`tests/unit/advances/`, `tests/integration/advances/`) | Multiple concurrent open advances tracked individually; enforce invariant `advance_amount − sum(APPLIED repayments) == outstanding`; partial unique index blocks double deduction of same `(payroll_item_id, salary_advance_id)`; manual over-repayment rejected. |
| **9** | **Financial Accuracy & Cash Balance Tests (`OD-014`, `FIN-REC-001`)** | Jest (`tests/integration/financial/`) | Verify `Cash-Basis Net Profit = Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses)` with explicit cash-basis management disclaimer, separate **Payable Salaries** liability, **Operating Surplus**, and **Cash Balance** reconciliation across mixed Cash/UPI/Bank/Card inflows, Installment Salary Expense (`1:1` no double-count), Advances (channel-only, never Income/Expense), and `cash_adjustments` (`CASH` check enforced, excluded from Cash-Basis Net Profit & Operating Surplus). |
| **10** | **Backup & Restore Integrity Tests (`ADR-010`, `ADR-011`, `OD-008`)** | Jest (`tests/integration/backup-restore/`) + OPPO A16 runtime (`Verify Native Crypto`) + Deferred 2-Device QA | Verify `VACUUM INTO` snapshot capture, ZIP + `manifest.json` SHA-256 verification, `RVBAK2` dual-slot AES-256-GCM encryption (`600k` PBKDF2 + OpenSSL cross-vectors), `OD-008` older-over-newer warning, local safety copy verification, `restore_state.json` crash-rollback (`ARCH-FIX-001` §G). **Physical Device A -> B transfer & restore queued in Deferred QA when Device B is available (`Step 7.7`).** |
| **11** | **Corrupted Archive & Wrong Credential Negative Tests** | Jest (`tests/unit/infrastructure/quickCryptoAndStreaming.test.ts`, `streamingAndCrashRecovery.test.ts`) + OPPO A16 runtime | Reject wrong passphrase, wrong recovery key, modified GCM tag byte, truncated chunk, reordered chunk (`AAD` index binding), duplicate trailing chunk, and mismatched SHA-256 manifest—asserting live SQLite database remains **100% untouched**. |
| **12** | **App-Lock & Security Tests (`OD-009`, `SEC-001`..`005`)** | Jest + Static/AST Checks + Android device verification | Verify salted PBKDF2 PIN hash in `SecureStore` (never SQLite), exponential lockout after failed PINs, biometric fallback, `AppState` background relock, parameterized SQL binding (`?`), Drive token isolation (`drive.appdata`), secret-free logs (`Logger` redaction assertions), and `allowBackup="false"`. |
| **13** | **Accessibility & Layout Tests (`NFR-ACCESSIBILITY-001`, `NFR-USABILITY-001`)** | RN Testing Library + Android Accessibility Scanner / Manual TalkBack on OPPO A16 | Automated component prop tests asserting `>= 48×48 dp` min touch targets (`hitSlop` + dimensions) and `accessibilityRole`/`accessibilityLabel`; verify contrast `>= 4.5:1` in Dark Ledger & Daylight themes, `1.3×` OS font scaling without truncation on `360 dp` screens, and TalkBack flow traversal. |
| **14** | **Android Physical-Device Performance & Regression Tests** | OPPO A16 (`CPH2269`, Android `12` / API `31`) Release APK (`arm64-v8a`) | Measure and verify `NFR-STARTUP-001` (`<= 2.5s` cold, already `2059 ms` / `1006 ms` restart), `NFR-PERF-001` (`<= 300 ms` CRUD, `<= 600 ms` 200-staff bulk attendance), `NFR-PERF-002` (`<= 1.5s` 100-staff payroll & monthly report, `<= 3.0s` 5-yr consolidated), `NFR-SCALABILITY-001` (`100k` txns seeded dataset), `600k` PBKDF2 (`~112 ms`), and full regression (`tsc`, `eslint`, `jest`) per PR/feature merge. |

---

## 2. Requirements-to-Test Traceability Matrix

| Requirement / Decision ID | Covered Feature / Layer | Planned Test Suites | Status (`2026-12-03`) |
|---|---|---|---|
| `FR-OWNER-001`–`004` | Owner Mgmt & Isolation | `tests/integration/isolation/ownerIsolation.test.ts`, `databaseFoundation.test.ts` | DB Foundation `PASS`; UI/UseCases Phase 4 |
| `FR-BUSINESS-001`–`005`, `OD-001` | Business Mgmt & Archive/Delete Guard | `databaseFoundation.test.ts` (`OD-001` test `PASS`), `tests/integration/business/` | Guard `PASS`; UI Phase 4 |
| `FR-DASH-001`–`002`, `NFR-USABILITY-001` | Dashboard & Context Separation | `tests/unit/dashboard/`, E2E smoke | Phase 4 |
| `FR-EMPLOYEE-001`–`004` | Employee Directory & Lifecycle | `tests/integration/employees/` | Phase 4 |
| `FR-ATTENDANCE-001`–`004`, `OD-002`, `OD-012` | Daily/Bulk Attendance & Audit Corrections | `tests/unit/attendance/`, `tests/integration/attendance/` | Phase 4 |
| `FR-SALARY-001`–`002`, `OD-003`, `OD-011` | Salary Structures & History | `tests/unit/salary/`, `tests/integration/salary/` | Phase 4 |
| `FR-ADVANCE-001`–`004`, `OD-004` | Concurrent Advances & Repayments | `tests/unit/advances/`, `tests/integration/advances/` | Phase 4 |
| `FR-PAYROLL-001`–`004`, `OD-005`, `OD-006`, `ARCH-FIX-001` §B–D | Payroll Snapshots & Installment Expense Link | `databaseFoundation.test.ts` (trigger `PASS`), `tests/integration/payroll/` | Trigger `PASS`; Full Run Phase 4 |
| `FR-INCOME-001`–`003`, `FR-EXPENSE-001`–`003`, `OD-007` | Income, Expense & Closed Months | `tests/integration/financial/transactionsAndClose.test.ts` | Phase 4 |
| `FR-CASH-001`–`002`, `OD-014`, `FIN-REC-001` | Cash Drawer & Channel Reconciliation | `tests/integration/financial/cashReconciliation.test.ts` | Phase 4 |
| `FR-REPORT-001`–`004`, `OD-010` | Business & Consolidated Currency Reports | `tests/integration/reports/`, performance volume suite | Phase 4 |
| `FR-BACKUP-001`–`004`, `ADR-010`, `ADR-011` | Encrypted Backup & Nitro Crypto | `quickCryptoAndStreaming.test.ts` (`5/5 PASS`), OPPO A16 `PBKDF2 112ms` (`PASS`), Drive upload Phase 4 | Crypto `PASS`; Drive Transfer Phase 4 |
| `FR-RESTORE-001`–`003`, `OD-008`, `OD-013`, `ARCH-FIX-001` §G | Restore, Safety Copy & Rollback | `streamingAndCrashRecovery.test.ts` (`2/2 PASS`), `Step 7.7` **`DEFERRED`** until Device B available | Sim `PASS`; 2-Device QA **`DEFERRED`** |
| `FR-SETTINGS-001`–`002`, `OD-009`, `SEC-001`–`005` | App Lock PIN, Biometric & Security | `corePrimitives.test.ts` (`5/5 PASS`), `expoSqliteClientGuard.test.ts` (`3/3 PASS`), Phase 4 Lock suite | Core/DB `PASS`; Lock UI Phase 4 |

---

## 3. Continuous Regression & Release Gate Policy

1. **Mandatory Pre-Merge Commands (`AGENTS.md` Rule #3):** Every feature PR or bug fix must pass:
   - `npm run typecheck` (`tsc --noEmit` -> exit `0`)
   - `npm run lint` (`eslint` layer boundary enforcement -> exit `0`)
   - `npm test` (`jest` unit + integration suites -> zero failures, zero skipped assertions)
2. **Release Candidate Android Device Gate (`OPPO A16`):**
   - Clean `npx expo prebuild --platform android --clean --no-install` + Release `arm64-v8a` APK build.
   - Install over previous build (`adb install --no-streaming -r`) to verify `MigrationRunner` upgrade preservation and cold boot telemetry.
3. **Outstanding Deferred Hardware QA Tracking (`Step 7.7`):**
   - Tracked in [TASKS.md](file:///d:/learning/RUVILO/TASKS.md) (`STEP-7.7` = `DEFERRED`). Release sign-off for multi-device disaster recovery requires executing backup on Physical Device A -> Google Drive `appDataFolder` -> restore & verify on distinct Physical Device B prior to public Play Store rollout.
