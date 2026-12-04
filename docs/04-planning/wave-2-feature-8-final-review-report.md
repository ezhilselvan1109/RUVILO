# RUVILO — Wave 2 Feature 8 (Income Management) Final Review Report

- **Date:** `2026-12-04`
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev`
- **Reviewed Baseline SHA:** `67cac53d992da68722880852c1d0ef5e6b094670` (`feat: add income management feature and test suite`), plus Phase 2 security & tenant-authorization hardening verified in local working tree
- **Governance Status:** **`APPROVAL_PENDING`** *(Not marked `OWNER_APPROVED`; awaiting explicit Owner decision before Feature 9 or Feature 10 begins)*
- **Final Recommendation:** **`APPROVE`**

---

## 1. Review Summary

- **Feature Scope:** Offline-first **Wave 2 — Feature 8: Income Management (`W2-F8`, `FR-INCOME-001`..`003`, `AC-INCOME-001`..`002`, `SCR-17`, `SCR-18`, `SCR-19`, `FIN-REC-001` Option A, `ADR-007`, `ADR-009`, `OD-001`, `OD-007` Option B)** strictly isolated per active `(owner_id, business_id)` without starting Feature 9 (`Expenses` / Month Closing `SCR-21`) or Feature 10 (`Cash Adjustments` / `SCR-20`).
- **Reviewed Commit & Local Hardening:** Inspected committed baseline `67cac53d992da68722880852c1d0ef5e6b094670`, identified and resolved a tenant-authorization weakness in `IncomeUseCases.verifyIncomeAttachment()` / `resolveAttachmentUri()` plus stricter `resolveAbsolutePath()` sanitization, expanded automated integration tests, built a fresh clean `arm64-v8a` Release APK (`45,241,813` bytes), and completed live QA on physical **OPPO A16 (`CPH2269`, Android `12` / API `31`)**.
- **Final Recommendation:** **`APPROVE`** — All domain integrity, tenant-isolation, `FIN-REC-001` reconciliation, TypeScript, ESLint, Jest (`18/18` suites, `76/76` tests), Android build, and physical OPPO A16 QA requirements pass with zero open high/critical defects.

---

## 2. Source Review

### A. Attachment Security ([AttachmentStorageService.ts](file:///d:/learning/RUVILO/src/features/income/services/AttachmentStorageService.ts))
- **App-Private Storage & Validation:** Receipts copy/write strictly under `${baseDocUri}/attachments/${businessId}/${attachmentId}${ext}` with MIME allow-listing (`image/`, `application/pdf`, `text/plain`), non-empty check, and `15 MiB` (`15 * 1024 * 1024` bytes) hard limit.
- **Traversal Protection:** `resolveAbsolutePath()` rejects empty strings, null bytes (`\0`), URI/drive separators (`:`), URL-encoded traversal sequences (`%2e`, `%2f`, `%5c`), and `.` / `..` path segments.
- **Post-Write Checksum Verification & Cleanup:** `stageReceiptCopy()` computes SHA-256 before writing, writes the file, reads persisted bytes back to verify byte size and SHA-256 digest match, and deletes the staged file on any write/verification exception so failed writes leave zero orphan files.
- **Non-Destructive Integrity Checks:** `verifyAttachment()` inspects `exists`, byte size, and SHA-256 read-back without deleting or modifying any file, returning `VERIFIED`, `MISSING`, or `CORRUPTED` gracefully while preserving parent income rows.
- **Non-Blocking Fallback:** `IncomeUseCases.tryStageAttachment()` warns cleanly (`"Transaction saved without receipt attachment: ..."`) if attachment staging fails after valid transaction inputs, saving the transaction cleanly per `FR-INCOME-001`.

### B. Tenant Isolation & Authorization ([IncomeUseCases.ts](file:///d:/learning/RUVILO/src/features/income/use-cases/IncomeUseCases.ts), [CategoryRepository.ts](file:///d:/learning/RUVILO/src/features/business/repositories/CategoryRepository.ts))
- **Mandatory Session Scope (`SessionGuard`):** Every read and write obtains `(ownerId, businessId)` exclusively from `SessionGuard.requireTenantScope()` and validates ownership against `businesses(id, owner_id)` via `assertValidTenantScope()`.
- **Review Fix Applied to `verifyIncomeAttachment()` & `resolveAttachmentUri()`:**
  - *Previous Gap in `67cac53`:* `verifyIncomeAttachment()` trusted caller-supplied `{ ownerId, businessId, relativePath, fileSizeBytes, sha256Hex }` without querying SQLite to confirm the attachment belonged to an income record owned by the active tenant; `resolveAttachmentUri()` lacked a session-folder prefix check.
  - *Hardened Implementation:* Added `SQLiteIncomeRepository.getIncomeAttachmentForVerification(scope, { incomeId, attachmentId? })` joining `attachments` with `income_transactions` (`entity_type = 'INCOME' AND it.status != 'DELETED'`) strictly inside `(scope.businessId, scope.ownerId)`. `verifyIncomeAttachment()` and `resolveAttachmentUri()` now query/verify ownership and `attachments/${scope.businessId}/` directory confinement **before** any filesystem operation executes.
- **Category & Business Safeguards:** `SQLiteIncomeRepository.assertCategoryUsable()` rejects categories belonging to another business or inactive categories; `SQLiteCategoryRepository` enforces `OD-001` archived-business read-only lock and case-insensitive uniqueness per business.

### C. Atomic Ledger Consistency, Reversal & Period Locks ([IncomeRepository.ts](file:///d:/learning/RUVILO/src/features/income/repositories/IncomeRepository.ts))
- **Dual-Write Transactions (`ADR-007` / `ADR-009`):** `createIncome()` writes `income_transactions` + matching `payment_records` (`source_type = 'INCOME'`, `direction = 'INFLOW'`, `status = 'POSTED'`) + optional `attachments` inside one `BEGIN IMMEDIATE` transaction via `TransactionManager`.
- **Database Uniqueness:** Schema partial index `uq_payrec_source_posted` (`UNIQUE (source_type, source_id) WHERE status = 'POSTED'`) prevents duplicate active payment ledger rows at SQLite level.
- **Open vs Closed Periods (`OD-007` Option B):** `updateIncome()` and `deleteIncome()` verify both source and target `period_month` are not `'CLOSED'` in `closed_periods`, atomically updating/reversing `payment_records` (`changes === 0` guard throws `DomainRuleError`) and cleaning up obsolete attachment files only post-commit.
- **Reversal & Replacement Integrity:** `reverseIncome()` requires an active income entry, verifies and atomically marks the original `POSTED` `payment_records` row as `'REVERSED'` (`!originalPay` or `payRevRes.changes === 0` aborts cleanly), prevents repeated reversal (`existing.status !== 'ACTIVE'`), requires a bounded non-empty reason, and in `Reverse & Replace` links `reverses_id` inside the same transaction so replacement failure rolls back the original reversal completely.
- **SQL & Security:** All queries across `IncomeRepository` and `CategoryRepository` use parameterized bindings (`?`) with escaped `LIKE` patterns (`\`) and zero plaintext/fallback DB logic.

### D. Income UI ([IncomeFormModal.tsx](file:///d:/learning/RUVILO/src/features/income/components/IncomeFormModal.tsx), [IncomeLedgerScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/IncomeLedgerScreen.tsx), [IncomeDetailScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/IncomeDetailScreen.tsx), [MoneyOverviewScreen.tsx](file:///d:/learning/RUVILO/src/features/income/screens/MoneyOverviewScreen.tsx))
- **State Lifecycle & Sync:** `IncomeFormModal` resets inputs strictly on closed-to-open transitions (`wasVisibleRef`), merges inline quick-created categories into `localAddedCategories` and notifies parents (`onCategoryCreated`) without clearing user inputs, and defaults away from inactive categories when opening `reverse_replace`. `IncomeLedgerScreen` preserves incoming `route.params.filterCategoryId` on initial mount (`prevScopeRef`).
- **Attachment UI Resilience:** `IncomeDetailScreen` calls `verifyIncomeAttachment({ incomeId, attachmentId })`, shows `SHA-256 Verified` when intact, and shows a non-blocking warning without breaking detail viewing when `MISSING` or `CORRUPTED`.
- **Accessibility & Theme Parity:** Interactive chips/links enforce `>= 48dp` minimum height (`81px–82px` verified at `272` override density on OPPO A16), and both **Daylight Light** and **Dark Ledger** themes render cleanly with live Dashboard / Money Overview consistency.

### E. FIN-REC-001 Financial Reconciliation
- **Verified Formulas (`financial-data-design.md` §4.1 & `functional-requirements.md` §11):**
  - **Physical Cash Balance:** $\sum \text{CASH Inflows} - \sum \text{CASH Outflows}$ (`payment_records` `WHERE payment_method = 'CASH' AND status = 'POSTED'`). `UPI`, `BANK`, and `CARD` inflows never touch drawer cash.
  - **Operating Surplus:** $\text{Total Active Income} - \text{Total Active Operating \& Paid Salary Expenses}$ (excludes opening cash, cash adjustments, and employee advances/repayments).
  - **Cash-Basis Net Profit:** $\text{Total Active Income} - \text{Non-Salary Operating Expenses} - \text{Paid Salary Expenses}$.
  - **Payable Salaries:** Unpaid finalized/partially-paid payroll obligation ($\text{net\_payable\_paise} - \text{paid\_paise}$) queried separately from `payroll_items`.
- **Intentional Formula Alignment Documented:** `Operating Surplus` and `Cash-Basis Net Profit` intentionally evaluate to identical cash-basis amounts because approved `FIN-REC-001` Option A defines Operating Surplus as `Total Active Income − Total Paid Operating & Salary Expenses`, which algebraically equals `Total Active Income − Non-Salary Operating Expenses − Paid Salary Expenses`, while distinguishing both metrics from cash-only drawer balance (`Physical Cash Balance`) and unpaid accrual liability (`Payable Salaries`). No approved formulas were altered.
- **Date-Window Validation:** `getFinRecMetrics()` validates `startDate <= endDate` and computes `channelInflowsPaise`, `totalActiveIncomePaise`, `operatingSurplusPaise`, and `cashBasisNetProfitPaise` for the requested range while keeping `REVERSED` and `DELETED` records excluded.

---

## 3. Automated Test Results

Executed cleanly after final code & test review fixes (and verified unchanged against post-doc gate run — see below):

| Command | Result | Scope & Metrics | Duration |
|---|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | **PASS (`exit 0`)** | Full strict TypeScript check across `src/` and `tests/` | `~3s` |
| `npm run lint` (`eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"`) | **PASS (`exit 0`)** | Zero errors or warnings | `~3s` |
| `npm test` (`jest`) | **PASS (`exit 0`)** | **`18/18` suites passed, `76/76` tests passed** (0 skipped/failed) | `35.105 s` *(pre-doc run)* |

Verified test coverage across all required Section 4 & Phase 2.B scenarios:
- `incomePolicy.test.ts`: Minor-unit validation, channel labels, period month derivation, reversal reason bounds, `FIN-REC-001` separation (`CASH`, `UPI`, `CASH_ADJUSTMENT`, `SALARY_ADVANCE`, `Paid Salary`, `Payable Salaries`).
- `incomeManagement.test.ts`: Direct `CASH`/`UPI`/`BANK`/`CARD` creation & `payment_records` match; `uq_payrec_source_posted` duplicate constraint; open-month edit/delete & attachment cleanup; closed-month create/edit/delete/move blocks (`OD-007`); standalone reversal, duplicate reversal block, empty reversal reason block, `DELETED` entry reversal block; closed-month `Reverse & Replace` rollback on invalid target month; SHA-256 verification (`VERIFIED`), tampered file (`CORRUPTED`), missing file (`MISSING`), non-destructive file preservation, traversal guards, and **pre-filesystem `TenantIsolationError` authorization on cross-business & cross-owner `verifyIncomeAttachment` / `resolveAttachmentUri` (`existsSpy` & `verifyAttachmentSpy` 0 calls)**; rollback attachment orphan cleanup; `OD-001` archived-business lock across create/edit/delete/reverse/category ops; custom category business isolation & case-insensitive duplicate block; `FIN-REC-001` date-window parity & inverted-date rejection.
- Full regression suites for Feature 1 (`ownerBusinessAndSecurity.test.ts`), Feature 3 (`employeeManagement.test.ts`), Feature 4 (`attendanceManagement.test.ts`), Feature 5 (`salaryConfiguration.test.ts`, `salaryTemplates.test.ts`), database foundation (`databaseFoundation.test.ts`), crypto/backup (`quickCryptoAndStreaming.test.ts`, `streamingAndCrashRecovery.test.ts`), and UI/theme (`componentLibraryAndTheme.test.ts`) all passed (`18/18`).

---

## 4. Android Build Evidence

- **Platform Check:** `app.json` declares `"platforms": ["android"]`, `"useSQLCipher": true`, `"allowBackup": false`; zero `ios/` directory (`HAS_IOS_DIR=False`).
- **Prebuild:** `npx expo prebuild --platform android --clean --no-install` succeeded cleanly.
- **Gradle Release Build:** `.\gradlew.bat assembleRelease --no-daemon "-PreactNativeArchitectures=arm64-v8a"` -> **`BUILD SUCCESSFUL`** in `24m 17s` (`490` actionable tasks).
- **APK Artifact:** `D:\learning\RUVILO\android\app\build\outputs\apk\release\app-release.apk`
- **Exact APK Size:** **`45,241,813` bytes**
- **Native Libraries Verified in APK (`lib/arm64-v8a/`):** `libexpo-sqlite.so` (`1,900,360` B), `libcrypto.so` (`4,978,952` B), `libQuickCrypto.so` (`9,445,216` B), `libNitroModules.so` (`982,376` B), `libhermesvm.so` (`2,141,744` B), `libreactnative.so` (`6,315,392` B), `librnscreens.so` (`101,064` B), and supporting JNI libs.

---

## 5. Physical Device QA

- **Device:** OPPO A16 (`CPH2269`, device ID `LRDYR8SKTW6HFE4D`), Android `12` (API `31`), override density `272` (`1.7 px/dp`).
- **Build Tested:** Fresh Release APK (`45,241,813` bytes), installed via `adb -s LRDYR8SKTW6HFE4D install --no-streaming -r`.
- **Fresh QA Screenshots (`docs/03-ui-ux/device-verification/f8_rev_*.png`):**

| Check Category | Verified On-Device Flow | Result | Evidence |
|---|---|---|---|
| Workspace & Initial Money State | App launch, SQLCipher DB reopen persistence, Dashboard (`₹1,250` cash / `₹4,750` income) -> `Money` tab | **PASS** | [f8_rev_money_overview.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_rev_money_overview.png) |
| Inline Quick Category & Form State Fix | Typed `₹750`, added `"Quick Dine-In"` inline -> `750` preserved & `"Quick Dine-In"` auto-selected | **PASS** | [f8_rev_quick_category.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_rev_quick_category.png) |
| Real SAF Attachment & `SHA-256 Verified` | Picked sample PNG via Android file picker, saved `₹750` `Cash`, opened `IncomeDetailScreen` -> rendered image + `SHA-256 Verified` pill | **PASS** | [f8_rev_receipt_verified.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_rev_receipt_verified.png) |
| 4 Channels + `FIN-REC-001` Cash Isolation | Added `BANK ₹1,500` & `CARD ₹500`; `Cash` stayed `₹2,000.00`, `UPI ₹3,500.00`, `Bank ₹1,500.00`, `Card ₹500.00`, `Operating Surplus ₹7,500.00`, `Cash-Basis Net Profit ₹7,500.00`, `5 active` | **PASS** | [f8_rev_all_channels.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_rev_all_channels.png) |
| Dashboard Consistency & `Back` Nav | Android hardware `KEYCODE_BACK` from detail/ledger; Dashboard matches Money (`₹2,000.00` Cash Drawer, `₹7,500.00` Operating Surplus & Net Profit) | **PASS** | [f8_rev_dashboard.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_rev_dashboard.png) |
| Cross-Business Tenant Isolation | Created `"Beta Store"` via `BusinessSwitcherModal` -> strictly `₹0.00` balances, `0 active`, no `Test` income leaked | **PASS** | [f8_rev_tenant_isolation.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_rev_tenant_isolation.png) |
| `48dp` Touch Targets | Verified UI bounds at `272` density (`+ Add Custom Income Category` = `81px`/`82px`, channel chips = `82px`) | **PASS** | `uiautomator dump` verified |
| Dual Themes (`Dark Ledger` & `Daylight Light`) | Switched to Dark Ledger on `More` -> verified `MoneyOverviewScreen`, restored Daylight Light | **PASS** | [f8_rev_dark_money.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_rev_dark_money.png) |
| Prior Baseline Build (`a918e86`) Live Flows | Open-period Edit (`₹1,000 -> ₹1,250`), Delete (`₹200`), Reverse (`₹500` Bank `REVERSED`), Duplicate Category rejection (`"Catering orders"`), numeric keyboard clearance | **PASS** *(baseline APK)* | [f8_income_detail.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_income_detail.png), [f8_income_ledger_reversed.png](file:///d:/learning/RUVILO/docs/03-ui-ux/device-verification/f8_income_ledger_reversed.png) |

**Deferred / Non-UI Checks (Covered by Automated Tests, Documented Honestly):**
- Closed-period `Reverse & Replace` trigger & `CORRUPTED`/`MISSING` local receipt disk-tampering states are not directly triggerable via live UI prior to Feature 9 (`SCR-21` Month Closing) without modifying app-private sandbox files on an unrooted device; both are thoroughly verified via SQLite integration tests in `incomeManagement.test.ts`.
- App Lock PIN screen was optional/off (`OD-009`), consistent with Wave 1 workspace config.

---

## 6. Defects and Resolutions

| Defect Identified | Root Cause | Resolution Implemented | Regression Test |
|---|---|---|---|
| **Caller-trusted `verifyIncomeAttachment()` & unconstrained `resolveAttachmentUri()`** | `IncomeUseCases.verifyIncomeAttachment()` trusted caller-supplied `ownerId`, `businessId`, and `relativePath` without querying DB ownership; `resolveAttachmentUri()` did not check active business folder. | Added `SQLiteIncomeRepository.getIncomeAttachmentForVerification()` (`attachments INNER JOIN income_transactions` scoped to active `SessionGuard`), switched `verifyIncomeAttachment` to `{ incomeId, attachmentId? }` checking DB + folder prefix **before** any FS call, and confined `resolveAttachmentUri()` to `attachments/${scope.businessId}/`. | `incomeManagement.test.ts` proves `TenantIsolationError` + `0` FS calls on cross-business & cross-owner probes. |
| **Missing post-write SHA-256 verification & path traversal guards** | `stageReceiptCopy()` did not verify written file on disk; `resolveAbsolutePath()` did not guard `%2e`, `\0`, or `:` schemes. | Hardened `resolveAbsolutePath()`, added post-write size/SHA-256 verification with `try/catch` orphan file deletion, and added non-destructive `verifyAttachment()`. | `incomeManagement.test.ts` validates `VERIFIED`, `CORRUPTED`, `MISSING`, and `../secret.db` blocks. |
| **Weak `payment_records` guard in `reverseIncome()` & missing range check** | `reverseIncome()` ignored missing `POSTED` `payment_records` row; `getFinRecMetrics()` did not reject `startDate > endDate`. | Added `!originalPay` and `payRevRes.changes === 0` `DomainRuleError` aborts plus `startDate > endDate` `ValidationError` guard. | `incomeManagement.test.ts` asserts inverted date rejection and rollback guarantees. |
| **UI state reset & touch target gaps (`< 48dp`)** | `IncomeFormModal` reset on `categories` change & omitted quick-added category merge; `IncomeLedgerScreen` wiped `filterCategoryId` on mount; secondary buttons were `34–40dp`. | Fixed `wasVisibleRef`, local category merge, `prevScopeRef` in `IncomeLedgerScreen`, `SHA-256 Verified` badge in `IncomeDetailScreen`, and upgraded targets to `48dp`. | Verified live on OPPO A16 (`f8_rev_quick_category.png`, `uiautomator` `81px–82px` height). |

---

## 7. Remaining Risks

1. **Month Closing UI (`SCR-21`):** End-to-end closed-period UX inside the app depends on Feature 9 (`Expenses` / Month Closing UI) to close months from the UI; SQLite & Feature 8 UI/Repository enforcement is complete and verified via `closed_periods` integration tests.
2. **QA Device Workspace Leftovers:** The QA device (`LRDYR8SKTW6HFE4D`) retains sample QA records (`"Test"` and `"Beta Store"` workspaces) used during manual verification; these affect only that local device DB.

---

## 8. Final Recommendation

- **Recommendation:** **`APPROVE`**
- **Rationale:** All security, tenant-isolation, attachment checksum, atomic ledger, `FIN-REC-001`, automated test (`18/18` suites, `76/76` tests), clean `arm64-v8a` Release APK (`45,241,813` B), and physical OPPO A16 runtime checks pass cleanly. Feature 8 (`W2-F8`) remains `APPROVAL_PENDING` awaiting explicit Owner Approval before starting Feature 9.
