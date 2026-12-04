# RUVILO

## Project Description

**RUVILO** is an offline-first business management mobile application designed to help business owners manage multiple businesses from a single application.

SQLite serves as the primary local data source so all core operations work offline. Google Drive is used strictly for manual and automatic backup and restore, not as a live database or real-time synchronization system.

## Technology Overview

- **Framework:** React Native
- **Language:** TypeScript (mandatory)
- **Platforms:** Android (`API 26+`; iOS out of scope per `STEP-7.8` Owner directive)
- **Local Database:** SQLite (offline-first, primary data source)
- **Backup & Restore:** Google Drive (manual and automatic backups)

## Main Application Modules

- Multi-owner and multi-business management (with strict data isolation by owner and business)
- Employee management
- Attendance tracking
- Salary and payroll
- Salary advances
- Income tracking
- Expense tracking
- Cash management
- Reports
- Google Drive backup and restore

## Current Project Status

- **Phase:** Phase 4 Feature Implementation (`WAVE-1`, `WAVE-2`, and `WAVE-3` `COMPLETED / OWNER_APPROVED`; **`WAVE-4` Authorized & Commenced (`IN_PROGRESS`, not completed)**)
- **Completed & Owner-Approved Waves:**
  - `WAVE-1` (`Owner & Business Management`, `Security & App Lock`) — `COMPLETED / OWNER_APPROVED`
  - `WAVE-2` (`Employees`, `Attendance`, `Salary Config & Templates`, `Income`, `Expenses & Month Closing`, `Cash Management`) — `COMPLETED / OWNER_APPROVED`
  - `WAVE-3` (`W3-F6` Salary Advance, `W3-F7` Payroll & Installment Payments) — `COMPLETED / OWNER_APPROVED` ([wave-3-closure-assessment.md](docs/04-planning/wave-3-closure-assessment.md))
- **Active Wave:** `WAVE-4` (`Full Dashboard Metrics`, `Business & Consolidated Reports`, `Google Drive Backup & Restore UI`) — **`IN_PROGRESS`** *(commenced `2026-12-04` under Project Owner authorization; uncompleted)*
- **Target Platform & Database:** Android (`API 26+`); offline-first SQLite with SQLCipher (`schema v3 ACTIVE / IMPLEMENTED`, `REACT_NATIVE_QUICK_CRYPTO_NITRO`)
- **Open Deferred QA & Accepted Gaps (Not Yet Completed):** All `6` deferred Wave 2 QA items remain open — including `REAL_DEVICE_BIOMETRIC_AUTHENTICATION = NOT_VERIFIED` and `STEP-7.7 = DEFERRED` (2-device Google Drive restore) — alongside `F7-REV-003` (missing `schemaVersion = 2` `.rvbak` -> `v3` restore integration test), `F7-REV-002` (payroll UI copy polish), and `F7-REV-004` (`FLAG_SECURE` edge/`BaseReactPackage` migration). See [TASKS.md](TASKS.md) and [CHANGELOG.md](CHANGELOG.md).
