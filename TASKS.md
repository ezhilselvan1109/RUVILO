# TASKS.md

Project task tracker for **RUVILO**.

## Task Status Definitions

| Status | Meaning |
| :--- | :--- |
| `NOT_STARTED` | Task is defined and queued, work has not begun. |
| `IN_PROGRESS` | Task is actively being worked on. |
| `BLOCKED` | Task cannot proceed due to a dependency, missing requirement, or external blocker. |
| `TESTING` | Implementation is finished and automated/manual testing is underway. |
| `REVIEW` | Changes and test results are awaiting review or user approval. |
| `FAILED` | Verification or tests failed and require rework. |
| `VERIFIED` | All acceptance criteria and tests have passed verification. |
| `COMPLETED` | Task is verified, documented, and accepted as done. |

## Tasks

| ID | Task | Status | Notes |
| :--- | :--- | :--- | :--- |
| `TASK-000` | Workspace Initialization | `COMPLETED` | Initial directories (`.agents/`, `docs/`, `src/`, `assets/`, `tests/`) and root documentation (`README.md`, `AGENTS.md`, `TASKS.md`, `CHANGELOG.md`) created and verified. |
| `TASK-001` | Project Overview & Core Requirements Documentation | `REVIEW` | Created 4 docs in `docs/00-project-overview/` and 8 docs in `docs/01-requirements/` (`BR-001`–`BR-014`, 50 `FR-*`, 17 `NFR-*`, 27 `US-*`, 41 `AC-*`, 14 `OD-*`, full traceability matrix). Subject to explicit user sign-off. |
| `TASK-002` | System Architecture & Data Design | `REVIEW` | Created 11 architecture docs + 12 `PROPOSED` ADRs (`ADR-001`–`ADR-012`) under `docs/02-architecture/`, including 21-table SQLite schema, migration strategy, payroll/advance & financial designs, Drive backup/security architecture, open-decision impact analysis, and validation matrix. Awaiting user review & approval. |
| `TASK-003` | UI/UX Design & Project Planning | `NOT_STARTED` | Populate `docs/03-ui-ux/` and `docs/04-planning/` after `TASK-001` and `TASK-002` approval and open decision sign-off. |
