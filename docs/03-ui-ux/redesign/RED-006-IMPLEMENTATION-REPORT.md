# RUVILO — `RED-006` Implementation Report: Home Dashboard Redesign

**Task:** `RED-006 — Home Dashboard Redesign`  
**Branch:** `ui-redesign`  
**Previous Stage:** `RED-005` (`OWNER_APPROVED_WITH_DOCUMENTED_QA_EXCEPTIONS`, authorizing `RED-006`)  
**Status:** `APPROVAL_PENDING` *(Stopped cleanly before `RED-007` awaiting Project Owner review.)*

---

## 1. Scope Implemented

- **Dashboard Visual Hierarchy & Layout ([DashboardScreen.tsx](file:///d:/learning/RUVILO/src/features/dashboard/screens/DashboardScreen.tsx)):**
  - Upgraded the Workspace Context summary card with an `AppIcon('building')` lavender badge, semantic `StatusPill` icons (`check`, `lock`, `shield`), a lavender `Categories` summary strip (`sliders` icon), and responsive wrapping action containers (`flexWrap: 'wrap'`, `minWidth: 180`) for `Edit / Archive Business` and `Security & PIN` so button labels never ellipsis-truncate on `360 dp` viewports.
  - Reorganized **Quick Actions** into a structured bordered `ListCard` with `SectionHeader` (`Quick Actions`, `"1-tap offline business workflows"`), preserving every existing action button, variant, disabled-on-archived rule, `testID`, `accessibilityLabel`, and navigation target (`Mark Attendance`, `+ Record Income`, `+ Record Expense`, `Issue Advance`, `Run Payroll` / `Payroll Runs`, `Cash Drawer`, and `Money & Cash` with `rightIcon="chevronRight"`).
  - Upgraded the hero **Physical Cash Balance** `MetricCard` (`home-physical-cash-card`) with `iconName="wallet"`, crisp surface elevation (`tint="default"`), status pill, and info action opening the `FIN-REC-001` bottom sheet, while preserving strict data independence across all four `FIN-REC-001` Option A metrics:
    1. **Physical Cash Balance** (`visibleSnapshot.todaySummary.physicalCashBalancePaise`)
    2. **Operating Surplus** (`visibleSnapshot.monthSummary.finRec.operatingSurplusPaise`)
    3. **Cash-Basis Net Profit** (`visibleSnapshot.monthSummary.finRec.cashBasisNetProfitPaise`)
    4. **Payable Salaries (Shown Separately)** (`visibleSnapshot.monthSummary.finRec.payableSalariesPaise`)
  - Structured **This Month Financial Summary** (`SectionHeader` with info icon button, tinted `MetricCard`s using `chart`, `wallet`, and `payroll` icons), **Today's Financial Snapshot** (`SectionHeader` + tinted compact `MetricCard`s), responsive 2×2 **Channel Balances / Channel Movement** tiles (`flexBasis: '48%', flexGrow: 1`, single-line auto-fitting `tabular-nums`), **Today's Attendance** & **Open Salary Advances** icon headers, strictly read-only **Recent Activity (`Latest 10`)** rows with direction-tinted icon boxes and overflow-safe amount formatting, and structured `KeyValueRow` rows inside the **Financial Metrics Policy (`FIN-REC-001`)** bottom sheet.
  - Zero hardcoded color literals (`HardcodedColorMatches=0`), full dual-theme parity (`Violet Light` default + `Dark Ledger`), `>= 48 dp` interactive touch targets, and zero changes to `GetDashboardSnapshotUseCase`, SQLite schema `v3`, repositories, navigation routes, or domain calculations.

---

## 2. Files Changed & Shared Components Reused

### Modified Application & Test Files
- [src/features/dashboard/screens/DashboardScreen.tsx](file:///d:/learning/RUVILO/src/features/dashboard/screens/DashboardScreen.tsx)
- [tests/unit/features/dashboardScreenUi.test.tsx](file:///d:/learning/RUVILO/tests/unit/features/dashboardScreenUi.test.tsx) *(added test 13 covering `RED-006` layout, `FIN-REC-001` modal `KeyValueRow`s, `Quick Actions` `SectionHeader`, large formatted INR figures, `tabular-nums`, and `360 dp` responsive header buttons)*

### Shared Components Reused (`src/shared/components/`)
- `SectionHeader`, `ListCard`, `MetricCard`, `AppButton`, `AppIcon`, `StatusPill`, `ToastBanner`, `EmptyState`, `LoadingSkeleton`, `BottomSheetModal`, `KeyValueRow`.

### Documentation Updated
- [TASKS.md](file:///d:/learning/RUVILO/TASKS.md)
- [CHANGELOG.md](file:///d:/learning/RUVILO/CHANGELOG.md)
- `docs/03-ui-ux/redesign/RED-006-IMPLEMENTATION-REPORT.md` *(this report)*

---

## 3. Verification Results

- **Hardcoded Color Audit (`DashboardScreen.tsx`):** `HardcodedColors=0`
- **Typecheck (`npm run typecheck`):** `tsc --noEmit` — `0` errors
- **Lint (`npm run lint`):** `eslint "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"` — `0` warnings/errors
- **Dashboard UI Suite (`npx jest tests/unit/features/dashboardScreenUi.test.tsx --maxWorkers=1`):** `13/13` tests `PASS`
- **Full Automated Suite (`npm test -- --maxWorkers=2`):** `35/35` suites, `159/159` tests `PASS`
- **Android Build (`npx expo prebuild --platform android --no-install` + `arm64-v8a` Release APK):** `BUILD SUCCESSFUL` (`47,246,334` bytes; SHA-256 `C2DDAB8EEACFD7BF9D6B07BBA22A43BB0C8E6C1ED627BC3C0E70F3E168840530`)
- **Physical Device Visual QA (`OPPO A16 / CPH2269`, `720×1600` / `360 dp` width, serial `LRDYR8SKTW6HFE4D`):**
  - Installed Release APK (`adb install -r`) and inspected live captures across:
    - Initial launch & settled top (`Edit / Archive Business` & `Security & PIN` wrap cleanly into full-width buttons without ellipsis truncation; `Quick Start` + `Physical Cash Balance` hero card crisp).
    - Mid-scroll (`Quick Actions`, `Cumulative Channel Balances`, `This Month Financial Summary` 4-metric independence & tinting, `This Month Channel Movement`).
    - Bottom-scroll (`Today's Financial Snapshot`, `Today's Attendance`, `Open Salary Advances`, read-only `Recent Activity`).
    - `FIN-REC-001` BottomSheetModal (`1. Cash Balance`..`4. Payable Salaries` structured `KeyValueRow` explanations).
    - **Dark Ledger** theme toggle on Home Dashboard + restored **Violet Light** default cleanly.
  - Note: On the test device workspace `Beta (INR)`, initial seed state is an empty workspace (`₹0.00` balances); populated large-currency states, negative-cash warnings, archived read-only banners, and owner/business switch isolation are verified via automated tests in [dashboardScreenUi.test.tsx](file:///d:/learning/RUVILO/tests/unit/features/dashboardScreenUi.test.tsx) (`Tests 5, 7, 8, 9, 10, 12, 13`).

---

## 4. Terminology Follow-Up Correction (`2026-12-05`)

- Corrected the hero metric card title in [DashboardScreen.tsx](file:///d:/learning/RUVILO/src/features/dashboard/screens/DashboardScreen.tsx) from `Physical Cash Balance` to **`Cash Balance`** per `OWNER_APPROVED_WITH_REQUIRED_TERMINOLOGY_FOLLOW_UP` (`FIN-REC-001`), while preserving the `visibleSnapshot.todaySummary.physicalCashBalancePaise` data source, financial calculations, formatting, layout, icons, and `testID="home-physical-cash-card"`.
- Updated the corresponding assertions in [dashboardScreenUi.test.tsx](file:///d:/learning/RUVILO/tests/unit/features/dashboardScreenUi.test.tsx) (verifying `Cash Balance` renders, the old `Physical Cash Balance` metric title is absent, and `Operating Surplus`, `Cash-Basis Net Profit`, and `Payable Salaries` remain separate) and verified `npx jest tests/unit/features/dashboardScreenUi.test.tsx --maxWorkers=1` (`13/13 PASS`), `npm run typecheck` (`0`), and `npm run lint` (`0`).
