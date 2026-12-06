# RUVILO — `RED-014` Implementation Report: Regression and Visual QA

- **Task:** `RED-014 — Regression and Visual QA`
- **Branch:** `ui-redesign`
- **Starting Repository HEAD:** `5965b4efe583e565ed5ef64b6ec9bf6e1380700c`
- **Predecessor:** `RED-013` (`COMPLETED / OWNER_APPROVED`; Option A missing-reference exception for `SCR-20` accepted on `2026-12-06`; approval recorded in [REDESIGN-APPROVAL-RECORD.md](REDESIGN-APPROVAL-RECORD.md) §24)
- **Next Task:** `RED-015` (`BLOCKED / NOT_STARTED` until `RED-014` receives explicit owner approval)
- **Status:** `COMPLETED / APPROVAL_PENDING` (`OWNER_APPROVAL_PENDING`)

---

## 1. Executive Summary

- Executed full static, automated, accessibility, Release APK, and read-only **OPPO A16 (`CPH2269`, `LRDYR8SKTW6HFE4D`)** device visual QA across the entire redesigned RUVILO UI stack (`RED-002` through `RED-013`).
- Preserved all **`D1–D5` architectural and domain guardrails**: SQLite `schema v3`, SQLCipher encryption, use-cases/policies/repositories, `FIN-REC-001` financial metric isolation (`Cash Balance`, `Operating Surplus`, `Cash-Basis Net Profit`, `Payable Salaries` strictly separate), canonical 5-tab navigation (`Home`, `Money`, `Team`, `Reports`, `More`), and `W4-F11` (`SCR-22`/`SCR-23`) + `W4-F12` (`SCR-24`–`SCR-26`/`SCR-28`) remaining `NOT_IMPLEMENTED`.
- Identified and resolved **`DEF-014-001`** (`MINOR` typography & screen-reader gap on Reversal Lineage navigation `<Pressable>` buttons in `ExpenseDetailScreen.tsx` and `IncomeDetailScreen.tsx`), added cross-cutting regression suite [red014FullRegressionQa.test.tsx](../../../tests/unit/redesign/red014FullRegressionQa.test.tsx) (`3/3` `PASS`), verified `npm run typecheck` (`0` errors), `npm run lint` (`0` warnings/errors), full Jest suite (`43/43` suites, `208/208` tests `PASS`), built `arm64-v8a` Release APK (`47,297,918` bytes, SHA-256 `18EB3488A76FE676A7117DB138C97517CA1BB76937376F6B833A38924BD308AB`), and captured `11` unedited **OPPO A16 (`CPH2269`)** PNG proofs spanning Violet Light, Switchers, Dark Ledger tabs, IME keyboard sheet avoidance, and clean Violet Light restoration with zero mutations to live `Beta` financial records.

---

## 2. QA Scope

### Covered Area & Tasks (`RED-002`–`RED-013`)
1. **Design Tokens & Component System (`RED-002`, `RED-003`):** Light (`Violet Light`) and Dark (`Dark Ledger`) palette parity, gradient stops, semantic status colors, spacing/radii, `48 dp` minimum touch targets, `tabular-nums`, and all `36` exported shared primitives plus `34` `AppIconName` SVG icons.
2. **Auth, Onboarding, Owner & Business (`RED-004`, `RED-005`):** `OnboardingScreen`, `AppLockScreen`, `OwnerProfileScreen`, `OwnerSwitcherModal`, `BusinessListScreen`, `BusinessFormModal` / `BusinessEditScreen`, `BusinessSwitcherModal`, and canonical 5-tab `WorkspaceShellScreen` + `ContextHeader` + `BottomTabBar`.
3. **Home Dashboard (`RED-006`):** `DashboardHomeScreen` (status pills, Cash Balance hero card, Quick Actions 2-column grid, Cumulative Channel Balances).
4. **Employees & Attendance (`RED-007`):** `EmployeeDirectoryScreen`, `EmployeeProfileScreen`, `AttendanceBoardScreen`, `AttendanceHistoryScreen` (strictly text-only `CodeBadge` identification — zero avatars or initials).
5. **Salary Config, Templates & Advances (`RED-008`, `RED-009`):** `SalaryManagementScreen`, `SalaryStructureScreen`, `SalaryTemplateListScreen`, `SalaryTemplateFormScreen`, `SalaryTemplateDetailsScreen`, `AssignSalaryTemplateScreen`, `SalaryAdvanceLedgerScreen` + modular advance sheets.
6. **Payroll & Money (`RED-010`, `RED-011`, `RED-012`, `RED-013`):** `PayrollPeriodsScreen`, `PayrollPeriodDetailScreen`, `SalarySlipScreen`, `MoneyOverviewScreen`, `IncomeLedgerScreen`, `IncomeDetailScreen`, `ExpenseLedgerScreen`, `ExpenseDetailScreen`, `ClosedPeriodsScreen`, `CashAdjustmentScreen`, `SettingsHubScreen`, and Wave 4 boundary placeholders.

### Explicit Boundary (`D5`)
- **Out of Scope (`NOT_IMPLEMENTED`):** `W4-F11` (`SCR-22` Business Reports & Exports, `SCR-23` Owner Consolidated Reports, `src/features/reports/`) and `W4-F12` (`SCR-24`–`SCR-26`, `SCR-28`, live Google Drive OAuth/backup/restore) were verified absent from active workflows.

---

## 3. Complete Screen and Component Coverage Matrix

| Wave / Task | Screen IDs / Primitives | Verification Method | Result | Notes |
|---|---|---|---|---|
| `RED-002` & `RED-003` | Theme Tokens (`Violet Light` / `Dark Ledger`) & `36` Shared Components / `34` Icons | Automated Jest (`componentLibraryAndTheme.test.ts`, `red014FullRegressionQa.test.tsx`) + Static grep + Device | **PASS** | `0` hardcoded colors outside `tokens.ts`/`gradients.ts`; all `34` `AppIconName` entries rendered cleanly. |
| `RED-004` | `SCR-01`..`SCR-04` Onboarding, App Lock, Owner/Business Setup, Switchers | Automated tests + Live OPPO A16 QA (`OwnerSwitcherModal`, `BusinessSwitcherModal`) | **PASS** | Switcher gap (`RED-004`) closed via live OPPO A16 captures (`red014_owner_switcher.png`, `red014_business_switcher.png`); fresh Onboarding wipe & live biometric hardware deferred (`DEF-014-002`, `DEF-014-003`). |
| `RED-005` | Canonical 5-Tab Shell, `WorkspaceShellScreen`, `ContextHeader`, `BottomTabBar`, Business Switcher/Management | Automated Jest (`appShellAndNavigation.test.tsx`, `red014FullRegressionQa.test.tsx`) + Live OPPO A16 QA | **PASS** | All `5` canonical tabs (`Home`, `Money`, `Team`, `Reports`, `More`) verified cleanly in both themes. |
| `RED-006` | `SCR-07` Home Dashboard (`DashboardHomeScreen`) | Automated Jest (`dashboardScreenUi.test.tsx` `13/13`) + Live OPPO A16 QA (`Violet Light` & `Dark Ledger`) | **PASS** | `red014_violet_home.png`, `red014_dark_home.png`, `red014_violet_light_restored.png` clean. |
| `RED-007` | `SCR-09`..`SCR-11`, `SCR-11b` Employees & Attendance | Automated Jest (`employeeAndAttendanceUi.test.tsx` `5/5`) + Static avatar audit + Live OPPO A16 (`Team` tab) | **PASS** | `0` avatars/initials (`getInitials`, `avatar`, `profilePic`); `EMP-001` rendered cleanly in Dark Ledger (`red014_dark_team.png`). |
| `RED-008` | `SCR-12`..`SCR-12f` Salary Overview, Structure & Templates | Automated Jest (`salaryScreensUi.test.tsx` `7/7`, `salaryConfiguration.test.ts`) | **PASS** | Layout, `SALARY_PAYMENTS` / finalized-payroll guards, and tabular numerals verified via automated suite. |
| `RED-009` | `SCR-13` Salary Advances & Modular Sheets | Automated Jest (`advanceScreensUi.test.tsx` `7/7`) | **PASS** | `FIN-REC-001` Cash Drawer pill, repayment & audit sheets verified via automated suite. |
| `RED-010` | `SCR-14`..`SCR-16` Payroll Periods, Period Detail & Salary Slip | Automated Jest (`payrollScreensUi.test.tsx` `7/7`, `payrollManagement.test.ts`, `flagSecureService.test.ts`) | **PASS** | Android `FLAG_SECURE` hook and `W3-Q6` attendance guard preserved. |
| `RED-011` | `SCR-17`, `SCR-18`, `SCR-18a`, `SCR-18b` Money Overview & Income | Automated Jest (`incomeScreensUi.test.tsx` `7/7`, `red014FullRegressionQa.test.tsx`) + Live OPPO A16 QA (`Violet Light` & `Dark Ledger`) | **PASS** | Fixed `DEF-014-001` in `IncomeDetailScreen.tsx`; `FIN-REC-001` separation verified in `red014_violet_money.png` & `red014_dark_money.png`. |
| `RED-012` | `SCR-19`, `SCR-19a`, `SCR-19b`, `SCR-21` Expenses & Month Closing (`OD-007`) | Automated Jest (`expenseScreensUi.test.tsx` `7/7`, `red014FullRegressionQa.test.tsx`) + Live OPPO A16 QA (`ExpenseFormModal` IME test) | **PASS** | Fixed `DEF-014-001` in `ExpenseDetailScreen.tsx`; live IME keyboard test (`red014_keyboard_form_sheet.png`) confirmed clean field visibility above keyboard without saving. |
| `RED-013` | `SCR-20` Cash Adjustment, `SCR-27` Settings Hub, Wave 4 Boundaries | Automated Jest (`cashAndSettingsScreensUi.test.tsx` `6/6`) + Live OPPO A16 QA (`Dark Ledger` Settings & Reports) | **PASS** | Option A missing-reference exception respected for `SCR-20`; `W4-F11`/`W4-F12` boundaries intact (`red014_dark_settings.png`, `red014_dark_reports.png`). |

---

## 4. Dual-Theme Verification (`Violet Light` vs `Dark Ledger`)

- Static audit confirmed **`0` hardcoded color literals** (`#[0-9a-fA-F]{3,8}` / `rgba?(`) across all application files outside [tokens.ts](../../../src/theme/tokens.ts) and [gradients.ts](../../../src/theme/gradients.ts).
- Automated check in [red014FullRegressionQa.test.tsx](../../../tests/unit/redesign/red014FullRegressionQa.test.tsx) verified 100% key parity between `VioletLightTokens` and `DarkLedgerTokens`, distinct semantic colors (`success`, `warning`, `danger`, `info`), and both `light` and `dark` screen rendering (`ExpenseDetailScreen` Light + `IncomeDetailScreen` Dark).
- Live **OPPO A16** theme switching (`Violet Light` -> `Dark Ledger` -> `Violet Light` persisted cleanly across app tabs) visually verified contrast, surface hierarchy, primary/border colors, and active tab styling (`Home`, `Money`, `Team`, `Reports`, `Settings`, `ExpenseFormModal`), ending restored to `Violet Light`.

---

## 5. Functional & Domain Regression Results

- **Zero changes** were made to SQLite `schema v3`, migrations, repositories, domain policies/calculations, backup/restore streaming pipelines, `@app/container.ts`, navigation route names/params, or authentication gates.
- All financial, payroll, expense, income, advance, attendance, cash drawer (`OD-014`), closed-month (`OD-007`), archived-business (`OD-001`), and security/privacy (`OD-009`, `FLAG_SECURE`) integration tests continued passing without modification or assertion relaxation.

---

## 6. Accessibility & Layout Audit Findings

- **Touch Targets:** Verified `tokens.minTouchTargetDp = 48` and zero interactive `<Pressable>` controls below `48 dp` in the redesigned flows.
- **Semantics & Labels:** Verified `accessibilityRole` presence across redesigned interactive `<Pressable>` elements; closed `DEF-014-001` so Reversal Lineage navigation cards announce full descriptive context (`Open original reversed ...` / `View replacement ...`).
- **Numeric & Label Integrity:** Fixed missing `fontVariant: ['tabular-nums']` on Reversal Lineage amount lines (`DEF-014-001`); confirmed zero sub-`11 px` text styles, zero employee avatars/initials placeholders, and zero raw enum codes leaked into visible UI text.
- **IME / Bottom Sheet Layout:** Live OPPO A16 capture (`red014_keyboard_form_sheet.png`) confirmed `BottomSheetModal` + `KeyboardAvoidingView` keeps focused form inputs clearly visible above the Android keyboard.

---

## 7. Device QA Evidence (OPPO A16 `CPH2269`, `LRDYR8SKTW6HFE4D`)

All `11` unedited PNG captures below were pulled directly from `LRDYR8SKTW6HFE4D` over ADB, visually inspected before citation, and committed under `docs/03-ui-ux/device-verification/`. Live `Beta` financial data remained completely unmutated (`0` transactions, `0` cash adjustments, App Lock `Off`).

| Screen / State | Theme | Capture Link | Verified Outcome |
|---|---|---|---|
| **Home Dashboard** | Violet Light | [red014_violet_home.png](../device-verification/red014_violet_home.png) | Crisp header, `Beta (INR)`, `Offline · Encrypted`, Cash Balance `₹0.00`, Quick Actions grid, 5 bottom tabs. |
| **Owner Switcher Sheet** | Violet Light | [red014_owner_switcher.png](../device-verification/red014_owner_switcher.png) | `Switch Local Owner` sheet, isolated workspace card, `+ Add New Owner Profile`; dismissed via Back without mutation. |
| **Business Switcher Sheet** | Violet Light | [red014_business_switcher.png](../device-verification/red014_business_switcher.png) | `Switch Business · Ezhil` sheet, `Beta INR Active`, `+ Create New Business`; dismissed via Back without mutation. |
| **Money & Cash Overview** | Violet Light | [red014_violet_money.png](../device-verification/red014_violet_money.png) | Period filters, `Cash Balance ₹0.00`, strict `FIN-REC-001` cards (`Operating Surplus`, `Cash-Basis Net Profit`, `Payable Salaries`), channels summary. |
| **Settings Hub** | Dark Ledger | [red014_dark_settings.png](../device-verification/red014_dark_settings.png) | `Dark Ledger` active segment (`#3B82F6`), sharp card elevation, readable labels and subtitles. |
| **Home Dashboard** | Dark Ledger | [red014_dark_home.png](../device-verification/red014_dark_home.png) | High-contrast dark surface hierarchy, emerald Cash Balance card border, legible Quick Actions. |
| **Money & Cash Overview** | Dark Ledger | [red014_dark_money.png](../device-verification/red014_dark_money.png) | Distinct semantic tint borders/fills on `Operating Surplus`, `Cash-Basis Net Profit`, and `Payable Salaries`. |
| **Team Directory (`SCR-09`)** | Dark Ledger | [red014_dark_team.png](../device-verification/red014_dark_team.png) | `1 Total / 1 Active / 0 Inactive`, `EMP-001` `CodeBadge`, zero avatars/initials, clean workflow shortcuts. |
| **Reports Tab (Wave 4 Pending)** | Dark Ledger | [red014_dark_reports.png](../device-verification/red014_dark_reports.png) | Honest `Wave 4 Reports Module Pending` notice and 5 architectural guarantee `KeyValueRow` rows. *(Cosmetic note: literal backticks appear around `` `OD-010` `` in body text.)* |
| **Expense Form + Android IME** | Dark Ledger | [red014_keyboard_form_sheet.png](../device-verification/red014_keyboard_form_sheet.png) | Focused `Vendor / Payee (Optional)` input highlighted clearly above Android soft keyboard; cancelled via Back with zero writes. |
| **Home Restored cleanly** | Violet Light | [red014_violet_light_restored.png](../device-verification/red014_violet_light_restored.png) | Theme restored cleanly back to `Violet Light`; device returned to Android Home. |

---

## 8. Automated Verification & Build Results

- **TypeScript (`npm run typecheck`):** `tsc --noEmit` — **`0` errors** (`TSC=0`).
- **ESLint (`npm run lint`):** `eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"` — **`0` errors / `0` warnings** (`LINT=0`).
- **Full Jest Suite (`npx jest --runInBand`):** **`43/43` test suites passed, `208/208` tests passed** (`JEST=0`, `0` failed, `0` skipped), including new [red014FullRegressionQa.test.tsx](../../../tests/unit/redesign/red014FullRegressionQa.test.tsx) (`3/3` `PASS`).
- **Android Release Build (`ANDROID_HOME=R:\`, `expo prebuild --platform android --no-install`, `.\gradlew.bat assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a`):**
  - **Result:** `BUILD SUCCESSFUL`
  - **Artifact:** `android/app/build/outputs/apk/release/app-release.apk`
  - **Size:** `47,297,918` bytes
  - **SHA-256:** `18EB3488A76FE676A7117DB138C97517CA1BB76937376F6B833A38924BD308AB`

---

## 9. Defect Register

| Defect ID | Severity | Area / File(s) | Description | Resolution Status |
|---|---|---|---|---|
| `DEF-014-001` | `MINOR` | `ExpenseDetailScreen.tsx`, `IncomeDetailScreen.tsx` | Reversal Lineage navigation `<Pressable>` buttons rendered formatted currency amounts without `fontVariant: ['tabular-nums']` and lacked descriptive `accessibilityLabel` strings. | **FIXED** & verified by TypeScript, ESLint, and regression test #3 in [red014FullRegressionQa.test.tsx](../../../tests/unit/redesign/red014FullRegressionQa.test.tsx). |
| `DEF-014-002` | `INFORMATIONAL` | Live hardware biometrics (`OPPO A16`) | `REAL_DEVICE_BIOMETRIC_AUTHENTICATION: NOT_VERIFIED` — App Lock was kept `Off` during read-only live QA against `Beta`, leaving physical fingerprint/biometric prompt hardware authentication unexercised on-device. | **DEFERRED** (covered by automated security/policy tests). |
| `DEF-014-003` | `INFORMATIONAL` | Live DB-mutating / fresh onboarding flows | Fresh `OnboardingScreen` live database wipe walkthrough, multi-owner/business creation, live populated ledger/reversal/closing writes against `Beta`, and 2-device `STEP-7.7` backup/restore transfer were not executed on live `Beta` to protect active device state. | **DEFERRED** (covered by automated UI + SQLite integration suites). |

*Carryover pre-redesign QA notes tracked accurately:* `STEP-7.7` (physical 2-device local backup transfer) and `F7-REV-003` (minor cosmetic copy such as literal backticks around `` `OD-010` `` inside the `Reports` pending placeholder body copy) remain documented non-blocking items.

---

## 10. Remaining Risks & Mitigations

- **Live `Beta` Populated Lists & Biometric Hardware (`DEF-014-002`, `DEF-014-003`):** Live hardware QA kept `Beta` unmutated (`0` financial transactions, PIN off). Mitigated by `43` passing Jest unit & integration suites (`208` tests) exercising populated ledgers, reversals, closed months, salary templates, payroll settlements, SQLite encryption, and security/PIN flows.
- **Wave 4 Feature Boundary (`D5`):** `Reports` (`W4-F11`) and `Google Drive Backup & Restore` (`W4-F12`) show explicit pending boundaries and remain unimplemented prior to Wave 4 authorization.

---

## 11. Files Changed in `RED-014`

- [ExpenseDetailScreen.tsx](../../../src/features/expenses/screens/ExpenseDetailScreen.tsx) — added `fontVariant: ['tabular-nums']` and descriptive `accessibilityLabel`s on Reversal Lineage navigation buttons (`DEF-014-001`).
- [IncomeDetailScreen.tsx](../../../src/features/income/screens/IncomeDetailScreen.tsx) — added `fontVariant: ['tabular-nums']` and descriptive `accessibilityLabel`s on Reversal Lineage navigation buttons (`DEF-014-001`).
- [red014FullRegressionQa.test.tsx](../../../tests/unit/redesign/red014FullRegressionQa.test.tsx) — cross-cutting static, theme, navigation, and `DEF-014-001` runtime regression test suite (`3/3` `PASS`).
- `docs/03-ui-ux/device-verification/red014_*.png` (`11` unedited **OPPO A16** captures listed in Section 7).
- [RED-014-IMPLEMENTATION-REPORT.md](RED-014-IMPLEMENTATION-REPORT.md) (this QA report).
- [TASKS.md](../../../TASKS.md), [CHANGELOG.md](../../../CHANGELOG.md), and [REDESIGN-APPROVAL-RECORD.md](REDESIGN-APPROVAL-RECORD.md) §25.

---

## 12. Final QA Assessment

- **Recommendation:** `PASS` (`READY FOR OWNER REVIEW` of `RED-014`; **not self-approved**).
- **Gate Status:** `RED-014` is **`COMPLETED / APPROVAL_PENDING / OWNER_APPROVAL_PENDING`**. **`RED-015` remains `BLOCKED / NOT_STARTED`** until explicit Project Owner approval of `RED-014`.
