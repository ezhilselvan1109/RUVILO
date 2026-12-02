# CHANGELOG.md

All notable changes to the **RUVILO** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Executed Step 7: SQLCipher Proof-of-Concept, Expo Compatibility Investigation & Architecture Consistency Review (`2026-12-02`):
  - Created isolated PoC workspace under `poc/sqlcipher-poc/` (kept strictly separate from `src/`, `tests/`, and `assets/`), passing `npx tsc --noEmit`, `npx expo prebuild --clean --no-install` (`expo.sqlite.useSQLCipher=true`), and `node poc-crypto-verify.mjs` (`PoC-007` & `PoC-008` Node.js `PBKDF2-HMAC-SHA256` `600,000` iterations + `AES-256-GCM` simulation).
  - Documented [sqlcipher-poc-plan.md](file:///d:/learning/RUVILO/docs/02-architecture/sqlcipher-poc-plan.md), [sqlcipher-poc-results.md](file:///d:/learning/RUVILO/docs/02-architecture/sqlcipher-poc-results.md) (`OUTCOME D — NOT TESTED` for device runtime due to incomplete Android NDK `27.0.12077973` on `:expo-sqlite`, zero attached Android devices/AVDs, and Windows host without macOS/Xcode for iOS), and [expo-compatibility-matrix.md](file:///d:/learning/RUVILO/docs/02-architecture/expo-compatibility-matrix.md) pinning Expo SDK `55` (`55.0.32` / `RN 0.83.10` / `expo-sqlite@55.0.20`) for `iOS 15.1+` & `node >= 20.19.4`.
  - Created [architecture-consistency-review.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-consistency-review.md) and aligned composite FKs (`database-design.md`, `architecture-validation.md`), `PBKDF2-HMAC-SHA256` `600,000`-iteration key derivation across architecture docs (removing legacy `Argon2`/`310,000` conflicts), plus updated `ADR-003.md`, `technology-stack.md`, `architecture-validation.md`, and `TASKS.md` (`TASK-002` retained in `REVIEW`).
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
