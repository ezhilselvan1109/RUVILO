# Folder Structure Architecture — RUVILO

**Document Status:** `APPROVED` (`2026-12-02`)  
**Scope:** Scalable React Native + TypeScript feature-based directory design under `src/`, `assets/`, and `tests/`.  
*(No actual `src/` folders or code files are created in this documentation phase.)*

---

## 1. Approved Directory Layout

```text
RUVILO/
├── .agents/
├── docs/
├── assets/
│   ├── fonts/
│   ├── images/
│   └── icons/
│
├── src/
│   ├── app/                              # App initialization, DI container, providers, lock gate
│   │   ├── App.tsx
│   │   ├── AppBootstrap.tsx
│   │   ├── container.ts                  # Composition root wiring repositories & use cases
│   │   └── providers/
│   │       ├── DatabaseProvider.tsx
│   │       └── ThemeProvider.tsx
│   │
│   ├── navigation/                       # React Navigation stacks, tabs & typed param lists
│   │   ├── RootNavigator.tsx
│   │   ├── AuthLockNavigator.tsx
│   │   ├── OnboardingNavigator.tsx
│   │   ├── MainTabNavigator.tsx
│   │   └── types.ts
│   │
│   ├── core/                             # Cross-cutting domain primitives, session & base errors
│   │   ├── domain/
│   │   │   ├── MoneyPaise.ts             # Exact integer minor-unit arithmetic
│   │   │   ├── BusinessDate.ts           # YYYY-MM-DD local business date value object
│   │   │   ├── PaymentMethod.ts          # CASH | UPI | BANK | CARD
│   │   │   └── TenantScope.ts            # { ownerId, businessId } guard type
│   │   ├── errors/
│   │   │   └── AppError.ts               # ValidationError, DomainRuleError, StorageError, etc.
│   │   ├── session/
│   │   │   ├── SessionStore.ts           # Zustand store (activeOwnerId, activeBusinessId, locked)
│   │   │   └── SessionGuard.ts           # Enforces valid owner/business context
│   │   └── validation/
│   │       └── commonSchemas.ts          # Shared Zod validators
│   │
│   ├── shared/                           # Reusable UI components, hooks, constants & utils
│   │   ├── components/
│   │   │   ├── ContextHeader.tsx         # Always displays active Owner & Business
│   │   │   ├── MoneyInput.tsx
│   │   │   ├── DatePickerField.tsx
│   │   │   ├── ConfirmDialog.tsx
│   │   │   ├── EmptyState.tsx
│   │   │   └── ErrorBanner.tsx
│   │   ├── hooks/
│   │   │   ├── useActiveSession.ts
│   │   │   └── useDebounce.ts
│   │   ├── constants/
│   │   │   ├── currencies.ts
│   │   │   └── defaultCategories.ts
│   │   ├── types/
│   │   │   └── common.ts
│   │   └── utils/
│   │       ├── uuid.ts
│   │       ├── date.ts
│   │       └── currencyFormatter.ts
│   │
│   ├── infrastructure/                   # Platform & external service adapters
│   │   ├── database/
│   │   │   ├── SQLiteClient.ts           # Driver wrapper + PRAGMA foreign_keys = ON
│   │   │   ├── TransactionManager.ts     # BEGIN IMMEDIATE / COMMIT / ROLLBACK
│   │   │   ├── MigrationRunner.ts
│   │   │   └── migrations/               # Numbered forward SQL migrations (v001_initial.ts...)
│   │   ├── security/
│   │   │   ├── SecureStorageService.ts   # Keychain / Keystore adapter
│   │   │   ├── BiometricAuthService.ts
│   │   │   ├── PinService.ts             # Salted PBKDF2-HMAC-SHA256 PIN hash + lockout
│   │   │   └── CryptoService.ts          # AES-256-GCM, SHA-256, KDF
│   │   ├── storage/
│   │   │   ├── AttachmentFileStore.ts    # App-private receipt storage & orphan cleanup
│   │   │   └── ArchiveService.ts         # Zip/Unzip staging for backups
│   │   ├── google-drive/
│   │   │   ├── GoogleOAuthService.ts     # PKCE / native OAuth strictly for Drive scope
│   │   │   ├── GoogleDriveClient.ts      # Drive REST v3 upload/list/download
│   │   │   └── DriveErrorMapper.ts
│   │   └── background/
│   │       └── BackgroundBackupScheduler.ts  # Best-effort WorkManager / BGTaskScheduler
│   │
│   └── features/                         # Domain-isolated MVP feature modules (15 modules)
│       ├── owners/
│       │   ├── domain/                   # Owner entity, OwnerIsolationPolicy
│       │   ├── repositories/             # OwnerRepository interface + SQLite impl
│       │   ├── use-cases/                # CreateOwner, UpdateOwner, SwitchOwner
│       │   ├── hooks/
│       │   └── screens/
│       ├── businesses/
│       │   ├── domain/                   # Business entity, BusinessLifecyclePolicy (OD-001)
│       │   ├── repositories/
│       │   ├── use-cases/                # CreateBusiness, SwitchBusiness, ArchiveBusiness
│       │   ├── hooks/
│       │   └── screens/
│       ├── dashboard/
│       │   ├── repositories/             # Read-only aggregation queries
│       │   ├── use-cases/                # GetDashboardSummaryUseCase
│       │   └── screens/
│       ├── employees/
│       │   ├── domain/
│       │   ├── repositories/
│       │   ├── use-cases/
│       │   └── screens/
│       ├── attendance/
│       │   ├── domain/                   # AttendanceStatus, AttendanceCorrectionAudit (OD-002 Option C)
│       │   ├── repositories/
│       │   ├── use-cases/                # MarkDaily, MarkBulk, CorrectWithAdjustment, MonthlySummary
│       │   └── screens/
│       ├── salary/
│       │   ├── domain/                   # SalaryStructure, Proration & OT rules (OD-003, OD-011)
│       │   ├── repositories/
│       │   ├── use-cases/
│       │   └── screens/
│       ├── advances/
│       │   ├── domain/                   # Advance lifecycle, balance invariant
│       │   ├── repositories/
│       │   ├── use-cases/                # IssueAdvance, RecordRepayment, LedgerQuery
│       │   └── screens/
│       ├── payroll/
│       │   ├── domain/                   # PayrollCalculator, PayrollStateMachine, Snapshot builder
│       │   ├── repositories/
│       │   ├── use-cases/                # GenerateDraft, FinalizePayroll, PaySalary, GetSlip
│       │   └── screens/
│       ├── income/
│       │   ├── domain/
│       │   ├── repositories/
│       │   ├── use-cases/
│       │   └── screens/
│       ├── expenses/
│       │   ├── domain/                   # Expense entity, PayrollLinkGuard
│       │   ├── repositories/
│       │   ├── use-cases/
│       │   └── screens/
│       ├── cash/
│       │   ├── domain/                   # CashSummaryCalculator (Cash Balance, Operating Surplus, Cash-Basis Net Profit, Payable Salaries)
│       │   ├── repositories/
│       │   ├── use-cases/
│       │   └── screens/
│       ├── reports/
│       │   ├── domain/                   # Report models (Business, Owner Consolidated grouped by currency, Month Close OD-007)
│       │   ├── repositories/
│       │   ├── use-cases/
│       │   └── screens/
│       ├── backup/
│       │   ├── domain/                   # BackupManifest, BackupStatus
│       │   ├── repositories/             # BackupHistoryRepository
│       │   ├── use-cases/                # ConnectDrive, RunManualBackup, RunAutoBackup
│       │   └── screens/
│       ├── restore/
│       │   ├── domain/                   # RestoreConflictCheck (OD-008)
│       │   ├── use-cases/                # ListBackups, VerifyArchive, ExecuteAtomicRestore
│       │   └── screens/
│       └── settings/
│           ├── domain/                   # AppSettings, AppLockPolicy (OD-009), Locale (OD-010)
│           ├── repositories/
│           ├── use-cases/
│           └── screens/
│
└── tests/                                # Mirrors src/ + integration & E2E suites
    ├── unit/
    │   ├── core/
    │   └── features/                     # PayrollCalculator, Advance balance, Cash vs Profit, etc.
    ├── integration/
    │   ├── database/                     # Migrations, tenant isolation, FK & unique constraints
    │   ├── workflows/                    # Payroll finalization + advance dedup + expense posting
    │   └── backup-restore/               # Snapshot -> Encrypt -> Corrupt/WrongKey -> Restore
    ├── components/                       # React Native Testing Library form/screen tests
    └── e2e/                              # Maestro YAML flows
```

---

## 2. Module Coupling & Boundary Rules

1. **No Cross-Feature UI or Repository Imports:** Feature A's `screens/` may never import Feature B's `repositories/` directly. All data access goes through the feature's own `use-cases/` or shared `core/` contracts.
2. **Domain Purity:** Files inside `*/domain/` must not import React, React Native, Zustand, SQLite drivers, or file-system modules.
3. **Single Financial Coordination Point:** `payroll/` interacts with `advances/` and `expenses/`/`cash/` through dedicated Use Case / Service ports injected by `src/app/container.ts` inside a shared `TransactionManager` context.
4. **Path Aliases:** Configure TypeScript path aliases (`@app/*`, `@core/*`, `@shared/*`, `@infra/*`, `@features/*`) and ESLint `no-restricted-imports` boundary rules during setup to enforce layer isolation automatically.
