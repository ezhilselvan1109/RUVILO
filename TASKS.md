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
| `TASK-000` | Workspace Initialization | `REVIEW` | Initial directories (`.agents/`, `docs/`, `src/`, `assets/`, `tests/`) and root documentation (`README.md`, `AGENTS.md`, `TASKS.md`, `CHANGELOG.md`) created. Awaiting user approval before next preparation phase. |
| `TASK-001` | Project Overview & Core Requirements Documentation | `NOT_STARTED` | Populate `docs/00-project-overview/` and `docs/01-requirements/` after workspace initialization approval. |
