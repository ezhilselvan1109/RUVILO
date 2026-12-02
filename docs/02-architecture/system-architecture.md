# System Architecture — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — Subject to `ADR-003` SQLCipher PoC)  
**Architecture Style:** Offline-First, Feature-Modular, 5-Layer Clean Architecture  
**Target Platforms:** Android & iOS (React Native + TypeScript)

---

## 1. Architecture Overview

**RUVILO** is an offline-first mobile application where **local SQLite is the single authoritative data store** for all 15 MVP modules. The application operates completely without network connectivity for all daily business workflows (owners, businesses, employees, attendance, salaries, advances, payroll, income, expenses, cash management, and reports).

**Google Drive** serves strictly as an optional external snapshot storage target for encrypted, integrity-verified backup archives (SQLite snapshot + attachments + manifest) and replacement-device restoration. There is no backend server, no cloud live database, and no live synchronization engine.

```mermaid
flowchart LR
    subgraph MobileDevice["Mobile Device (Android / iOS — 100% Offline Core)"]
        UI["Presentation Layer (React Native Screens & Components)"]
        App["Application / Use Case Layer (Orchestration & Context)"]
        Domain["Domain Layer (Entities, Rules, Calculators)"]
        DAL["Data Access Layer (Repositories & Transactions)"]
        SQLite[("Local SQLite DB (Primary Source of Truth)")]
        AttStore[("App-Private Attachment Storage")]
        SecStore[("OS Secure Storage (Keychain / Keystore)")]
        BackupEng["Backup / Restore Engine (Snapshot, Zip, AES-GCM, SHA-256)"]
    end

    subgraph External["External Cold Backup Storage (Online Only)"]
        GOAuth["Google OAuth 2.0 (Drive Scope Only)"]
        GDrive[("Google Drive (Encrypted Snapshot Archives)")]
    end

    UI --> App
    App --> Domain
    App --> DAL
    DAL --> SQLite
    App --> BackupEng
    BackupEng --> SQLite
    BackupEng --> AttStore
    BackupEng --> SecStore
    BackupEng -.->|"Optional OAuth Consent"| GOAuth
    BackupEng -.->|"Upload / Download Snapshots Only"| GDrive
```

---

## 2. Architectural Principles

1. **Offline-First Always:** Zero core business screen or use case may depend on network availability. Network calls are strictly isolated inside the Google Drive Backup/Restore infrastructure boundary.
2. **SQLite as Single Source of Truth:** UI state stores (Zustand) hold transient session context (`activeOwnerId`, `activeBusinessId`, lock status, loading/backup flags)—never authoritative copies of business ledgers.
3. **Strict Tenant Partitioning (`owner_id` + `business_id`):** Every business-scoped use case and repository query mandates explicit `SessionContext` (`ownerId`, `businessId`) validation so cross-owner and cross-business leakage is structurally impossible.
4. **Immutable Historical Snapshots:** Finalized payrolls and historical salary configurations preserve point-in-time values; financial records prefer reversal/archival over destructive deletion.
5. **Clear Financial Separation:** Cash drawer movement (`Cash`), digital payment channels (`UPI`, `Bank`, `Card`), Operating Surplus, and Net Profit are modeled explicitly without conflation.
6. **Dependency Inversion & Feature Modularity:** Pure TypeScript domain logic has zero React Native or SQLite library imports, making all business rules independently unit-testable in Jest.
7. **Fail-Safe Atomicity:** Multi-table financial/payroll mutations and backup restorations execute inside atomic transactions with full rollback on error.

---

## 3. Application Layers (5-Layer Modular Architecture)

```mermaid
flowchart TB
    L1["1. Presentation Layer — Screens, Forms, Navigation, ViewModels / Hooks, Zustand Session Store"]
    L2["2. Application / Use Case Layer — Feature Use Cases, Session Guard, Transaction Coordinator, DTOs"]
    L3["3. Domain Layer — Pure TS Entities, Value Objects (MoneyPaise), Payroll/Advance/Cash Engines, Policies"]
    L4["4. Data Access Layer — Repository Interfaces & SQLite Implementations, Migrations, Tenant Query Guards"]
    L5["5. Infrastructure / Platform Services — SQLite Driver, SecureStore/Keychain, FileSystem, Crypto, Google OAuth & Drive API, OS Background Tasks"]

    L1 -->|"Invokes Use Cases with DTOs"| L2
    L2 -->|"Executes Pure Business Rules"| L3
    L2 -->|"Calls Repository Interfaces"| L4
    L4 -.->|"Implements Ports / Uses DB Driver"| L5
    L2 -.->|"Uses Platform Services via Ports"| L5
```

### Layer Responsibilities

1. **Presentation Layer (`src/features/*/screens`, `src/shared/components`, `src/navigation`, `src/state`)**
   - Renders React Native UI, handles navigation, collects form inputs via React Hook Form + Zod, displays active Owner/Business context clearly, and consumes Application Use Cases via custom hooks.
   - Contains **no SQL queries**, **no payroll formulas**, and **no direct Google Drive API calls**.

2. **Application / Use Case Layer (`src/features/*/use-cases`, `src/core/session`)**
   - Orchestrates business workflows (`MarkBulkAttendanceUseCase`, `FinalizePayrollUseCase`, `RunManualBackupUseCase`, etc.).
   - Enforces `SessionContext` (`activeOwnerId`, `activeBusinessId`) before executing business-scoped operations, coordinates multi-repository atomic SQLite transactions (`TransactionManager`), and emits domain events / backup dirty-flag timestamps.

3. **Domain Layer (`src/features/*/domain`, `src/core/domain`)**
   - Pure TypeScript entities, value objects (`MoneyPaise`, `BusinessDate`, `PaymentMethod`), state machines (Payroll & Advance lifecycles), calculators (`PayrollCalculator`, `CashSummaryCalculator`), and configurable policy interfaces (`ProrationStrategy`, `AttendanceLockPolicy`, `AppLockPolicy`).
   - Zero external framework/IO dependencies; 100% unit-testable offline.

4. **Data Access Layer (`src/features/*/repositories`, `src/infrastructure/database`)**
   - Implements repository ports using parameterized SQLite queries, enforces composite tenant filters (`WHERE owner_id = ? AND business_id = ?`), manages SQLite connection lifecycle, PRAGMA enforcement (`foreign_keys = ON`), and schema migrations.

5. **Infrastructure / Platform Services (`src/infrastructure/*`)**
   - Wraps native capabilities behind clean TypeScript interfaces: SQLite driver, OS Secure Storage (Keychain/Keystore), Biometric/PIN verification, local app-private filesystem (attachments & staging), compression/encryption primitives, Google OAuth & Drive REST v3 client, and OS background task registration.

---

## 4. Feature Module Boundaries

Each domain feature under `src/features/` owns its own `domain/`, `use-cases/`, `repositories/`, `screens/`, and `components/` while adhering to strict dependency rules:

- **Allowed Dependencies:**
  - Any feature may depend on `src/core/` (shared types, `MoneyPaise`, `SessionContext`, `AppError`) and `src/shared/` (UI kit, date/currency formatters).
  - Cross-feature orchestration happens strictly through explicit Application Use Cases or Repository Port interfaces—never by importing another feature's internal SQL tables or UI components directly.
  - **Payroll** consumes read interfaces/services from **Employee**, **Attendance**, **Salary Configuration**, and **Salary Advance**, and writes salary payouts through **Financial/Expense Integration** inside a shared SQLite transaction.
  - **Cash Management** and **Reports** query read-optimized repository views across Income, Expense, Payroll, Salary Advance, and Cash Adjustments.
  - **Backup & Restore** operate at the storage/infrastructure boundary across the entire SQLite database and attachment store, strictly decoupled from business feature UIs.

---

## 5. Key System Flows

### 5.1 Application Startup Flow
1. App initializes `DatabaseConnection` (passing SQLCipher key from Secure Storage per `ADR-003`) and checks for any leftover **restore-in-progress crash-recovery marker** (`ARCH-FIX-001` §G); if interrupted mid-restore, `AppBootstrap` automatically recovers the verified pre-restore safety copy before continuing.
2. `MigrationRunner` executes pending forward SQLite migrations inside transactions (`ADR-012`).
3. `SecurityGate` checks `AppLockPolicy` (`OD-009` Option A — optional lock) via Secure Storage:
   - If lock is enabled, app renders `LockScreen` (PIN / OS Biometric) before mounting any business data.
3. Once unlocked, `SessionBootstrap` checks `owners` table:
   - Zero owners → Onboarding flow (`Create First Owner` → `Create First Business`, or `Restore from Google Drive` on a replacement device).
   - Existing owners → Restores last active `ownerId` (if unlocked/valid) and last active `businessId` into Zustand `SessionStore`, then mounts Dashboard.
4. Non-blocking background check schedules/verifies `AutoBackupScheduler` status without delaying startup (`NFR-STARTUP-001`).

### 5.2 Owner Switching Flow & Data Isolation

```mermaid
flowchart TD
    Start["User Opens Owner Switcher"] --> CheckAuth{"PIN / Biometric Required? (OD-009)"}
    CheckAuth -->|"Yes"| Verify["Verify Target Owner PIN / Biometric"]
    Verify -->|"Failed"| Deny["Abort Switch — Keep Current Session Locked/Unchanged"]
    Verify -->|"Passed"| ResetMem
    CheckAuth -->|"No"| ResetMem["Clear Zustand Active Business, Filters, Cached Summaries & Form Drafts"]
    ResetMem --> SetOwner["Set activeOwnerId = TargetOwner.id"]
    SetOwner --> LoadBiz["Query SQLite: SELECT * FROM businesses WHERE owner_id = activeOwnerId AND status = 'ACTIVE'"]
    LoadBiz --> HasBiz{"Owner Has Active Business?"}
    HasBiz -->|"Yes"| SelectBiz["Set activeBusinessId = Default/First Business & Reload Dashboard"]
    HasBiz -->|"No"| EmptyBiz["Show Empty-State Prompt: Create First Business"]
```

### 5.3 Business Switching Flow
1. User selects another business from the Business Switcher (`FR-BUSINESS-003`).
2. `SwitchBusinessUseCase` verifies in SQLite that `targetBusiness.ownerId === session.activeOwnerId`.
3. `SessionStore` atomically resets transient screen filters/drafts and updates `activeBusinessId`.
4. Navigation resets active business tabs/stacks to Dashboard (or reloads active module query) with `business_id = activeBusinessId`.
5. Consolidated Reports screen (`FR-REPORT-004`) is the **only** view permitted to aggregate across multiple businesses, and even there the query strictly enforces `WHERE owner_id = activeOwnerId`.

### 5.4 Local Database Access Flow
1. Presentation triggers a Use Case (e.g., `RecordExpenseUseCase.execute(input)`).
2. Use Case reads `SessionContext` (`activeOwnerId`, `activeBusinessId`) and validates input via Zod schema.
3. For single-entity writes, Repository executes parameterized SQL (`INSERT` / `UPDATE`) stamped with `owner_id` & `business_id` and `updated_at_utc`.
4. For multi-entity mutations (e.g., `FinalizePayrollUseCase`, `PaySalaryUseCase`, `RecordAdvanceRepaymentUseCase`), Use Case wraps all repository calls in `TransactionManager.runInTransaction(async (tx) => { ... })`:
   - `BEGIN IMMEDIATE` SQLite transaction
   - Domain invariant checks + parameterized writes
   - `COMMIT` on success or automatic `ROLLBACK` on any thrown error.

### 5.5 Backup & Restore Data Flow

```mermaid
flowchart LR
    subgraph BackupPipeline["Backup Pipeline (Online Only)"]
        B1["1. Consistent SQLite Snapshot (VACUUM INTO / Backup API)"] --> B2["2. Collect Referenced Local Attachments"]
        B2 --> B3["3. Build manifest.json + SHA-256 Checksums"]
        B3 --> B4["4. Compress Archive (ZIP)"]
        B4 --> B5["5. Encrypt with Portable Recovery Key / Passphrase (AES-256-GCM)"]
        B5 --> B6["6. Upload to Google Drive + Log backup_history"]
    end

    subgraph RestorePipeline["Restore Pipeline (Same or Replacement Device)"]
        R1["1. List & Download Selected Snapshot from Google Drive"] --> R2["2. Prompt User Recovery Credential & Decrypt Archive"]
        R2 --> R3["3. Verify SHA-256 Manifest & Schema Compatibility"]
        R3 --> R4{"Local DB Newer Than Backup? (OD-008)"}
        R4 -->|"Yes"| R5["Verify Local Safety Backup + Warn Confirmation (OD-008)"]
        R4 -->|"No / Confirmed"| R6["Write Restore Marker -> Atomic Swap -> Forward Migrations -> Remove Marker & Safety Copy"]
    end
```

---

## 6. Error Handling & Dependency Management

### Error Handling Strategy
- **Typed Error Hierarchy (`AppError`):**
  - `ValidationError` (Zod/field errors surfaced inline in forms)
  - `DomainRuleError` (business invariant violations: duplicate attendance, advance overpayment, locked payroll edit, cross-tenant mismatch)
  - `StorageError` (SQLite constraint or disk I/O errors with automatic transaction rollback)
  - `SecurityError` (PIN failure, decryption failure, invalid recovery credential)
  - `BackupNetworkError` (offline, expired OAuth, Drive quota exceeded — never modifies local business DB)
- **Boundary Logging:** Technical errors are logged locally with sanitized metadata only—**never** logging OAuth tokens, PINs, passphrases, recovery keys, or unredacted personal financial payloads.

### Dependency Management
- Composition root (`src/app/container.ts`) instantiates Infrastructure services, Repositories, and Use Cases via constructor injection (Ports & Adapters).
- Enables swapping real native SQLite / Google Drive / SecureStore adapters with fast in-memory or Node SQLite doubles during Jest unit & integration testing.
