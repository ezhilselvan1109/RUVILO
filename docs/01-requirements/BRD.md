# Business Requirements Document (BRD) — RUVILO

**Document Status:** Draft for Review  
**Project:** RUVILO — Offline-first Business Management Mobile Application  
**Tagline:** *YOUR BUSINESS. ONE PLACE.*

---

## 1. Executive Summary

**RUVILO** is an offline-first mobile application built with **React Native** and **TypeScript** for **Android** and **iOS**, designed to let business owners manage multiple businesses from a single device. Using **SQLite** as the primary local database and **Google Drive** strictly for manual and automatic snapshot backups and restoration, RUVILO unifies owner profiles, multi-business isolation, employee records, attendance, salary configuration, salary advances, payroll, income, expenses, cash management, and reporting without requiring continuous internet connectivity.

## 2. Business Background

Small and medium local enterprises—such as retail shops, restaurants, hotels, cafés, and service businesses—frequently operate in environments with unreliable internet access or prefer not to depend on mandatory cloud subscriptions for daily bookkeeping. Many owners also operate more than one business or share a household/work device across owners, yet lack a single mobile tool that isolates each business's books while still letting an owner see their combined performance.

## 3. Business Problem

1. **Connectivity Fragility:** Cloud-dependent apps interrupt daily sales, expense, and attendance entry when offline.
2. **Data Mixing Across Ventures:** Owners managing multiple businesses struggle to keep staff, payroll, and cash balances cleanly separated.
3. **Payroll & Advance Discrepancies:** Manual calculation of attendance, overtime, unpaid absences, and salary advances causes payment errors and staff disputes.
4. **Conflated Financial Metrics:** Owners often confuse physical cash in the drawer with total operating surplus or net profit because digital payments (UPI, bank, card) and non-operating cash flows are tracked inconsistently.
5. **Device-Loss Vulnerability:** Purely local records without verifiable, portable backups risk permanent data loss when a phone is lost, damaged, or replaced.

## 4. Business Objectives

| ID | Objective | Measurable Outcome |
|---|---|---|
| `BO-01` | Enable uninterrupted offline daily operations | 100% of core operational modules function without network access. |
| `BO-02` | Guarantee strict owner and business isolation | Zero cross-owner visibility and zero cross-business record leakage in business views. |
| `BO-03` | Ensure audit-safe payroll and advance accounting | Finalized payroll snapshots remain immutable; advance deductions cannot be duplicated. |
| `BO-04` | Separate cash tracking from financial profitability | Reports and cash summaries distinguish Cash Balance, Operating Surplus, and Net Profit. |
| `BO-05` | Provide reliable backup and replacement-device recovery | Owners can create and restore verified Google Drive backups independently of original device keys. |

## 5. Stakeholders

| Stakeholder | Role / Interest |
|---|---|
| **Product Owner / Sponsor** | Defines business scope, approves open decisions (`OD-001`–`OD-014`), and signs off on MVP readiness. |
| **Business Owners (End Users)** | Primary operators managing one or more local owner profiles and businesses on Android/iOS. |
| **Employees (Indirect Stakeholders)** | Subjects of attendance, salary configuration, advances, payroll, and salary slips (no direct MVP login). |
| **Architecture & Engineering Team** | Designs SQLite schema, offline domain logic, encrypted Drive backup/restore, and automated test suites. |
| **QA / Verification Lead** | Validates functional acceptance criteria, data isolation, financial accuracy, and backup/restore recovery. |

## 6. Target Users

- Small business owners
- Retail shop owners
- Restaurant and hotel owners
- Coffee shop and bakery owners
- Service business owners
- Multi-business entrepreneurs and multi-owner device operators

*(See [target-users.md](file:///d:/learning/RUVILO/docs/00-project-overview/target-users.md) for detailed personas.)*

## 7. Business Requirements

| BR ID | Business Requirement | Priority |
|---|---|---|
| `BR-001` | **Multi-Owner Isolation:** The application shall support multiple local owner profiles on one device with strict data isolation between owners. | P0 |
| `BR-002` | **Multi-Business Isolation:** Each owner shall be able to create and manage multiple businesses with strictly isolated employees, attendance, payroll, income, expenses, cash, and business reports. | P0 |
| `BR-003` | **Operational Dashboard:** The application shall provide an active-business dashboard summarizing daily operations, cash/payment totals, and quick entry actions. | P1 |
| `BR-004` | **Employee Lifecycle & History:** Each business shall maintain employee profiles, unique identifiers, joining dates, active/inactive statuses, and preserved historical records. | P0 |
| `BR-005` | **Attendance Tracking:** Each business shall record daily and bulk attendance (`Present`, `Absent`, `Half-day`, `Leave`, `Holiday`), prevent duplicate entries per employee per day, and generate monthly summaries. | P0 |
| `BR-006` | **Salary Structures & History:** Employees shall support configurable salary structures (`Monthly`, `Daily`, `Hourly`, `Fixed`) with effective history so historical payrolls are unaffected by later rate changes. | P0 |
| `BR-007` | **Salary Advance Control:** Businesses shall issue salary advances, track outstanding balances, record partial repayments and payroll deductions, and prevent duplicate deductions. | P0 |
| `BR-008` | **Payroll Finalization & Slips:** Businesses shall calculate period payroll, finalize immutable payroll records, record salary payments, and generate salary slips. | P0 |
| `BR-009` | **Income & Expense Ledger:** Businesses shall record categorized income and expense transactions with payment methods, transaction dates, and optional attachments. | P0 |
| `BR-010` | **Cash & Payment-Channel Visibility:** Businesses shall track cash received, cash paid, cash balance, UPI, bank, and card flows, clearly separating Cash Balance, Operating Surplus, and Net Profit. | P0 |
| `BR-011` | **Business & Consolidated Reporting:** Owners shall generate operational and financial reports per business as well as owner-level consolidated reports across their own businesses only. | P1 |
| `BR-012` | **Offline-First SQLite Storage:** All core workflows shall execute locally using SQLite as the single primary data source with zero internet requirement. | P0 |
| `BR-013` | **Google Drive Snapshot Backup & Restore:** Users shall connect a Google account strictly for manual and automatic snapshot backups and restore verified backups onto the same or a replacement device. | P0 |
| `BR-014` | **Settings & Local Security:** Users shall manage local application security (PIN/biometric per `OD-009`), locale/currency preferences (`OD-010`), and backup settings. | P1 |

## 8. Business Scope

### In Scope (MVP)
Owner management, multi-business management, dashboard, employee management, attendance management, salary configuration, salary advances, payroll, income management, expense management, cash management, business and owner-consolidated reports, Google Drive manual/automatic backup and restore, and application settings/security.

### Out of Scope (MVP)
Live multi-device synchronization, employee login, real-time cloud database, shared employee access, inventory management, GST filing, AI receipt recognition (OCR), and advanced billing/invoicing.

*(See [project-scope.md](file:///d:/learning/RUVILO/docs/00-project-overview/project-scope.md) for the full boundary matrix.)*

## 9. Business Constraints

1. **Technology Mandate:** React Native + TypeScript for Android and iOS; SQLite as primary local database.
2. **No Cloud Live DB / No Live Sync:** Google Drive stores snapshot backups only and never serves live queries or multi-device sync.
3. **OAuth Purpose Restriction:** Google OAuth is strictly for Google Drive backup/restore access, never for authenticating local RUVILO owner profiles.
4. **OS Background Limits:** Android and iOS do not guarantee exact-time background execution; automatic backups must be designed as best-effort OS-scheduled tasks with clear status visibility.
5. **No Secret Leakage:** No API keys, OAuth client secrets, or user credentials may be committed to source control.
6. **No Invented Business Rules:** Unconfirmed financial/operational policies must remain in [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md) until explicitly approved.

## 10. Business Assumptions

- One primary device is the operational source of truth for a given owner's local SQLite data at any point in time.
- Users wanting Google Drive backup/restore possess a valid Google account and periodic internet connectivity when creating or restoring remote snapshots.
- Users replacing a device can supply their Google account and backup recovery credentials (passphrase/recovery key per `OD-013`).

## 11. Success Criteria

1. All P0 functional and non-functional requirements pass automated and acceptance verification offline.
2. Zero cross-owner or cross-business data exposure verified by isolation test cases.
3. Modifying an employee's salary configuration does not alter any previously finalized payroll record.
4. Issuing, partially repaying, and deducting salary advances leaves zero discrepancy between advance ledger and payroll records.
5. Backup created on Device A can be verified and restored cleanly onto Device B (replacement device) with intact SQLite records and attachments.

## 12. MVP Priorities

- **P0 (Must-Have Core):** Owner/Business isolation, Employees, Attendance, Salary Config, Advances, Payroll, Income, Expenses, Cash Management, Offline SQLite persistence, Google Drive Manual Backup & Restore.
- **P1 (High-Value MVP):** Dashboard, Full Business & Consolidated Reports, Automatic Backup scheduling, App Lock & Preferences.
- **P2 (Nice-to-Have within MVP if approved):** Report export formatting enhancements (e.g., shareable PDF/CSV salary slips and summaries).
