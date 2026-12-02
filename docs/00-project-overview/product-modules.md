# Product Modules — RUVILO

This document describes each MVP module in **RUVILO**, its purpose, primary users, major functions, and relationships with other modules.

---

## 1. Module Overview Map

```text
Owner Management ──▶ Business Management ──▶ Dashboard (Active Business)
                          │
        ┌─────────────────┼─────────────────┬─────────────────┐
        ▼                 ▼                 ▼                 ▼
Employee Mgmt        Income Mgmt       Expense Mgmt     Cash Management
        │                 │                 │                 ▲
        ▼                 └────────┬────────┴─────────────────┘
Attendance Mgmt                    │
        │                          ▼
        ▼                       Reports (Business & Owner Consolidated)
Salary Config ──▶ Payroll ◀── Salary Advance
                     │
                     ▼
             Expense (Salary Payments) & Cash Management

Cross-Cutting:
- Google Drive Backup & Restore (Snapshots of SQLite DB + Attachments)
- Settings & Security (App Lock, Locale/Currency, Backup Preferences)
```

---

## 2. Detailed Module Descriptions

### 2.1 Owner Management
- **Purpose:** Manage local owner profiles on the device and enforce top-level data isolation between different owners.
- **Users:** Device owners / individual business owners sharing or operating the app.
- **Major Functions:** Create owner profile, edit profile details, switch active owner profile, view owner-level summary, protect/manage profile access.
- **Relationships:** Parent scope for **Business Management** and **Owner-level Consolidated Reports**. All owner data is strictly isolated from other owner profiles.

### 2.2 Business Management
- **Purpose:** Allow an owner to create and manage multiple independent businesses under their owner profile.
- **Users:** Active owner.
- **Major Functions:** Create business, edit business metadata (name, type, currency/details per approved config), switch active business, archive/deactivate business (deletion rules subject to `OD-001`).
- **Relationships:** Scopes **Dashboard**, **Employee Management**, **Attendance**, **Salary**, **Advance**, **Payroll**, **Income**, **Expenses**, **Cash Management**, and **Business-level Reports**.

### 2.3 Dashboard
- **Purpose:** Provide an immediate operational overview of the currently selected business.
- **Users:** Active owner.
- **Major Functions:** Display today's attendance summary, today/month income and expense totals, current cash balance and payment-channel breakdown, active salary advance totals, recent transactions, and quick-entry shortcuts.
- **Relationships:** Aggregates read-only metrics from **Attendance**, **Income**, **Expenses**, **Cash Management**, **Salary Advance**, and **Payroll** for the active business.

### 2.4 Employee Management
- **Purpose:** Maintain the workforce directory for each business while preserving historical records.
- **Users:** Active owner.
- **Major Functions:** Register employee, assign business-scoped employee ID/code, record joining date and contact/role details, link salary configuration, deactivate/reactivate employee, view employee profile and history.
- **Relationships:** Depends on **Business Management**; feeds **Attendance Management**, **Salary Configuration**, **Salary Advance**, **Payroll**, and **Employee Reports**.

### 2.5 Attendance Management
- **Purpose:** Track daily employee attendance accurately per business and summarize monthly presence.
- **Users:** Active owner.
- **Major Functions:** Mark daily attendance (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`), perform bulk attendance marking for a date, prevent duplicate entries for the same employee and date, edit/correct records (subject to `OD-002` payroll lock rules), view employee/business attendance history, compute monthly attendance summaries.
- **Relationships:** Depends on **Employee Management**; supplies attendance counts/hours to **Payroll** and **Attendance Reports**.

### 2.6 Salary Configuration
- **Purpose:** Define how each employee's compensation is structured.
- **Users:** Active owner.
- **Major Functions:** Assign salary type (`Monthly`, `Daily`, `Hourly`, `Fixed`), configure basic salary rate, allowances, overtime rules, and standard deductions; maintain effective configuration history so past payrolls are never mutated retroactively.
- **Relationships:** Attached to **Employee Management**; consumed by **Payroll** during calculation.

### 2.7 Salary Advance
- **Purpose:** Record money advanced to employees prior to payday and track repayments accurately without duplicate deductions.
- **Users:** Active owner.
- **Major Functions:** Issue advance, record payment method (cash/UPI/bank/card), track outstanding advance balance, record partial or full manual repayments, apply advance deductions in payroll, prevent duplicate deduction of the same repayment/payroll link, display full advance and repayment ledger.
- **Relationships:** Links to **Employee Management**, **Payroll** (deductions), **Cash Management** (cash/bank outflow on issuance and inflow on manual repayment), and **Advance Reports**.

### 2.8 Payroll
- **Purpose:** Calculate, finalize, record payment for, and preserve immutable salary cycles for employees in a business.
- **Users:** Active owner.
- **Major Functions:** Compute gross pay (basic + allowances + overtime) and deductions (unpaid absence + standard deductions + advance recovery) for a pay period, preview and finalize payroll as an immutable snapshot, record salary payment (full or installment per `OD-005`), generate salary slips, and inspect historical payroll records.
- **Relationships:** Consumes **Employee**, **Attendance**, **Salary Configuration**, and **Salary Advance**; posts salary payment records to **Expense Management** and **Cash Management** (subject to duplicate-posting prevention); feeds **Salary Reports**.

### 2.9 Income Management
- **Purpose:** Record and categorize all incoming revenue for a business.
- **Users:** Active owner.
- **Major Functions:** Create income transactions (e.g., Daily sales, Service income, Other income), assign category, payment method (`Cash`, `UPI`, `Bank`, `Card`), transaction date, notes, and optional receipt/document attachment; edit/delete subject to locking rules (`OD-007`).
- **Relationships:** Scoped to **Business Management**; updates **Cash Management** (by payment method), **Dashboard**, and **Income/Cash Flow Reports**.

### 2.10 Expense Management
- **Purpose:** Record and categorize all business expenditures.
- **Users:** Active owner.
- **Major Functions:** Create expense transactions (e.g., Rent, Electricity, Water, Internet, Transport, Maintenance, Purchases, Salary payments), assign category, payment method, transaction date, notes, and optional receipt attachment; edit/delete subject to locking rules (`OD-007`).
- **Relationships:** Scoped to **Business Management**; integrates with **Payroll** (salary payouts), **Cash Management**, **Dashboard**, and **Expense/Cash Flow Reports**.

### 2.11 Cash Management
- **Purpose:** Provide accurate visibility into physical cash on hand, digital/bank payment channels, and financial health metrics without conflating them.
- **Users:** Active owner.
- **Major Functions:** Track cash received, cash paid, and physical cash balance; track UPI, Bank, and Card transaction totals; generate daily cash summaries; clearly separate **Cash Balance**, **Operating Surplus**, and **Net Profit**.
- **Relationships:** Consolidates payment-method-tagged flows from **Income**, **Expenses**, **Payroll**, and **Salary Advance**; feeds **Dashboard** and **Cash Flow Reports**.

### 2.12 Reports
- **Purpose:** Deliver actionable operational and financial visibility at both the business level and the owner consolidated level.
- **Users:** Active owner.
- **Major Functions:** Generate Daily/Monthly Income, Daily/Monthly Expense, Employee, Attendance, Salary, Advance, and Cash Flow reports per business, plus Owner-level Consolidated Reports across all businesses owned by the active owner (strictly isolated from other owners). Support date-range/month filtering and export/sharing (e.g., PDF/CSV per approved requirements).
- **Relationships:** Read-only reporting over **Employee**, **Attendance**, **Payroll**, **Salary Advance**, **Income**, **Expense**, and **Cash Management**.

### 2.13 Google Drive Backup
- **Purpose:** Safeguard local SQLite data and attachments via encrypted/verified snapshots stored in the user's Google Drive.
- **Users:** Owner / device operator.
- **Major Functions:** Connect Google account via OAuth (strictly for Drive access, not owner authentication), trigger manual backup, configure best-effort automatic backup preferences (respecting Android/iOS background execution constraints), package SQLite snapshot + attachments + integrity metadata, track backup history and status, handle failures gracefully offline or on network error.
- **Relationships:** Reads local SQLite database and local attachment store; paired with **Restore** and **Settings & Security**.

### 2.14 Restore
- **Purpose:** Recover RUVILO business data and attachments from a Google Drive backup snapshot on the original or a replacement device.
- **Users:** Owner / device operator.
- **Major Functions:** Connect Google account, list available backup versions/timestamps, verify snapshot integrity and decrypt using recovery credentials independent of original device hardware keys, warn when restoring an older snapshot over newer local data (subject to `OD-008`), execute atomic local restore (rolling back cleanly if restore fails).
- **Relationships:** Consumes artifacts produced by **Google Drive Backup** and replaces/restores the local SQLite database and attachments.

### 2.15 Settings and Security
- **Purpose:** Manage local application preferences, security controls, and operational defaults.
- **Users:** Owner / device operator.
- **Major Functions:** Configure app lock (PIN/biometric per `OD-009`), language/currency preferences (`OD-010`), backup schedule & Wi-Fi-only preferences, Google Drive account link/unlink, and security/privacy notices.
- **Relationships:** Enforces access protection across all modules and configures **Google Drive Backup**.
