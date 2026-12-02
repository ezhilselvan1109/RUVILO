# Project Vision — RUVILO

**Product:** RUVILO — Offline-first Business Management Mobile Application  
**Brand Positioning:** Reliable platform to manage business operations in one place.  
**Tagline:** *YOUR BUSINESS. ONE PLACE.*

---

## 1. Product Vision

To empower small and multi-business owners to run their daily workforce, payroll, and financial operations confidently from any mobile device—even without internet connectivity—while maintaining complete ownership and control over their business records.

## 2. Product Mission

Provide a fast, dependable, offline-first mobile application using local SQLite storage and optional Google Drive backup/restore so business owners can track employees, attendance, salaries, advances, income, expenses, cash flow, and reports across multiple businesses from one unified interface.

## 3. Problem Statement

Small and multi-venture business owners (shops, restaurants, cafés, service providers, and local enterprises) frequently rely on fragmented paper registers, disconnected spreadsheets, or cloud-dependent apps that fail when connectivity drops. This creates several recurring pain points:

- **Connectivity Dependency:** Cloud-only tools become unusable in areas with weak or intermittent mobile data.
- **Multi-Business Friction:** Owners running two or more businesses struggle to keep staff, cash, and financial records separated while still viewing consolidated performance.
- **Payroll & Advance Errors:** Manual calculation of attendance, half-days, overtime, deductions, and salary advances leads to disputes and accounting mistakes.
- **Cash Blind Spots:** Mixing physical cash, UPI, bank, and card transactions without a clear daily summary blurs actual cash on hand versus total operating performance.
- **Data Loss Risk:** Paper ledgers and unbacked-up phone records are permanently lost if a device is damaged, stolen, or replaced.

## 4. Proposed Solution

**RUVILO** resolves these challenges through an offline-first React Native (TypeScript) mobile application for Android and iOS:

- **Local-First Reliability:** All core workflows read and write directly to an on-device SQLite database so every action works offline with zero network dependency.
- **Strict Multi-Owner & Multi-Business Isolation:** A single device supports multiple local owner profiles, and each owner can manage multiple isolated businesses with optional owner-level consolidated reporting.
- **Integrated Operations:** Unifies employee records, attendance, salary configuration, salary advances, payroll generation, income, expenses, payment-mode cash tracking, and reporting.
- **Resilient Google Drive Backup & Restore:** Uses Google OAuth strictly to store and restore snapshot backups (database + attachments) in the user's Google Drive, enabling safe device replacement without turning Google Drive into a live database or sync engine.

## 5. Product Objectives

1. **100% Offline Core Operations:** Guarantee that every daily operational workflow (attendance, transactions, payroll, reports) functions without internet access.
2. **Zero Cross-Business or Cross-Owner Data Leakage:** Enforce strict logical boundaries between owners and between businesses belonging to an owner.
3. **Audit-Safe Financial & Payroll History:** Preserve historical payroll snapshots, advance repayments, and transaction records against retroactive configuration changes.
4. **Clear Financial Visibility:** Separate cash balance, operating surplus, and net profit so owners make accurate cash-flow decisions.
5. **Recoverable Local Data:** Enable reliable manual and scheduled automatic snapshot backups to Google Drive and deterministic restoration onto the same or a replacement device.

## 6. Target Customers

- Small retail shop owners
- Restaurant and hotel owners
- Coffee shop and bakery owners
- Service business owners (salons, repair centers, clinics, agencies, contractors)
- Serial entrepreneurs and family business operators managing multiple independent businesses on one device

## 7. Business Value

- **Operational Continuity:** Business operations never stall due to poor internet or server outages.
- **Time Savings:** Replaces manual tallying across notebooks and spreadsheets with structured daily workflows and instant summaries.
- **Payroll Accuracy & Trust:** Eliminates miscalculated advances and attendance deductions while keeping verifiable salary slips and payment histories.
- **Data Sovereignty & Low Cost:** Owners retain local custody of their SQLite data and use their own Google Drive storage for backups without mandatory cloud subscription infrastructure.

## 8. Product Positioning

- **Category:** Offline-first Business Management Mobile App
- **Positioning Statement:** For small and multi-business owners who need dependable daily operations without relying on constant internet or complex cloud ERP systems, **RUVILO** is a mobile business management platform that keeps workforce, payroll, cash, and financial reporting in one place—powered locally by SQLite and safeguarded by Google Drive backups.

## 9. Long-Term Vision (Post-MVP Direction)

While the MVP strictly focuses on single-device offline operations and snapshot backups, future phases (subject to separate scoping and approval) may explore:

- Multi-device synchronization conflict resolution
- Role-based employee or manager companion access
- Inventory and stock management
- Tax/GST compliance reporting and e-invoicing
- Intelligent document/receipt scanning
