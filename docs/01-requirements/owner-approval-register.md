# Owner Approval Register — RUVILO

**Document Status:** `APPROVED` *(Subject to `ADR-003` SQLCipher Proof-of-Concept & Unverified NFR Testing Conditions)*  
**Owner / Approver:** Project Owner  
**Approval Date:** `2026-12-02`  
**Scope:** Official sign-off record for all `35` governance items: Open Business Decisions (`OD-001`–`OD-014`), Non-Functional Requirement Benchmarks (`7`), Architecture Decision Records (`ADR-001`–`ADR-012`), Financial Recognition Policy (`FIN-REC-001`), and Architecture Consistency Corrections (`ARCH-FIX-001`).

> **Governance Rule:** All `35` items below are explicitly approved by the Project Owner as of `2026-12-02`. Approval authorizes documentation ratification and subsequent planning/implementation, **not** premature claims of implementation or benchmark verification.

---

## 1. Open Business Decisions (`OD-001` – `OD-014`)

Reference: [business-decision-review.md](file:///d:/learning/RUVILO/docs/01-requirements/business-decision-review.md)

| Item ID | Owner-Approved Decision | Approval Status | Approval Date | Notes / Conditions |
|---|---|---|---|---|
| `OD-001` | **A:** Archive businesses containing historical records. Hard deletion is allowed only when no historical records exist. | `APPROVED` | `2026-12-02` | Enforces `ON DELETE RESTRICT` on business child tables; `ARCHIVED` status hides from daily switchers while preserving consolidated reports. |
| `OD-002` | **C:** Preserve finalized payroll. Handle subsequent attendance corrections through controlled adjustments. | `APPROVED` | `2026-12-02` | Finalized payroll stays immutable; attendance corrections preserve audit history; financial deltas flow through controlled `payroll_adjustments`. |
| `OD-003` | **Custom Hybrid Decision:** `Monthly` salary uses calendar-day proration. `Fixed` salary has no automatic absence proration by default; deductions require an explicitly configured policy or authorized manual adjustment. | `APPROVED` | `2026-12-02` | Explicitly hybrid (not simple Option A); formulas and month-length edge cases documented in `business-decision-review.md` and `payroll-and-advance-design.md`. |
| `OD-004` | **A:** Allow multiple concurrent salary advances. | `APPROVED` | `2026-12-02` | Supported via `1:N` `salary_advances` table with deterministic FIFO or explicit per-advance recovery. |
| `OD-005` | **A:** Allow salary payments in installments. | `APPROVED` | `2026-12-02` | Supported via `1:N` `salary_payments` child table without double-counting expenses. |
| `OD-006` | **A:** Manual payroll draft generation. | `APPROVED` | `2026-12-02` | Owner explicitly triggers payroll draft generation for selected pay period. |
| `OD-007` | **B:** Controlled month closing and correction workflow. | `APPROVED` | `2026-12-02` | Viewing/exporting reports never closes a month; closing is explicit owner action; closed-period corrections use controlled/auditable workflow via `closed_periods`. |
| `OD-008` | **B:** Create and verify a local safety backup before restoring an older Drive snapshot. | `APPROVED` | `2026-12-02` | Verifies safety backup prior to swap; preserves recoverable copy; supports startup crash recovery if interrupted. |
| `OD-009` | **A:** Optional application PIN/biometric lock. | `APPROVED` | `2026-12-02` | User-configurable in Security Settings with biometric convenience + PIN fallback. |
| `OD-010` | **A:** English MVP UI, configurable currency per business, default `INR`. Consolidated reports must not combine unlike currencies. | `APPROVED` | `2026-12-02` | Multi-currency businesses grouped separately by `currency_code` in consolidated reports. |
| `OD-011` | **C:** Configurable half-day ratio and overtime method. | `APPROVED` | `2026-12-02` | Configured per salary structure and snapshotted onto `payroll_items`. |
| `OD-012` | **A:** Holidays paid by default; leave explicitly classified as paid or unpaid. | `APPROVED` | `2026-12-02` | Stored via `attendance.is_paid` at entry time. |
| `OD-013` | **C:** Recovery passphrase with optional portable recovery key. | `APPROVED` | `2026-12-02` | Must decrypt on replacement device without Device A Keystore/Keychain; unrecoverable warning if both device and credentials are lost. |
| `OD-014` | **A:** Separate opening cash and non-P&L cash adjustments. | `APPROVED` | `2026-12-02` | Dedicated `cash_adjustments` table enforced `CASH`-only; excluded from P&L income/expenses. |

---

## 2. Approved Non-Functional Requirement Benchmarks (`7` Items)

Reference: [nfr-benchmark-review.md](file:///d:/learning/RUVILO/docs/01-requirements/nfr-benchmark-review.md)  
> **Verification Condition:** All 7 targets below are **approved acceptance targets**, **not measured results**, and remain **unverified until tested** after implementation.

| Item ID | Owner-Approved Benchmark | Approval Status | Approval Date | Notes / Verification Condition |
|---|---|---|---|---|
| `NFR-PERF-001` | Single-record CRUD and navigation `≤ 300 ms` p95; bulk attendance for up to 200 employees `≤ 600 ms`. | `APPROVED` | `2026-12-02` | Target approved; **unverified until tested** on release builds. |
| `NFR-PERF-002` | Monthly payroll for 100 employees and monthly reports `≤ 1.5 s`; five-year consolidated reports `≤ 3.0 s`. | `APPROVED` | `2026-12-02` | Target approved; **unverified until tested** on seeded SQLite fixture. |
| `NFR-STARTUP-001` | Cold launch `≤ 2.5 s`; warm resume `≤ 500 ms`. | `APPROVED` | `2026-12-02` | Target approved; **unverified until tested** with Hermes release build. |
| `NFR-ACCESSIBILITY-001` | iOS touch targets `44×44 pt`; Android `48×48 dp`; text contrast `≥ 4.5:1`; TalkBack and VoiceOver labels on core flows. | `APPROVED` | `2026-12-02` | Target approved; **unverified until tested** via RNTL & device walkthrough. |
| `NFR-SCALABILITY-001` | `5` owners, `20` businesses per owner, `200` employees per business, `5` years attendance, `100,000` transactions per device. | `APPROVED` | `2026-12-02` | Target approved; **unverified until tested** at full seeded scale. |
| `NFR-COMPAT-001` | Android `8.0` / API `26` and newer. | `APPROVED` | `2026-12-02` | Target approved; **unverified until tested**; verify RN/Expo compatibility matrix prior to setup. |
| `NFR-COMPAT-002` | iOS `15.1` and newer. | `APPROVED` | `2026-12-02` | Target approved; **unverified until tested**; aligns with React Native 0.76+ / Expo SDK minimum. |

---

## 3. Ratified Architecture Decision Records (`ADR-001` – `ADR-012`)

Reference: [architecture-review-findings.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-review-findings.md)

| Item ID | Owner-Approved Decision | Approval Status | Approval Date | Notes / PoC Conditions |
|---|---|---|---|---|
| `ADR-001` | React Native New Architecture, TypeScript strict mode, path aliases, ESLint architecture boundaries. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); aligned with `NFR-COMPAT-002` (iOS `15.1+`). |
| `ADR-002` | Expo Development Builds using Prebuild / Continuous Native Generation. Expo Go is not the production development environment. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); resolve Expo SDK / RN / OS compatibility matrix prior to setup. |
| `ADR-003` | `expo-sqlite` with **SQLCipher** for production, **conditionally approved subject to mandatory 8-point SQLCipher proof-of-concept**. | `APPROVED` | `2026-12-02` | **Conditional:** Do NOT claim SQLCipher operational until PoC passes; if incompatible, stop & report findings (never silently downgrade to unencrypted SQLite). |
| `ADR-004` | Typed Repository Interfaces, parameterized SQL, centralized `TransactionManager`. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`). |
| `ADR-005` | Zustand only for session and UI state; SQLite remains the source of truth. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`). |
| `ADR-006` | Five-layer feature-modular architecture. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`). |
| `ADR-007` | `SessionGuard`, `TenantScope`, and SQLite composite tenant foreign keys for defense-in-depth isolation. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); includes `ARCH-FIX-001` composite FK fixes. |
| `ADR-008` | Materialized immutable payroll snapshots and database-level immutability protection. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); includes `ARCH-FIX-001` snapshot columns & `BEFORE UPDATE` triggers. |
| `ADR-009` | Hybrid financial architecture using domain transaction tables and unified `payment_records` ledger. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); includes `ARCH-FIX-001` active index & reversal audit columns. |
| `ADR-010` | Google Drive `appDataFolder` using the `drive.appdata` OAuth scope. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); backup/restore only (no sync, cloud DB, or backend). |
| `ADR-011` | AES-256-GCM envelope encryption, SHA-256 manifest, portable recovery credential. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); exact KDF parameters & rotation documented in `backup-architecture.md`. |
| `ADR-012` | Versioned forward-only SQLite migrations using `PRAGMA user_version`, `schema_migrations`, and migration safety copies. | `APPROVED` | `2026-12-02` | Ratified (`ACCEPTED`); includes encrypted DB migration PoC requirement under `ADR-003`. |

---

## 4. Financial Recognition Policy & Architecture Corrections

Reference: [financial-data-design.md](file:///d:/learning/RUVILO/docs/02-architecture/financial-data-design.md) & [architecture-review-findings.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-review-findings.md)

| Item ID | Owner-Approved Decision | Approval Status | Approval Date | Notes / Validation Status |
|---|---|---|---|---|
| `FIN-REC-001` | **Option A — Cash-Paid Payroll Basis for MVP Net Profit:** `Net Profit = Total Active Income − Non-Salary Operating Expenses − Paid Salary Expenses`, with **Payable Salaries** reported separately. | `APPROVED` | `2026-12-02` | Labeled explicitly as a **cash-basis management metric**, not complete accrual accounting or tax statement; advances/adjustments excluded from P&L. |
| `ARCH-FIX-001` | Apply full 8-part architecture consistency correction bundle (**A:** 3 composite FKs; **B:** 4 payroll snapshot cols; **C:** `BEFORE UPDATE` immutability triggers; **D:** `salary_payment_id` active partial index; **E:** reversal audit cols `reversed_at_utc`, `reversal_reason`, `reverses_id`; **F:** `CASH`-only `CHECK` on `cash_adjustments`; **G:** persistent restore crash-recovery marker; **H:** WAL-compatible snapshot + SQLCipher PoC gate). | `APPROVED` | `2026-12-02` | Specification updates applied and schema-consistency checked in docs; runtime execution remains unverified until `ADR-003` PoC & implementation tests pass. |
