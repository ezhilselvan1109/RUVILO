# RUVILO Navigation Architecture Specification (Step 9)

**Document Version:** `1.0.0` (`2026-12-03`)  
**Phase / Step:** Phase 3 — Step 9 (`COMPLETED` pending Phase 3 Owner Gate)  
**Target Platform:** Android (`API 26+` / React Navigation Native Stack + Bottom Tabs)  
**Alignment:** `ADR-005` (`SessionStore`), `ADR-007` (Isolation), `OD-001` (Archived Business), `OD-008` (Restore Safety), `OD-009` (Optional Lock), `ARCH-FIX-001` §G (Crash Recovery)

---

## 1. Root State-Machine Navigation Graph

Navigation reacts deterministically to boot diagnostics (`AppBootstrap` + `RestoreStateStore`) and `useSessionStore` (`activeOwnerId`, `activeBusinessId`, `isLocked`) so unauthenticated, crashed-restore, or contextless states can **never** expose ledger screens.

```mermaid
flowchart TD
    Launch["App Launch (BootSplash)"] --> CrashCheck{"restore_state.json IN_PROGRESS or ROLLBACK_PENDING?"}
    CrashCheck -->|Yes| AutoRollback["Auto Rollback Safety Copy -> Verify DB"]
    AutoRollback -->|Rollback Failed| RecoveryDiag["SCR-28 Restore Recovery Diagnostic Screen"]
    AutoRollback -->|Succeeded| InitDB["Open SQLCipher DB & Run MigrationRunner"]
    CrashCheck -->|No| InitDB

    InitDB -->|DB Fatal Error| RecoveryDiag
    InitDB -->|DB Ready| OwnerCheck{"Owners count > 0?"}

    OwnerCheck -->|No| Onboarding["Onboarding Stack: SCR-01 Welcome & SCR-02 Owner/Business Setup or SCR-25 Replace-Device Restore"]
    OwnerCheck -->|Yes| LockCheck{"App Lock Enabled (OD-009) & isLocked?"}

    LockCheck -->|Yes| LockScreen["SCR-03 App Lock (PIN + Biometric Fallback)"]
    LockScreen -->|Verified| BizCheck
    LockCheck -->|No| BizCheck{"activeBusinessId ACTIVE exists?"}

    BizCheck -->|No| EmptyBiz["SCR-06 Business Switcher / Create Business Prompt"]
    BizCheck -->|Yes| MainTabs["Main Workspace Bottom Tabs (Active Owner + Active Business)"]

    MainTabs --> TabHome["Tab 1: Home (Dashboard SCR-07)"]
    MainTabs --> TabLedger["Tab 2: Money (Cash/Income/Expense/Close SCR-17..21)"]
    MainTabs --> TabTeam["Tab 3: Team (Employees/Attendance/Payroll SCR-09..16)"]
    MainTabs --> TabReports["Tab 4: Reports (Business & Consolidated SCR-22..23)"]
    MainTabs --> TabMore["Tab 5: More (Backup/Restore/Owners/Biz/Settings SCR-24..27)"]
```

---

## 2. Navigation Containers & Route Map (`28` Screens Covered)

### 2.1 Root Stack (`RootStackParamList`)
1. `BootSplash` — Non-interactive loading shell (<500 ms target) executing crash marker check, SQLCipher key load, and `MigrationRunner`.
2. `RestoreRecoveryDiagnostic` (`SCR-28`) — Terminal safe mode when local DB or interrupted safety rollback fails I/O checks; offers Retry Rollback, Inspect Error Details, or Clean Drive Restore.
3. `OnboardingStack` (`SCR-01` Welcome -> `SCR-02` Create First Owner & Business, or jump to `SCR-25` Drive Restore for replacement devices).
4. `AppLockModal` (`SCR-03`) — Full-screen non-dismissible gate shown at cold launch (if `OD-009` lock is enabled) or when switching to a PIN-protected owner (`FR-OWNER-003`) or returning from background after timeout.
5. `MainTabs` (`5` Bottom Tabs anchored by persistent `ContextHeader` Owner/Business Switcher Pill).
6. **Global Modal Sheets (Accessible from Switcher Pill or FAB):**
   - `OwnerSwitcherSheet` (`SCR-04`) -> `OwnerFormScreen` (`SCR-05`)
   - `BusinessSwitcherSheet` (`SCR-06`) -> `BusinessFormScreen` (`SCR-08`)

### 2.2 Five Bottom Tabs & Feature Stacks

Keeping Android bottom tabs cleanly at **5 destinations** obeys Material/fintech ergonomics without horizontal crowding on `360 dp` (`OPPO A16`) screens:

| Tab | Icon Label | Root Screen | Nested Stack Screens |
|---|---|---|---|
| **1. Home** | `Home` | `DashboardScreen` (`SCR-07`) | Quick Action Sheet (`+ Income`, `+ Expense`, `Mark Attendance`, `Cash Drawer`, `Issue Advance`); Business Settings Shortcut |
| **2. Money** | `Money` | `MoneyOverviewScreen` (`SCR-17` Cash Drawer + Channel Totals) | `TransactionsHubScreen` (`SCR-18` Income/Expense List + Form + Receipt Attach); `TransactionDetailScreen` (`SCR-19` Reverse/Delete/Audit); `CashAdjustmentScreen` (`SCR-20`); `ClosedPeriodsScreen` (`SCR-21`) |
| **3. Team** | `Team` | `EmployeeDirectoryScreen` (`SCR-09`) | `EmployeeProfileScreen` (`SCR-10` Create/Edit/Profile/Status); `AttendanceBoardScreen` (`SCR-11` Daily + Bulk + Correction History); `SalaryStructureScreen` (`SCR-12`); `SalaryAdvanceLedgerScreen` (`SCR-13` Issue/Repay); `PayrollPeriodsScreen` (`SCR-14`); `PayrollPeriodDetailScreen` (`SCR-15` Preview/Finalize/Pay); `SalarySlipScreen` (`SCR-16`) |
| **4. Reports** | `Reports` | `BusinessReportsScreen` (`SCR-22` Income, Expense, Attendance, Salary, Advance, Cash Flow + PDF/CSV Export) | `ConsolidatedOwnerReportsScreen` (`SCR-23` Active Owner Only, Grouped Strictly by Currency per `OD-010`) |
| **5. More** | `More` | `SettingsHubScreen` (`SCR-27`) | `OwnerManagementScreen` (`SCR-04`/`SCR-05`); `BusinessManagementScreen` (`SCR-06`/`SCR-08` Archive/Empty Delete); `BackupRestoreHubScreen` (`SCR-24`); `DriveRestoreFlowScreen` (`SCR-25` Version Picker -> Warning -> Safety Copy -> Verify -> Reboot Workspace); `RecoveryCredentialsScreen` (`SCR-26` Passphrase Rotate + Optional Recovery Key Setup/Reveal) |

---

## 3. Navigation Guards, Context Isolation & State Hygiene

1. **Owner Switch Reset Guard (`FR-OWNER-003`, `FR-OWNER-004`):**
   - Selecting a different owner verifies local PIN/biometrics if enabled, then atomically replaces `activeOwnerId`, auto-selects that owner's first `ACTIVE` business (or `null` -> Empty Business prompt), resets all stacked routes inside `MainTabs` back to root (`CommonActions.reset`), and purges cached list filters from memory.
2. **Business Switch Reset Guard (`FR-BUSINESS-003`):**
   - Switching `activeBusinessId` keeps the user on the same logical module tab (`Home`, `Money`, `Team`, or `Reports`) but pops nested employee/payroll/transaction detail routes so a record from Business A can **never** stay open under Business B's header.
3. **Archived Business Guard (`OD-001`):**
   - `ARCHIVED` businesses never appear in the quick header switcher or transaction creation flows. They remain inspectable read-only from **Business Management -> Archived Businesses** and included in **Owner Consolidated Reports** (`FR-REPORT-004`).
4. **Hardware Back Button Behavior (`Android`):**
   - On `AppLockModal`: Hardware back is intercepted (`BackHandler`) and backgrounds the app instead of bypassing the lock.
   - On `DriveRestoreFlowScreen` during swap phase: Hardware back is disabled with a clear progress banner (`Restoring verified backup — do not close`) so the user doesn't abort midway (`ARCH-FIX-001` §G).
5. **AppState Background Lock & Privacy:**
   - Listening to `AppState` (`background` -> `active`): if App Lock (`OD-009`) is active and lock timeout elapsed, `SessionStore.setLocked(true)` activates `AppLockModal` before any financial screen renders.

---

## 4. Universal Loading, Empty, Error & Offline State Rules

| Screen / Flow | Loading State | Empty State | Error / Guard State | Offline State |
|---|---|---|---|---|
| **Dashboard (`SCR-07`)** | Skeleton KPI cards + list placeholders (`NFR-PERF-001`) | Prompt to record first transaction or add employee; 1-tap primary CTA | Inline banner + Retry button without losing shell | Full capability; shows `Offline Ready · Encrypted` badge |
| **Employees / Attendance** | Row skeleton (`6` rows) | Illustrated empty directory -> `+ Add Employee` CTA | Validation error inline; duplicate date prevented with clear toast + jump-to-edit | 100% functional |
| **Payroll Periods** | Calculation progress overlay for up to `100` staff (`<= 1.5s` target) | `No payroll generated yet` -> `Generate Payroll` (`OD-006` manual) | Finalized immutability banner (`OD-002`); block over-payment beyond net payable | 100% functional |
| **Money / Cash Drawer** | Transaction list skeleton | `No entries for selected month` -> Quick `+ Income` / `+ Expense` / `Set Opening Cash` | `Closed Period (YYYY-MM)` banner locks edits until controlled reopen (`OD-007`) | 100% functional |
| **Reports (`SCR-21`/`SCR-22`)** | Chart/table shimmer | Clear `No activity in selected range` card | Cross-currency warning banner in Consolidated view (`OD-010`: totals separated per currency) | 100% functional (PDF/CSV share via Android share sheet) |
| **Drive Backup & Restore** | Stepper progress (`Snapshot -> Encrypt -> Resumable Upload` / `Download -> Decrypt -> Safety Copy -> Verify`) | `Not Connected to Google Drive` onboarding card with scope explanation (`drive.appdata`) | **Offline notice** ("Internet needed only for Google Drive; all business records stay saved locally"); `401/403` -> `Reconnect Drive`; tampered/wrong passphrase error preserves live DB untouched | Backup/Restore disabled safely with explicit offline reason; history still browsable locally |
