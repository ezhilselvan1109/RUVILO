# CHANGELOG.md

All notable changes to the **RUVILO** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Recorded Owner Approval & Architecture Ratification (Step 6, `2026-12-02`):
  - Updated `docs/01-requirements/owner-approval-register.md`, `open-decisions.md`, `business-decision-review.md`, `nfr-benchmark-review.md`, `non-functional-requirements.md`, `functional-requirements.md`, `acceptance-criteria.md`, `requirements-traceability.md`, and `SRS.md` with all `35` owner-approved decisions (`OD-001`–`OD-014`, `7` NFR target benchmarks, `ADR-001`–`ADR-012`, `FIN-REC-001` Option A, and `ARCH-FIX-001`).
  - Ratified `ADR-001`–`ADR-012` (`ADR-003` conditionally approved subject to mandatory 8-point SQLCipher Proof-of-Concept) and updated `docs/02-architecture/` specs (`database-design.md` expanded to `25` tables with `ARCH-FIX-001` + `OD-002`/`OD-007` audit/period-close tables, `database-migration-strategy.md`, `payroll-and-advance-design.md`, `financial-data-design.md`, `backup-architecture.md`, `security-architecture.md`, `system-architecture.md`, `technology-stack.md`, `folder-structure.md`, `open-decisions-impact.md`, `decision-dependency-matrix.md`, `architecture-review-findings.md`, `architecture-validation.md`).
  - Added `docs/02-architecture/approval-validation-report.md` documenting 15-point approval and consistency validation checks, outstanding issues, and unverified technical conditions.
  - Updated `README.md` project status and `TASKS.md` (`TASK-001` → `COMPLETED`; `TASK-002` retained in `REVIEW` pending `ADR-003` SQLCipher PoC and OS compatibility check; `TASK-003` `NOT_STARTED`).
- Created Business Decision & Architecture Sign-Off Review documentation (Step 4):
  - `docs/01-requirements/business-decision-review.md` (preliminary recommendations and impact review for `OD-001`–`OD-014`, awaiting owner approval).
  - `docs/01-requirements/nfr-benchmark-review.md` (review of 7 proposed NFR benchmarks with measurement methods and environments, awaiting owner approval).
  - `docs/01-requirements/owner-approval-register.md` (consolidated owner sign-off register for `OD-001`–`OD-014`, 7 proposed NFRs, `ADR-001`–`ADR-012`, `FIN-REC-001`, and `ARCH-FIX-001`).
  - `docs/02-architecture/architecture-review-findings.md` (review of all 12 ADRs, technical consistency audit across 21 tables and backup/financial designs, and required corrections awaiting approval).
  - `docs/02-architecture/decision-dependency-matrix.md` (dependency mapping and `BLOCKING` / `CONFIGURABLE` / `NON_BLOCKING` classification for unresolved decisions).
- Created System Architecture & Data Design documentation under `docs/02-architecture/`:
  - `open-decisions-impact.md` (architecture impact analysis for `OD-001`–`OD-014`), `system-architecture.md` (5-layer offline-first architecture & 4 Mermaid diagrams), `technology-stack.md`, `folder-structure.md`, `database-design.md` (21-table normalized SQLite design & Mermaid ER diagram), `database-migration-strategy.md`, `payroll-and-advance-design.md` (lifecycles, state diagrams & snapshot strategy), `financial-data-design.md`, `backup-architecture.md` (4 Mermaid sequence diagrams), `security-architecture.md`, `architecture-validation.md`, and 12 `PROPOSED` ADRs (`ADR-001` through `ADR-012`) under `architecture-decision-records/`.
- Created Project Overview documentation under `docs/00-project-overview/`:
  - `project-vision.md`, `project-scope.md`, `target-users.md`, `product-modules.md`.
- Created Core Requirements documentation under `docs/01-requirements/`:
  - `BRD.md` (14 business requirements), `SRS.md` (system specification, interfaces, data, security, backup/recovery), `functional-requirements.md` (50 FRs across 15 modules), `non-functional-requirements.md` (17 NFRs with proposed targets marked for approval), `user-stories.md` (27 user stories), `acceptance-criteria.md` (41 Given/When/Then criteria), `open-decisions.md` (14 open business decisions), and `requirements-traceability.md`.
- Initialized workspace directory structure (`.agents/`, `docs/`, `src/`, `assets/`, `tests/`).
- Added root governance and tracking documentation (`AGENTS.md`, `TASKS.md`, `CHANGELOG.md`).
- Updated `README.md` with project description, technology overview, core modules, and current status while preserving existing repository files (`LICENSE`).
