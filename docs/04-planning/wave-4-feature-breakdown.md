# RUVILO — Wave 4 Feature Breakdown & Execution Plan (`W4-F2`, `W4-F11`, `W4-F12`)

- **Document Type:** Wave 4 Planning, Dependency Breakdown & Task Sequence
- **Date:** `2026-12-04` *(Updated `2026-12-05`)*
- **Repository:** `https://github.com/ezhilselvan1109/RUVILO`
- **Branch:** `dev`
- **Commencement Baseline:** Formal Wave 3 Closure (`WAVE-3 = COMPLETED / OWNER_APPROVED` per [wave-3-closure-assessment.md](file:///d:/learning/RUVILO/docs/04-planning/wave-3-closure-assessment.md)) + Project Owner Wave 4 Commencement Authorization (`2026-12-04`)
- **Current Governance Status:**
  - `WAVE-1`, `WAVE-2`, `WAVE-3`: **`COMPLETED / OWNER_APPROVED`**
  - **`WAVE-4`**: **`IN_PROGRESS`** *(commenced `2026-12-04`; first eligible module **`W4-F2`** active)*
  - **SQLite Schema:** **`v3` ACTIVE / IMPLEMENTED** (`0003_standard_work_minutes.ts`)
  - **Open Deferred QA & Risks Preserved:** `6` deferred Wave 2 QA items (`REAL_DEVICE_BIOMETRIC_AUTHENTICATION = NOT_VERIFIED`, `STEP-7.7 = DEFERRED`, etc.) + `F7-REV-003` (`ACCEPTED OPEN TEST-COVERAGE GAP / DEFERRED`) + `F7-REV-002`/`004` (`DEFERRED TO FUTURE MAINTENANCE`) + `F7-REV-005` (`ACCEPTED AS NON-BLOCKING`)

---

## 1. Authoritative Wave 4 Scope (`3` Modules)

Per [feature-implementation-plan.md](file:///d:/learning/RUVILO/docs/04-planning/feature-implementation-plan.md) §§1–2, Wave 4 (**Insights & Disaster Recovery**) consists strictly of three modules:

1. **`W4-F2` — Feature 2: Full Dashboard Metrics (`src/features/dashboard/`, `SCR-07`)**
   - Requirements: `FR-DASH-001`, `FR-DASH-002`, `FIN-REC-001`, `NFR-USABILITY-001`, `NFR-PERF-001` (`< 300 ms`)
   - Acceptance Criteria: `AC-DASH-001`
   - Current baseline note: Existing [DashboardScreen.tsx](file:///d:/learning/RUVILO/src/features/dashboard/screens/DashboardScreen.tsx) already renders workspace switcher cards, `FIN-REC-001` metrics via `incomeUseCases.getFinRecSummary()`, and navigation quick actions; `W4-F2` completes the dedicated read-only `DashboardSummaryQueryRepository`, `GetDashboardSnapshotUseCase`, today's attendance summary (`Present`/`Absent`/`Half-Day`/`Leave`/`Holiday`/`Unmarked`), today + current-month channel & financial splits (`Cash`, `UPI`, `Bank`, `Card`), open advances balance/count, and the recent 10-item activity feed.
2. **`W4-F11` — Feature 11: Reports & Exports (`src/features/reports/`, `SCR-22`, `SCR-23`)**
   - Requirements: `FR-REPORT-001`–`004`, `OD-001` (include `ARCHIVED` in consolidated reports), `OD-007` (report views never auto-close months), `OD-010` (strict currency segregation; never combine unlike currencies), `NFR-PERF-002` (`<= 1.5 s` monthly / `<= 3.0 s` 5-year)
   - Acceptance Criteria: `AC-REPORT-001`–`003`
3. **`W4-F12` — Feature 12: Google Drive Backup & Restore UI (`src/features/backup/`, `src/features/restore/`, `SCR-24`, `SCR-25`, `SCR-26`, `SCR-28`)**
   - Requirements: `FR-BACKUP-001`–`004`, `FR-RESTORE-001`–`003`, `OD-008`, `OD-013`, `ADR-010`, `ADR-011`, `ADR-012`
   - Acceptance Criteria: `AC-BACKUP-001`–`004`, `AC-RESTORE-001`–`003`
   - Reassessment gate: Must address **`F7-REV-003`** (`schemaVersion = 2` `.rvbak` restore -> post-restore `v3` migration integration test) before/during `W4-F12`; **`STEP-7.7`** physical 2-device QA awaits Device B availability (`AGENTS.md` §3.11 forbids secrets/OAuth client secrets in source control).

---

## 2. Dependency Order & Task Plan

### Dependency Rationale (Why `W4-F2` Starts First)
- **`W4-F2` (Order 1):** Strictly read-only queries across tables already completed and `OWNER_APPROVED` in Wave 1–3 (`employees`, `attendance`, `income_transactions`, `expense_transactions`, `payment_records`, `cash_adjustments`, `salary_advances`, `advance_repayments`, `payroll_items`, `payroll_periods`). Zero schema changes, zero new native dependencies, and zero dependency on `F7-REV-003` or `STEP-7.7`.
- **`W4-F11` (Order 2):** Read-only business & multi-currency consolidated reporting across all W1–W3 domain tables; reuses finalized `W4-F2` (`COMPLETED / OWNER_APPROVED`) `FIN-REC-001` summary contracts (`computeCashAndChannelSummary`, `SQLiteDashboardSummaryQueryRepository`), with `Q1`–`Q4` owner export/navigation/privacy selections locked (`2026-12-06`) and gated on approved `SCR-22` Option B existing-detail navigation, `PENDING / AUDIT REQUIRED` live technical preflight (`F11-T01`), and explicit start authorization ([WAVE-4-AUTHORIZATION-GATE-AUDIT.md](WAVE-4-AUTHORIZATION-GATE-AUDIT.md)).
- **`W4-F12` (Order 3):** Connects `BackupCoordinator` / `RestoreCoordinator` / `QuickCryptoProvider` / `RestoreStateStore` to Google Drive PKCE (`drive.appdata`), recovery credential management, WorkManager best-effort auto-backup, and requires closing **`F7-REV-003`** + explicit OAuth configuration boundaries. *(Note: UI polish `F7-REV-002` & `FLAG_SECURE` `F7-REV-004` are queued for consolidated maintenance / next Android APK cycle unless separately scheduled earlier.)*

### `W4-F2` — Full Dashboard Metrics Task Sequence (`F2-T01`–`F2-T06`)

| Task ID | Scope | Target Files | Acceptance & Test Gate | Status |
|---|---|---|---|---|
| **`F2-T01`** | Wave 4 Breakdown + Pure `dashboardPolicy.ts` (`FR-DASH-001`/`002`, `FIN-REC-001`, today attendance breakdown, today/month splits, channel totals, open advances, 10-item recent feed) + Unit Tests | `docs/04-planning/wave-4-feature-breakdown.md`, `src/features/dashboard/domain/dashboardPolicy.ts`, `tests/unit/features/dashboardPolicy.test.ts` | Pure TS domain isolation (`eslint` clean); unit tests (`5/5 PASS`) verifying `AC-DASH-001`, `FIN-REC-001` cash/profit divergence & unpaid payroll isolation, unmarked attendance count, empty-business zero fallback (`28/28` suites, `117/117` tests `PASS`) | **`COMPLETED`** (`2026-12-04`) |
| **`F2-T02`** | `DashboardSummaryQueryRepository` + SQLite Integration Tests (`<= 300 ms` `NFR-PERF-001`, strict `(business_id, owner_id)` tenant isolation, archived-safe reads) | `src/features/dashboard/repositories/DashboardSummaryQueryRepository.ts`, `tests/integration/features/dashboardManagement.test.ts` | Integration test verifying `AC-DASH-001`, multi-business/multi-owner isolation, reversed/deleted/cancelled exclusion, `ARCHIVED` read support (`OD-001`), & `NFR-PERF-001` (`5/5 PASS`, `12.18` / `10.14` / `10.76 ms <= 300 ms`, `11` queries); `29/29` suites, `122/122` tests `PASS` | **`COMPLETED`** (`2026-12-04`) |
| **`F2-T03`** | `GetDashboardSnapshotUseCase` + `AppContainer` DI wiring | `src/features/dashboard/use-cases/GetDashboardSnapshotUseCase.ts`, `src/app/container.ts`, `src/app/providers/DatabaseProvider.tsx`, `tests/integration/features/dashboardManagement.test.ts` | `SessionGuard` enforcement (`TenantIsolationError` fail-closed on missing/invalid/cleared/cross-owner/cross-business sessions), single `dashboardSummaryRepo` DI instance, `F2-T01`/`F2-T02`/`FIN-REC-001`/empty/`OD-001` archived parity (`8/8 PASS`), full Jest (`31/31` suites, `133/133` tests `PASS` incl. `MW-01`–`MW-04`), & OPPO A16 `45,546,065` B Release APK runtime verification (`SQLCipher 4.7.0`, `v3`, `53–137 ms <= 300 ms`, cold restart `943 ms`) | **`COMPLETED`** (`2026-12-04`; OPPO A16 verified `2026-12-05`) |
| **`F2-T04`** | `DashboardScreen` (`SCR-07`) & `WorkspaceShellScreen` full UI wiring (Attendance pill, channel pills, Today & Month financial cards, Payable Salaries & Open Advances strip, Recent 10 read-only Activity feed, quick actions, `!isLocked` fetch gate, Verify Crypto moved to `SettingsHubScreen`) | `src/features/dashboard/screens/DashboardScreen.tsx`, `src/features/dashboard/use-cases/GetDashboardSnapshotUseCase.ts`, `src/features/settings/screens/SettingsHubScreen.tsx`, `src/navigation/WorkspaceShellScreen.tsx`, `tests/unit/features/dashboardScreenUi.test.tsx` | `tsc=0`, `eslint=0` (screen import boundary), Jest `dashboardScreenUi.test.tsx` (`12/12 PASS`), full suite (`33/33` suites, `148/148` tests `PASS` in `26.432 s`), `45,556,413` B Release APK OPPO A16 live checks (`Recent Activity All >` **`DEFERRED`** per Decision 2) | **`COMPLETED`** *(committed at `723a7261`; `IMPLEMENTED` / `AUTOMATED_TESTED` / `ANDROID_RUNTIME_VERIFIED` / `PHYSICAL_DEVICE_VERIFIED` / `CODE_REVIEWED` (`5ae72cba` Code + `8c7da7fd` Arch + `321c531f` QA `PASS`; `f41d4fd4` Docs sync applied) / **`OWNER_APPROVED` (2026-12-06)**)* |
| **`F2-T05`** | Full Regression Suite, `arm64-v8a` Release APK Build & OPPO A16 Physical QA (`SCR-07` Light/Dark, empty + seeded + locked + crypto + recent activity) | `8` formal device captures `docs/03-ui-ux/device-verification/f2_t05_*.png` (`f2_t05_beta_store.png`, `f2_t05_ruvilo_martg.png`, `f2_t05_rohan_owner_empty.png`, `f2_t05_dashboard_dark.png`, `f2_t05_dashboard_light.png`, `f2_t05_recent_activity.png`, `f2_t05_verify_crypto.png`, `f2_t05_locked_session.png`) | `tsc=0`, `eslint=0`, `33/33` Jest suites (`148/148` tests `PASS`), clean `45,556,413` B `arm64-v8a` Release APK (`05-12-2026 14:04:46`, SHA-256 `BBA028811D857BE4557BFAE32BB620A956F3D920FFC7A2D7DE24D2B7D1042134`, `ANDROID_HOME=R:\`) + OPPO A16 QA (`1328`/`1255 ms` cold launch, `PBKDF2 190 ms · RVBAK2 PASS`, `FLAG_SECURE` `0`-B proof, zero `F2T03RuntimeCheck` financial logs, `4` independent `F2-T05` reviews: QA/Arch `PASS_WITH_ACCEPTED_GAPS`, Code/Docs `PASS`) | **`COMPLETED`** (`2026-12-05`; `OWNER_APPROVED` (2026-12-06)) |
| **`F2-T06`** | `W4-F2` Final Completion Report, Documentation Sync, Independent Reviews & Owner Gate | [f2-t06-dashboard-final-completion-report.md](file:///d:/learning/RUVILO/docs/05-testing/f2-t06-dashboard-final-completion-report.md) *(canonical report path replacing placeholder `docs/04-planning/wave-4-feature-2-completion-report.md`)* + synchronized `TASKS.md`, `CHANGELOG.md`, breakdown, audit & `F2-T04` dossiers | Final `4`-role independent review across `F2-T01`–`F2-T06` complete (`Code ebdc4180 PASS`, `QA 00646e0e` & `Arch 1f441b8d PASS_WITH_ACCEPTED_GAPS`, `Docs 35f5df76` resolved) + post-edit static/Jest gates clean; Project Owner approved W4-F2 on 2026-12-06 | **`COMPLETED` (`2026-12-06`; `OWNER_APPROVED`)** |

### Queued Subsequent Wave 4 Features (Out of Current Task Scope — Detailed Before Start)
- **`W4-F11` (Planned Sequence `F11-T01`..`F11-T08`):** `F11-T01` Export/Preflight/Drilldown lock -> Pure `reportPolicy.ts` & `reportExportFormatter.ts` -> `ReportQueryRepository` & `ConsolidatedReportRepository` -> `GenerateBusinessReportUseCase` / `GenerateConsolidatedOwnerReportUseCase` / `ExportReportUseCase` -> `SCR-22` & `SCR-23` (`Reports` tab modes) -> `NFR-PERF-002` `100,000`-row benchmark & Owner gate.
- **`W4-F12` (Planned Sequence `F12-T01`..`F12-T10`):** Reassess **`F7-REV-003`** (`schemaVersion = 2` `.rvbak` -> `v3` test) -> OAuth PKCE & Google Drive `appDataFolder` client (`ADR-010`/`SEC-003`) -> `ZipArchiveService` & `WorkManager` best-effort scheduler -> Backup/Restore Use Cases -> `SCR-24`/`SCR-25`/`SCR-26`/`SCR-28` + `SCR-01` Restore link -> Crash/Wrong-Key/`OD-008` tests -> APK & OPPO A16 QA (`STEP-7.7` hardware parity check if Device B is available).

---

## 3. Architecture & Cross-Wave Risk Constraints Affecting Wave 4

1. **Five-Layer Domain Purity (`ADR-006`, `eslint.config.mjs`):** `src/features/*/domain/*.ts` cannot import React, React Native, Zustand, SQLite drivers, filesystem, repositories, or infra; screens cannot import repositories or `@database/*`.
2. **Database Schema:** Zero schema changes authorized in `W4-F2`. Any future Wave 4 schema need requires explicit Project Owner approval (`AGENTS.md` §2.2).
3. **Preserved Risks:**
   - `F7-REV-003` (`schemaVersion = 2` -> `v3` restore integration test gap) and `STEP-7.7` (`DEFERRED` 2-device physical test) must be addressed cleanly before finalizing `W4-F12`.
   - `NFR-SCALABILITY-001` (`100,000`-transaction & `200`-employee scroll benchmarks) remains unverified until seeded Wave 4 / Phase 6 QA.
   - Windows build host requires `ANDROID_HOME=R:\` junction for CMake/Gradle Release builds (`WAVE-2` item 6).


## 4. Project Owner Decision & Execution Update — 2026-12-07

- **`W4-F2` (`F2-T01`–`F2-T06`):** `COMPLETED / OWNER_APPROVED` (`2026-12-06`).
- **`W4-F11` (`F11-T01`–`F11-T08`):** `COMPLETED / OWNER_APPROVED` (`2026-12-07`, commit `8cbcbd1`).
- **`W4-F12` (`F12-T01`–`F12-T10`):** **`OWNER_AUTHORIZED_TO_START` (`2026-12-07`) -> `COMPLETED` pending Final Owner Acceptance**; `F7-REV-003` (`v2 -> v3` restore test) **`CLOSED`** via [v2ToV3RestoreMigration.test.ts](file:///d:/learning/RUVILO/tests/integration/backup-restore/v2ToV3RestoreMigration.test.ts); `STEP-7.7` physical Device A -> Device B restoration remains honestly **`DEFERRED`** pending availability of a second physical Android handset. See [wave-4-feature-12-completion-report.md](file:///d:/learning/RUVILO/docs/04-planning/wave-4-feature-12-completion-report.md).

Canonical decision record: [wave-4-owner-decision-record.md](wave-4-owner-decision-record.md).
