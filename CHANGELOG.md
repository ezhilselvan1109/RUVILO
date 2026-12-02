# CHANGELOG.md

All notable changes to the **RUVILO** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Created System Architecture & Data Design documentation under `docs/02-architecture/`:
  - `open-decisions-impact.md` (architecture impact analysis for `OD-001`–`OD-014`), `system-architecture.md` (5-layer offline-first architecture & 4 Mermaid diagrams), `technology-stack.md`, `folder-structure.md`, `database-design.md` (21-table normalized SQLite design & Mermaid ER diagram), `database-migration-strategy.md`, `payroll-and-advance-design.md` (lifecycles, state diagrams & snapshot strategy), `financial-data-design.md`, `backup-architecture.md` (4 Mermaid sequence diagrams), `security-architecture.md`, `architecture-validation.md`, and 12 `PROPOSED` ADRs (`ADR-001` through `ADR-012`) under `architecture-decision-records/`.
- Created Project Overview documentation under `docs/00-project-overview/`:
  - `project-vision.md`, `project-scope.md`, `target-users.md`, `product-modules.md`.
- Created Core Requirements documentation under `docs/01-requirements/`:
  - `BRD.md` (14 business requirements), `SRS.md` (system specification, interfaces, data, security, backup/recovery), `functional-requirements.md` (50 FRs across 15 modules), `non-functional-requirements.md` (17 NFRs with proposed targets marked for approval), `user-stories.md` (27 user stories), `acceptance-criteria.md` (41 Given/When/Then criteria), `open-decisions.md` (14 open business decisions), and `requirements-traceability.md`.
- Initialized workspace directory structure (`.agents/`, `docs/`, `src/`, `assets/`, `tests/`).
- Added root governance and tracking documentation (`AGENTS.md`, `TASKS.md`, `CHANGELOG.md`).
- Updated `README.md` with project description, technology overview, core modules, and current status while preserving existing repository files (`LICENSE`).
