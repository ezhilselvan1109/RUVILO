# Owner Approval Register — RUVILO

**Document Status:** `AWAITING_OWNER_APPROVAL`  
**Owner / Approver:** Project Owner  
**Scope:** Central sign-off register for all Open Business Decisions (`OD-001`–`OD-014`), Proposed NFR Benchmarks (7), Architecture Decision Records (`ADR-001`–`ADR-012`), and the Financial Recognition Policy (`FIN-REC-001`).

> **Governance Rule:** Only the project owner may update `Owner Decision` from `PENDING` and `Approval Status` from `AWAITING_OWNER_APPROVAL`. No implementation may treat any item below as approved until explicitly signed off here.

---

## 1. Open Business Decisions (`OD-001` – `OD-014`)

Reference: [business-decision-review.md](file:///d:/learning/RUVILO/docs/01-requirements/business-decision-review.md)

| Item ID | Recommendation | Owner Decision | Approval Status | Approval Date | Notes |
|---|---|---|---|---|---|
| `OD-001` | **A:** Archive businesses with historical records (hard delete only when empty). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Preserves consolidated history & audit trail. |
| `OD-002` | **C:** Preserve finalized payroll and handle later attendance corrections through controlled adjustments. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Preliminary shift from Step 2 Option A; requires `payroll_adjustments` table if approved. |
| `OD-003` | **A:** Calendar-day proration for `Monthly` salaries, with `Fixed` salary handled per explicitly selected policy. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Owner to confirm whether `Fixed` defaults to zero auto-proration. |
| `OD-004` | **A:** Allow multiple concurrent salary advances. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Supported via 1:N `salary_advances` table; FIFO allocation recommended. |
| `OD-005` | **A:** Allow salary payment in installments. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Supported via 1:N `salary_payments` child table without double-counting. |
| `OD-006` | **A:** Manual payroll draft generation. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Predictable offline trigger before finalization. |
| `OD-007` | **B:** Controlled month closing and correction workflow. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Preliminary shift from Step 2 Option A; requires `closed_periods` table if approved. |
| `OD-008` | **B:** Create a verified local safety backup before restoring an older Drive snapshot. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Protects newer local data from accidental overwrite. |
| `OD-009` | **A:** Optional application PIN/biometric lock. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Confirm whether multi-owner switch should also optionally support per-owner PIN. |
| `OD-010` | **A:** English UI for MVP, configurable currency per business, default `INR`. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Consolidated reports group mixed currencies separately. |
| `OD-011` | **C:** Configurable half-day ratio and overtime method. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Add missing config snapshot columns to `payroll_items` per review findings. |
| `OD-012` | **A:** Holidays paid by default; leave explicitly marked paid or unpaid. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Stored via `attendance.is_paid` at entry time. |
| `OD-013` | **C:** Recovery passphrase with optional portable recovery key. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Required for replacement-device backup decryption (`NFR-SECURITY-002`). |
| `OD-014` | **A:** Opening cash and non-P&L adjustments recorded separately. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Dedicated `cash_adjustments` table (`CASH`-only). |

---

## 2. Proposed Non-Functional Requirement Benchmarks (`7` Items)

Reference: [nfr-benchmark-review.md](file:///d:/learning/RUVILO/docs/01-requirements/nfr-benchmark-review.md) *(Proposed targets only; unmeasured until implementation.)*

| Item ID | Recommendation | Owner Decision | Approval Status | Approval Date | Notes |
|---|---|---|---|---|---|
| `NFR-PERF-001` | Local CRUD & screen transitions `≤ 300 ms` (p95); bulk attendance (up to 200 emp) `≤ 600 ms`. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Release build on mid-range Android & iOS. |
| `NFR-PERF-002` | Monthly payroll (100 emp) & monthly/consolidated reports `≤ 1.5 s`; 5-yr reports `≤ 3.0 s`. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Indexed SQLite aggregations. |
| `NFR-STARTUP-001` | Cold launch `≤ 2.5 s` (Hermes enabled); warm resume `≤ 500 ms`. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Non-critical background tasks deferred past first frame. |
| `NFR-ACCESSIBILITY-001` | `44×44 pt / 48×48 dp` touch targets, `≥ 4.5:1` contrast, TalkBack/VoiceOver labels on core flows. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Verified via RNTL & manual screen reader walkthrough. |
| `NFR-SCALABILITY-001` | Target ceiling: 5 owners, 20 biz/owner, 200 emp/biz, 5 yrs attendance, 100k transactions. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Requires paginated lists & attachment size guidelines. |
| `NFR-COMPAT-001` | Minimum Android 8.0 (API 26)+; Play-compliant targetSdkVersion. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Supports WorkManager & Keystore AES-GCM. |
| `NFR-COMPAT-002` | Recommend **iOS 15.1+** (modern RN 0.76+/Expo baseline) instead of iOS 14.0 unless iOS 14 is strictly required. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Avoids native Podfile deployment conflicts in RN 0.76+. |

---

## 3. Architecture Decision Records (`ADR-001` – `ADR-012`)

Reference: [architecture-review-findings.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-review-findings.md)

| Item ID | Recommendation | Owner Decision | Approval Status | Approval Date | Notes |
|---|---|---|---|---|---|
| `ADR-001` | React Native 0.76+ New Architecture, TypeScript `strict: true`, path aliases, ESLint boundary rules. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Align iOS deployment target with `NFR-COMPAT-002`. |
| `ADR-002` | **Expo Development Builds (`expo prebuild` / CNG)** over Bare RN CLI (Expo Go rejected). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Local builds supported; Bare RN CLI remains fallback. |
| `ADR-003` | **`expo-sqlite`** (if Expo Dev Build) or **`@op-engineering/op-sqlite`** (if Bare RN CLI); clarify baseline OS sandbox vs. SQLCipher. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Owner to confirm whether DB-level SQLCipher is required in MVP. |
| `ADR-004` | Typed Repository Interfaces + Parameterized SQL + centralized `TransactionManager`. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Optional Drizzle query builder inside repositories only. |
| `ADR-005` | Zustand strictly for session/UI context (`activeOwnerId`, `activeBusinessId`); SQLite as source of truth. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Clean imperative reset on owner/business switch. |
| `ADR-006` | 5-layer feature-modular architecture (`domain`, `use-cases`, `repositories`, `hooks`, `screens`). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Enforces domain purity and unit testability. |
| `ADR-007` | Defense-in-depth tenant isolation (`SessionGuard` + `TenantScope` + SQLite composite tenant FKs). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Apply 3 secondary composite FK fixes noted in `architecture-review-findings.md`. |
| `ADR-008` | Materialized immutable snapshot columns on `payroll_items` + `salary_structure_history`. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Add 4 config snapshot columns + DB `BEFORE UPDATE` immutability triggers. |
| `ADR-009` | Hybrid financial architecture (domain tables + unified `payment_records` ledger). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Apply `AND status = 'ACTIVE'` index refinement & reversal audit columns. |
| `ADR-010` | Google Drive **`appDataFolder` (`drive.appdata`)** via PKCE OAuth (alternative: `RUVILO Backups/` via `drive.file`). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Owner to choose hidden tamper-safe vs. user-visible Drive folder. |
| `ADR-011` | AES-256-GCM envelope encryption + SHA-256 `manifest.json` + portable KDF recovery credential. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Device-independent replacement recovery + cached Device A auto-backup key. |
| `ADR-012` | Versioned forward-only SQLite migrations (`PRAGMA user_version` + `schema_migrations` + `.db.bak` safety copy). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Supports upgrading older restored Drive snapshots automatically. |

---

## 4. Financial Recognition Policy & Technical Review Corrections

Reference: [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md) & [architecture-review-findings.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-review-findings.md)

| Item ID | Recommendation | Owner Decision | Approval Status | Approval Date | Notes |
|---|---|---|---|---|---|
| `FIN-REC-001` | **Cash-Paid Payroll Basis for MVP Net Profit** (`Income − (Operating Expenses + Paid Salary Expenses)`) paired with a distinct **Payable Salaries** metric *(vs. Option B: Accrual Payroll Basis deducting finalized gross payroll immediately)*. | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Must be confirmed before coding `CashSummaryCalculator` & Reports. |
| `ARCH-FIX-001` | Apply Technical Consistency Review §3 schema/safety corrections (3 composite FKs, 4 `payroll_items` snapshot cols + immutability trigger, `salary_payment_id` active partial index, reversal audit columns, restore crash-recovery marker). | `PENDING` | `AWAITING_OWNER_APPROVAL` | `—` | Listed in `architecture-review-findings.md` §4; awaiting sign-off before editing `docs/02-architecture/`. |
