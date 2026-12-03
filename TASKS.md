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
| `TASK-001` | Project Overview & Core Requirements Documentation | `COMPLETED` | Owner approved all `14` business decisions (`OD-001`–`OD-014`), `7` NFR acceptance targets (targets approved; unverified until tested), and `FIN-REC-001` on `2026-12-02`; all `docs/00-project-overview/` and `docs/01-requirements/` files synchronized. |
| `TASK-002` | System Architecture & Data Design | `REVIEW` | All `12` ADRs (`ADR-001`–`ADR-012`) ratified and `ARCH-FIX-001` + `FIN-REC-001` + `OD-002`/`OD-007` schema corrections applied (`25` tables). Step 7.2B (`2026-12-03`) verified physical Android SQLCipher runtime on OPPO A16 (`API 31`, `SQLCipher 4.7.0 community`) **`PASS`** for `PoC-001`–`PoC-007` & single-device `PoC-008` simulation after fixing `expo-sqlite@55.0.20` missing `libcrypto.so` APK packaging and Hermes CSPRNG, and measured pure-JS `PBKDF2 600k` at `~256 s/slot` (requiring native/JSI crypto investigation per `ADR-011`). Physical 2-device `PoC-008` and all iOS (`15.1+`) checks remain **`NOT TESTED`**. Retained in `REVIEW`. |
| `TASK-003` | UI/UX Design & Project Planning | `NOT_STARTED` | Populate `docs/03-ui-ux/` and `docs/04-planning/` after `TASK-002` PoC preconditions are resolved (do not start automatically). |
