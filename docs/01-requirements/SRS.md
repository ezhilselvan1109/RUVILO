# Software Requirements Specification (SRS) — RUVILO

**Document Status:** `APPROVED` (`2026-12-02`)  
**Project:** RUVILO — Offline-first Business Management Mobile Application  
**Target Platforms:** Android & iOS (React Native + TypeScript)

---

## 1. System Overview

RUVILO is a single-device, offline-first mobile business management system. It maintains all operational records locally in an on-device **SQLite** database and uses **Google Drive** solely as an optional, user-owned repository for encrypted snapshot backups (database + receipt/document attachments) and disaster recovery.

## 2. Product Perspective

- **Standalone Local System:** RUVILO does not require a proprietary backend server or cloud database.
- **Local Multi-Tenancy (Owner & Business):** A single installation supports multiple local owner profiles, each owning zero or more isolated business workspaces.
- **External Backup Storage:** Google Drive acts strictly as cold snapshot storage accessed via Google OAuth 2.0 on user request or best-effort background schedule.

## 3. User Classes

| User Class | Description | Access Scope |
|---|---|---|
| **Local Owner Profile** | Business owner operating RUVILO on the mobile device. | Full read/write access to their own profile, their own businesses, and consolidated reports across their own businesses only. |
| **Device Backup Operator** | Device user linking a Google account to run backups or restore snapshots. | Google Drive OAuth authorization for snapshot storage/retrieval; subject to app lock and recovery credentials. |

*(Employees have no login or direct system access in the MVP.)*

## 4. Operating Environment

- **Mobile OS:** Android (`8.0 / API 26+`) and iOS (`15.1+`) (approved targets in [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md) under `NFR-COMPAT-001` and `NFR-COMPAT-002`; unverified until tested).
- **Application Runtime:** React Native with TypeScript.
- **Primary Data Store:** Local SQLite database on device internal storage.
- **Attachment Store:** Local app-private file storage for income/expense receipt attachments.
- **Network Dependency:** Optional; required only for Google OAuth sign-in, Google Drive backup upload, backup listing, and backup download.

## 5. System Features

The MVP comprises 15 system feature modules:
1. Owner Management (`FR-OWNER-*`)
2. Business Management (`FR-BUSINESS-*`)
3. Dashboard (`FR-DASH-*`)
4. Employee Management (`FR-EMPLOYEE-*`)
5. Attendance Management (`FR-ATTENDANCE-*`)
6. Salary Configuration (`FR-SALARY-*`)
7. Salary Advance (`FR-ADVANCE-*`)
8. Payroll (`FR-PAYROLL-*`)
9. Income Management (`FR-INCOME-*`)
10. Expense Management (`FR-EXPENSE-*`)
11. Cash Management (`FR-CASH-*`)
12. Reports (`FR-REPORT-*`)
13. Google Drive Backup (`FR-BACKUP-*`)
14. Restore (`FR-RESTORE-*`)
15. Settings and Security (`FR-SETTINGS-*`)

## 6. Functional Requirements Index

Complete workflows, validations, error scenarios, and acceptance criteria are specified in [functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/functional-requirements.md).

| Module | Requirement IDs |
|---|---|
| Owner Management | `FR-OWNER-001` – `FR-OWNER-004` |
| Business Management | `FR-BUSINESS-001` – `FR-BUSINESS-005` |
| Dashboard | `FR-DASH-001` – `FR-DASH-002` |
| Employee Management | `FR-EMPLOYEE-001` – `FR-EMPLOYEE-004` |
| Attendance Management | `FR-ATTENDANCE-001` – `FR-ATTENDANCE-004` |
| Salary Configuration | `FR-SALARY-001` – `FR-SALARY-002` |
| Salary Advance | `FR-ADVANCE-001` – `FR-ADVANCE-004` |
| Payroll | `FR-PAYROLL-001` – `FR-PAYROLL-004` |
| Income Management | `FR-INCOME-001` – `FR-INCOME-003` |
| Expense Management | `FR-EXPENSE-001` – `FR-EXPENSE-003` |
| Cash Management | `FR-CASH-001` – `FR-CASH-002` |
| Reports | `FR-REPORT-001` – `FR-REPORT-004` |
| Google Drive Backup | `FR-BACKUP-001` – `FR-BACKUP-004` |
| Restore | `FR-RESTORE-001` – `FR-RESTORE-003` |
| Settings & Security | `FR-SETTINGS-001` – `FR-SETTINGS-002` |

## 7. Non-Functional Requirements Index

Measurable targets and approved acceptance benchmarks (unverified until tested) are defined in [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md):
- `NFR-OFFLINE-001` (Offline Availability)
- `NFR-PERF-001`, `NFR-PERF-002` (Performance)
- `NFR-STARTUP-001` (Application Startup)
- `NFR-DB-001` (Database Reliability)
- `NFR-INTEGRITY-001` (Data Integrity)
- `NFR-SECURITY-001`, `NFR-SECURITY-002` (Security)
- `NFR-PRIVACY-001` (Privacy)
- `NFR-BACKUP-001` (Backup Reliability)
- `NFR-RESTORE-001` (Restore Reliability)
- `NFR-USABILITY-001` (Usability)
- `NFR-ACCESSIBILITY-001` (Accessibility)
- `NFR-MAINTAINABILITY-001` (Maintainability)
- `NFR-SCALABILITY-001` (Local Data Scalability)
- `NFR-COMPAT-001`, `NFR-COMPAT-002` (Android & iOS Compatibility)

## 8. External Interface Requirements

| ID | Interface | Purpose & Constraints |
|---|---|---|
| `EIR-001` | **Google OAuth 2.0 (Native Mobile PKCE Flow)** | Authorizes access strictly to RUVILO's private `appDataFolder` via the `drive.appdata` OAuth scope (`ADR-010`). Must never be used for RUVILO owner login. |
| `EIR-002` | **Google Drive REST API** | Uploads encrypted backup archives, lists backup version metadata, and downloads backup snapshots for restore. Never used for live queries or delta sync. |
| `EIR-003` | **Device Media / Document Picker & Private Storage** | Allows attaching receipt images/files to income and expense records, stored inside app-private local storage and included in backup archives. |
| `EIR-004` | **OS Biometric / Local Lock APIs** | Supports optional/configured biometric unlock paired with local PIN fallback (`OD-009`). |

## 9. Data Requirements

| ID | Data Requirement |
|---|---|
| `DR-001` | **Strict Tenant Partitioning:** Every business entity and operational record must be scoped by `owner_id` and `business_id` (or derived strictly from parent ownership) so cross-owner and cross-business leakage is impossible. |
| `DR-002` | **Immutable Financial & Payroll Snapshots:** Finalized payroll records must store calculated values, applied salary configuration snapshot, attendance summary snapshot, and linked advance deduction amounts so future edits to employee salary configuration do not alter past payrolls. |
| `DR-003` | **Unique Attendance Constraint:** At most one attendance record per employee per calendar date within a business. |
| `DR-004` | **Monetary & Date Precision:** Monetary values must use exact decimal/integer-minor-unit representation to prevent floating-point rounding drift; dates and timestamps must preserve local business calendar date alongside audit timestamps. |
| `DR-005` | **Attachment Reference Integrity:** Local attachment references must resolve within app storage and be packaged deterministically into backup archives and restored cleanly on target devices. |

## 10. Security Requirements

| ID | Security Requirement |
|---|---|
| `SEC-001` | **Local App Protection:** Application lock (PIN and/or OS biometrics per `OD-009`) shall restrict unauthorized physical access to the app. |
| `SEC-002` | **Input Validation & Parameterized Persistence:** All user inputs must be validated at domain and UI boundaries; all SQLite queries must use parameterized bindings. |
| `SEC-003` | **Secure Token Storage:** Google OAuth refresh/access tokens must be stored in OS secure storage (Android Keystore / iOS Keychain), never in plaintext files or source control. |
| `SEC-004` | **Encrypted Backup Archives:** Backup snapshots uploaded to Google Drive must be encrypted before upload using a key derivable on a replacement device (e.g., user backup passphrase / recovery key per `OD-013`), never tied solely to original device hardware keys. |
| `SEC-005` | **Zero Hardcoded Secrets:** No OAuth client secrets, API keys, or encryption keys may be committed to version control. |

## 11. Backup and Recovery Requirements

| ID | Requirement |
|---|---|
| `BRR-001` | **SQLite Primary Source:** SQLite remains the sole live data store; backup creates a consistent point-in-time snapshot without blocking or corrupting active transactions. |
| `BRR-002` | **Snapshot-Only Drive Usage:** Backups store self-contained versioned archives (SQLite DB + attachments + manifest with schema version, app version, timestamp, and checksum). No bidirectional sync. |
| `BRR-003` | **Best-Effort Automatic Backup:** Automatic backups run via OS background scheduling APIs when preconditions (schedule, network, optional Wi-Fi-only) are met, without assuming guaranteed exact-time execution by Android or iOS. |
| `BRR-004` | **Failure Resilience:** Network loss, expired OAuth consent, or insufficient Drive quota must fail safely, preserve all local SQLite data, log clear failure status, and surface actionable retry guidance. |
| `BRR-005` | **Integrity & Version Verification:** Before applying any restore, the app must verify archive checksum, schema compatibility, and successful decryption. |
| `BRR-006` | **Conflict Warning & Atomic Replacement:** Restoring an older backup over newer local data must detect timestamp/version divergence, warn the user explicitly (`OD-008`), and execute atomically with rollback if any step fails. |

### Technical Decisions Ratified in Architecture Phase (`docs/02-architecture/`)
1. SQLite library & DB encryption: `expo-sqlite` with SQLCipher (`ADR-003`, conditionally approved subject to mandatory 8-point SQLCipher PoC).
2. Google Drive storage location: private `appDataFolder` via `drive.appdata` scope (`ADR-010`).
3. Backup archive format: compressed ZIP containing consistent SQLite snapshot + attachment blobs + SHA-256 `manifest.json`, encrypted with AES-256-GCM (`ADR-011`).
4. Cross-device key derivation scheme: KDF-derived KEK from portable recovery passphrase with optional recovery key (`OD-013`, `ADR-011`).
5. Background scheduling: best-effort Android `WorkManager` / iOS `BGTaskScheduler` via `expo-background-task`.
6. Schema migration: versioned forward-only migrations (`PRAGMA user_version` + `schema_migrations` + `.db.bak` safety copies) (`ADR-012`).

## 12. Constraints and Dependencies

- **Constraints:** React Native + TypeScript only; SQLite primary local DB; Android (API 26+) & iOS (15.1+) platforms; offline-first mandatory; no live cloud DB or sync.
- **Dependencies:** All 14 business decisions (`OD-001`–`OD-014`), 7 NFR target benchmarks, 12 ADRs, `FIN-REC-001`, and `ARCH-FIX-001` are recorded in [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md); implementation remains gated on the mandatory `ADR-003` SQLCipher proof-of-concept and React Native / Expo SDK OS compatibility matrix verification.
