# Architecture Consistency Review — RUVILO (Step 7 Phase D)

**Review Date:** `2026-12-02`  
**Branch:** `dev`  
**Scope:** Cross-document consistency audit across `docs/01-requirements/` and `docs/02-architecture/` following Step 6 owner approvals (`OD-001`–`OD-014`, `7` NFR targets, `ADR-001`–`ADR-012`, `FIN-REC-001`, `ARCH-FIX-001`).

---

## 1. Discrepancies Found & Applied Corrections

| # | Area Audited | Discrepancy Found Before Phase D | Correction Applied | Verification |
|---|---|---|---|---|
| 1 | **Composite Foreign Keys (`database-design.md` vs. `architecture-validation.md`)** | `architecture-validation.md` §2 omitted `(business_id, owner_id)` on `closed_periods`, and omitted secondary composite FKs `(attendance_id, business_id)`, `(salary_structure_id, business_id)`, `(payroll_item_id, business_id)`, `(salary_payment_id, business_id)`, and `(closed_period_id, business_id)`. Additionally, `payroll_adjustments.attendance_correction_id` in `database-design.md` used a single-column FK instead of composite `(attendance_correction_id, business_id)`. | Updated `database-design.md` (`attendance_correction_history` `UNIQUE (id, business_id)` + composite FK on `payroll_adjustments`) and updated `architecture-validation.md` §2 to list every actual composite FK in the 25-table schema. | **PASS** — 100% 1:1 alignment between `database-design.md` and `architecture-validation.md`. |
| 2 | **Partial Unique Index & Financial Terminology (`architecture-validation.md`)** | `architecture-validation.md` §2 still referenced `UNIQUE (salary_payment_id)` without `WHERE salary_payment_id IS NOT NULL AND status = 'ACTIVE'`, and referred to `Net Profit` instead of `Cash-Basis Net Profit` + `Payable Salaries` (`FIN-REC-001` Option A). | Updated `architecture-validation.md` §2 rows for financial consistency and cash vs. profit separation to match `database-design.md` and `financial-data-design.md`. | **PASS** — Exact match across `database-design.md`, `financial-data-design.md`, and `architecture-validation.md`. |
| 3 | **Backup & Security Key-Management + KDF Alignment (`ADR-011`)** | Outdated references to `Argon2id` and `≥ 310,000` PBKDF2 iterations remained in `architecture-review-findings.md` (line 88), `architecture-validation.md` (line 44), `open-decisions-impact.md` (line 196), `security-architecture.md` (line 32), `folder-structure.md` (line 80), and `technology-stack.md` (line 94). | Standardized all 6 documents to **PBKDF2-HMAC-SHA256 (`600,000` iterations, 128-bit CSPRNG salt)** for backup encryption (`ADR-011`) and **PBKDF2-HMAC-SHA256** for PIN hashing (`security-architecture.md`), removing all `Argon2`/`310,000` conflicts. | **PASS** — Workspace scan confirms `0` remaining `Argon2` or `310,000` occurrences. |
| 4 | **Pre-Approval Prose Cleanup (`architecture-review-findings.md`)** | Lines 82 and 98–107 in `architecture-review-findings.md` still contained pre-approval wording ("Stakeholder decision is requested", "currently leaves open"). | Updated §2.4 and §2.6 to reflect ratified `ADR-010` (`appDataFolder`) and `FIN-REC-001` Option A (`Cash-Basis Net Profit`). | **PASS** — Verified directly in `architecture-review-findings.md`. |
| 5 | **`ADR-003` Conditional Approval Integrity** | Verified whether any document falsely presented SQLCipher (`ADR-003`) as technically completed or operational. | Confirmed `ADR-003.md`, `owner-approval-register.md`, `database-design.md`, `technology-stack.md`, `security-architecture.md`, `TASKS.md`, and `approval-validation-report.md` all explicitly mark SQLCipher **conditionally approved / unverified pending PoC**. | **PASS** — Zero premature completion claims. |

---

## 2. Business Decision Integrity Confirmation

- Confirmed **zero** approved business decisions (`OD-001`–`OD-014`, `FIN-REC-001`) or NFR acceptance targets (`NFR-PERF-001`–`NFR-COMPAT-002`) were silently modified.
- Confirmed no silent fallback from SQLCipher to unencrypted SQLite was introduced.
