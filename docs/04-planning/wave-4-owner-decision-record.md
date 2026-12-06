# RUVILO — Wave 4 Owner Decision Record

- **Date:** 2026-12-06
- **Repository:** https://github.com/ezhilselvan1109/RUVILO
- **Branch:** `dev`
- **Decision source:** Explicit Project Owner decisions supplied in the project conversation on 2026-12-06; SCR-22 transaction-row decision recorded subsequently.
- **Implementation status:** No W4-F11 implementation is authorized by this record.

## 1. W4-F2 — Full Dashboard Metrics (F2-T01–F2-T06)

**Owner decision: APPROVED.**

The Project Owner approves W4-F2 based on the submitted [F2-T06 completion and approval report](../05-testing/f2-t06-dashboard-final-completion-report.md).

Accepted scope and retained limitations:
- F2-T01–F2-T06 are accepted as the completed W4-F2 feature.
- Recent Activity -> All > remains DEFERRED.
- Evidence and QA limitations documented in the F2-T06 report remain in force, including automated-test-only coverage where live Beta DB mutation or unavailable hardware prevented physical verification.
- Approval does not imply that tests or device evidence were independently rerun during this decision-record update.
- This approval does not authorize unrelated application changes.

**Status:** W4-F2 = COMPLETED / OWNER_APPROVED.

## 2. W4-F11 — Reports & Exports (SCR-22, SCR-23)

**Owner decision: SCOPE APPROVED.**

The Project Owner approves the scope and exclusions in [W4-F11 Scope & Execution Plan](wave-4-feature-11-scope-and-execution-plan.md), subject to the four decisions below.

Approved scope:
- SCR-22 Business Reports: seven read-only report modules as specified in the approved scope document, with offline PDF/CSV export.
- SCR-23 Owner Consolidated Reports: owner-isolated, multi-business reporting including archived businesses and strict per-currency grouping.
- Requirements and invariants: FR-REPORT-001–004, AC-REPORT-001–003, OD-001, OD-007, OD-010, FIN-REC-001, and NFR-PERF-002.
- Explicit exclusions remain: W4-F12, Google Drive integration, schema changes, FX conversion, report-triggered month closing, and unrelated feature changes.

### 2.1 W4-F11-Q1 — Offline PDF Engine

**Approved: Option A.**
- Add expo-print and expo-sharing for offline Android PDF generation/sharing.
- Keep CSV generation in pure TypeScript.
- Validate package compatibility, offline behavior, Android support, and dependency impact before integration.

### 2.2 W4-F11-Q2 — Android Export Delivery

**Approved: Both.**
- Share Sheet delivery.
- Save-to-device / Downloads delivery using the approved Android storage approach.
- Handle user cancellation, permission/storage errors, temporary-file cleanup, and export failures without affecting local business data.

### 2.3 W4-F11-Q3 — SCR-23 Navigation

**Approved: Reports-tab mode for SCR-23 placement.**
- Render Business and Consolidated modes within the existing Reports tab.
- Use the approved segmented mode control.
- Do not add a new RootStack route or change RootStackParamList for SCR-23.
- Preserve existing route contracts. Any newly discovered route requirement must return for separate owner approval.
- **SCR-22 transaction-row behavior — APPROVED: Option B (Navigate to Existing Detail Screens).** Tapping eligible SCR-22 transaction/detail rows navigates to the existing `IncomeDetail` (`{ incomeId }`), `ExpenseDetail` (`{ expenseId }`), and `SalarySlip` (`{ payrollItemId }`) routes. No new route or `RootStackParamList` change is authorized. Existing `ARCHIVED` business read-only protections on target detail screens remain unchanged.

### 2.4 W4-F11-Q4 — Salary/Payroll Privacy

**Approved: Yes.**
- Salary and Payroll report views must honor the existing security.flagSecureEnabled preference and apply Android FLAG_SECURE when enabled.
- Do not weaken existing App Lock or screen privacy behavior.

## 3. Mandatory Invariants

- SQLite/SQLCipher remains the local source of truth; reporting is offline-first and read-only.
- Preserve schema v3. No migration or index change is authorized by this record.
- Preserve five-layer architecture and SessionGuard fail-closed owner/business isolation.
- Never combine unlike currencies or introduce FX conversion.
- Preserve FIN-REC-001 separation of Cash Balance, Operating Surplus, Cash-Basis Net Profit, and Payable Salaries.
- Report views/exports must not mutate records or close periods.
- Preserve finalized payroll snapshots, attendance history, advance/repayment accounting, and existing domain calculations.
- Do not use the live Beta database for test financial transactions.
- W4-F12 Google Drive Backup & Restore remains NOT_IMPLEMENTED and out of scope.

## 4. Remaining Authorization Gate

This record approves W4-F2 and the W4-F11 scope and Q1–Q4 decisions. It does **not** authorize implementation to start.

Before any W4-F11 implementation:
1. Synchronize and verify this decision record and corresponding tracker/report statuses on origin/dev.
2. Revalidate the W4-F2 dependency contracts and approved W4-F11 scope against the current dev HEAD.
3. Complete F11-T01 technical preflight: verify Expo SDK/package compatibility for expo-print and expo-sharing, Android offline PDF behavior, Save-to-Downloads API support, and CSV/PDF cleanup/security behavior. Record any incompatible or unresolved technical issue without silently changing approved decisions.
4. Confirm no schema, index, navigation-route, or existing business-rule changes are required. Any such change requires a separate owner decision.
5. SCR-22 transaction-row drilldown behavior is resolved: Option B (navigate to existing `IncomeDetail`, `ExpenseDetail`, and `SalarySlip` routes). Preserve existing route contracts and archived-business read-only protections.
6. Obtain a separate explicit Project Owner instruction to start W4-F11 / F11-T01.

Until the remaining technical preflight and separate start-authorization gates are satisfied, W4-F11 remains SCOPE_APPROVED / NOT_STARTED / START_AUTHORIZATION_REQUIRED. The SCR-22 drilldown decision is APPROVED (Option B). Do not implement F11-T01–F11-T08, and do not begin W4-F12.

## 5. Decision Summary

| Item | Owner decision | Status |
|---|---|---|
| W4-F2 | Approve | COMPLETED / OWNER_APPROVED |
| W4-F11 scope | Approve | SCOPE_APPROVED |
| Q1 PDF | Option A: expo-print + expo-sharing; pure-TS CSV | APPROVED |
| Q2 delivery | Share Sheet + Save to Downloads | APPROVED |
| Q3 navigation | Business / Consolidated modes inside Reports tab; SCR-22 Option B existing-detail navigation | APPROVED |
| Q4 privacy | Honor FLAG_SECURE preference for salary/payroll reports | APPROVED |
| W4-F11 implementation start | Not granted in this decision | START_AUTHORIZATION_REQUIRED |
| W4-F12 | Excluded | NOT_IMPLEMENTED |

- **Companion Audit & Technical Preflight Record:** [WAVE-4-AUTHORIZATION-GATE-AUDIT.md](WAVE-4-AUTHORIZATION-GATE-AUDIT.md) *(records static SDK/dependency/manifest compatibility audit, `W4-F2` dependency contract revalidation, approved SCR-22 Option B behavior, and remaining pre-`F11-T01` live technical preflight gate)*.
