# Project Scope — RUVILO

This document defines the strict boundary between **MVP (In Scope)** and **Future / Excluded Capabilities (Out of Scope)** for **RUVILO**.

---

## 1. In Scope (MVP)

The MVP delivers a complete, offline-first mobile application on Android and iOS backed by local SQLite storage and Google Drive snapshot backup/restore.

| # | Area | MVP Scope Summary |
|---|---|---|
| 1 | **Owner Management** | Create, edit, switch, and manage multiple local owner profiles on a single device with strict data isolation between owners. |
| 2 | **Multiple Business Management** | Allow each owner to create, configure, switch between, and manage multiple isolated businesses. |
| 3 | **Dashboard** | Active-business operational overview (today's attendance snapshot, cash/payment summaries, recent income/expenses, pending advances, quick actions). |
| 4 | **Employee Management** | Register employees per business, assign identifiers and joining dates, configure salary structures, manage active/inactive status, and preserve historical records. |
| 5 | **Attendance Management** | Record daily and bulk attendance (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`), prevent duplicate entries per date, support corrections (subject to approved payroll-lock rules), view history, and generate monthly summaries. |
| 6 | **Salary Configuration** | Configure employee salary structures (`Monthly`, `Daily`, `Hourly`, `Fixed`), basic pay, allowances, overtime rules, and recurring/standard deductions. |
| 7 | **Salary Advance Management** | Issue salary advances, track outstanding balances, support partial repayments and payroll deductions, prevent duplicate deductions, and maintain repayment history. |
| 8 | **Payroll Management** | Calculate and finalize period payroll from attendance, salary structure, overtime, deductions, and advances; record salary payments; preserve immutable historical payroll snapshots; generate salary slips. |
| 9 | **Income Management** | Record business income entries (daily sales, service income, other income) with categories, payment methods, dates, notes, and optional attachments. |
| 10 | **Expense Management** | Record business expenses (rent, electricity, water, internet, transport, maintenance, purchases, salary payments, etc.) with categories, payment methods, dates, and attachments. |
| 11 | **Cash Management** | Track cash received, cash paid, cash balance, and non-cash payment channels (UPI, Bank, Card) with a clear daily cash summary distinguishing cash balance, operating surplus, and net profit. |
| 12 | **Reports** | Generate business-level reports (daily/monthly income, daily/monthly expense, employee, attendance, salary, advance, cash flow) and owner-level consolidated reports across that owner's businesses. |
| 13 | **Google Drive Backup & Restore** | Connect a Google account via OAuth strictly for Drive access; run manual and best-effort automatic snapshot backups (SQLite database + attachments); inspect backup history/status; verify integrity; restore onto the same or a replacement device. |
| 14 | **Application Settings & Security** | Local app lock (PIN/biometrics per approved decision), currency/locale preferences, backup schedule preferences, and local data protection. |

---

## 2. Out of Scope (MVP)

The following capabilities are explicitly **excluded** from the MVP and must not be implemented in MVP deliverables:

| Capability | Reason for Exclusion from MVP | Future Phase Possibility |
|---|---|---|
| **Live multi-device synchronization** | Violates MVP offline-first single-primary-device model and introduces distributed conflict resolution complexity. | Potential post-MVP roadmap item. |
| **Employee login / self-service portal** | MVP is owner-operated; no remote authentication or employee accounts exist. | Potential post-MVP companion app. |
| **Real-time cloud database** | SQLite is the sole primary database; Google Drive is backup/restore only. | Not planned for local-first tier; optional future cloud tier. |
| **Shared live collaboration / multi-user access** | Single-device owner profiles only in MVP. | Potential post-MVP team tier. |
| **Inventory & stock management** | Adds SKU, warehouse, and COGS complexity outside core workforce/cash MVP. | Potential future module. |
| **GST / tax filing & statutory compliance** | Jurisdiction-specific tax engine is outside MVP scope. | Potential future regional add-on. |
| **AI-based receipt recognition (OCR)** | Requires ML/cloud pipelines unnecessary for manual attachment storage. | Potential future productivity enhancement. |
| **Advanced billing, POS, and invoicing** | RUVILO tracks summary/transactional income rather than full POS SKU billing or GST invoice generation. | Potential future module. |

---

## 3. Scope Governance Rules

1. No out-of-scope feature may be introduced into MVP code, schemas, or UI without explicit user approval and formal scope amendment.
2. Unconfirmed business rules within in-scope modules must be resolved through `docs/01-requirements/open-decisions.md` before architecture/implementation.
