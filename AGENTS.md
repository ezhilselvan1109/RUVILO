# AGENTS.md

Instructions and governance rules for AI coding agents and contributors working on **RUVILO**.

## 1. Project Purpose

**RUVILO** is an offline-first Business Management Mobile Application built with **React Native** and **TypeScript** for **Android** (`API 26+`). It enables business owners to manage multiple businesses from one mobile application, covering owners, businesses, employees, attendance, salary and payroll, salary advances, income, expenses, cash management, reports, and Google Drive backup and restore.

SQLite is the primary local database. Google Drive is used solely for manual and automatic backup and restore—never as a live database or sync engine.

## 2. Mandatory Agent Operating Rules

1. **Read Documentation First:** Agents must read the relevant documentation in `docs/` (`00-project-overview` through `06-release`), `README.md`, `TASKS.md`, and this file before making any changes.
2. **Approval Before Architectural or Requirement Changes:** Agents must obtain explicit user approval before changing system architecture, database structure, or core business requirements.
3. **Tests Required Before Completion:** No feature or bug fix may be marked complete (`VERIFIED` or `COMPLETED`) without passing automated tests covering the change.
4. **Do Not Modify Unrelated Files:** Scope changes strictly to the active task. Never alter unrelated code, configuration, or documentation.
5. **Keep Documentation Synchronized:** Any approved change to implementation decisions, architecture, schemas, or workflows must be reflected in the corresponding `docs/` files and `CHANGELOG.md`.
6. **No Invented Requirements:** Do not assume or invent missing business rules or requirements; ask for clarification when specifications are incomplete.

## 3. Workspace Technical & Security Rules

1. **TypeScript is mandatory** across application and test code.
2. **React Native** is the mobile framework targeting Android (`API 26+`). *(iOS is currently out of scope per owner directive.)*
3. **SQLite** is the primary local database.
4. **Offline-first development is mandatory**; all core workflows must function without network connectivity.
5. **Google Drive is only for backup and restore**, never for live queries or multi-device sync.
6. **Strict data isolation:** Keep all business data strictly isolated by owner and business.
7. **Modular, feature-based architecture:** Organize code cleanly by domain feature under `src/`.
8. **Secure coding practices:** Validate inputs, protect local data, and follow mobile security best practices.
9. **Test every feature:** Write unit and integration tests under `tests/`.
10. **Document major decisions:** Record architectural decisions under `docs/02-architecture/` before implementation.
11. **Protect secrets:** Never store API keys, OAuth secrets, credentials, or tokens in source control.
