# RUVILO Structural Wireframes (`28` MVP Screens — Step 10)

**Document Version:** `1.0.0` (`2026-12-03`)  
**Phase / Step:** Phase 3 — Step 10 (`COMPLETED` pending Phase 3 Owner Gate)  
**Target Viewport:** Android `360×780 dp` compact phone baseline (`OPPO A16`) scaling cleanly to `412×915 dp`

---

## 1. Onboarding, Lock & Multi-Tenant Context Switchers (`SCR-01` – `SCR-06`, `SCR-08`)

```text
+----------------------------------+    +----------------------------------+    +----------------------------------+
| SCR-01: WELCOME                  |    | SCR-02: FIRST WORKSPACE SETUP    |    | SCR-03: APP LOCK (OD-009)        |
+----------------------------------+    +----------------------------------+    +----------------------------------+
|  [Shield Emblem]  RUVILO         |    | Step 1 of 2: Owner & Business    |    |        [Lock Icon]               |
|  YOUR BUSINESS. ONE PLACE.       |    |                                  |    |  RUVILO Locked                   |
|                                  |    | OWNER PROFILE                    |    |  Owner: Arjun Traders            |
|  * 100% Offline SQLCipher DB     |    | Display Name *  [Arjun Sharma  ] |    |                                  |
|  * Multi-Owner & Multi-Business  |    | Phone (opt)     [+91 98...     ] |    |     [ * ] [ * ] [ * ] [ _ ]      |
|  * Staff, Payroll & Cash Ledger  |    | [ ] Enable Optional App PIN      |    |                                  |
|  * Encrypted Drive Backup        |    |                                  |    |   [1]      [2]      [3]          |
|                                  |    | FIRST BUSINESS                   |    |   [4]      [5]      [6]          |
|                                  |    | Business Name * [Arjun Mart    ] |    |   [7]      [8]      [9]          |
|  [ + Create New Workspace  ]     |    | Business Type * [Retail Shop  v] |    |   [Bio]    [0]      [Del]        |
|  [ Restore Drive Backup    ]     |    | Currency        [INR (₹)      v] |    |                                  |
|                                  |    |                                  |    | Switch Owner? -> Opens SCR-04    |
|  Privacy: Zero cloud servers.    |    | [   Create Encrypted Workspace ] |    |                                  |
+----------------------------------+    +----------------------------------+    +----------------------------------+

+----------------------------------+    +----------------------------------+    +----------------------------------+
| SCR-04: OWNER SWITCHER (Sheet)   |    | SCR-05: OWNER PROFILE FORM       |    | SCR-06: BUSINESS SWITCHER (Sheet)|
+----------------------------------+    +----------------------------------+    +----------------------------------+
| Switch Local Owner         [X]   |    | <- Owner Profile                 |    | Switch Business (Arjun Sharma)[X]|
|----------------------------------|    |                                  |    |----------------------------------|
| (*) Arjun Sharma      2 Biz      |    | Owner Display Name *             |    | (*) Arjun Mart        INR  Active|
|     Active Owner                 |    | [ Arjun Sharma                 ] |    |     Cash Balance: ₹42,850.00     |
| ( ) Meera Krishnan    1 Biz      |    | Phone (Optional)                 |    | ( ) Arjun Logistics   INR  Active|
|     [Lock Icon] PIN Protected    |    | [ +91 98765 43210              ] |    |     Cash Balance: ₹18,120.00     |
|                                  |    | Email (Optional)                 |    |                                  |
| [ + Add New Owner Profile  ]     |    | [ arjun@example.com            ] |    | [ ] Show Archived (1)            |
|----------------------------------|    |                                  |    |----------------------------------|
| Data strictly isolated per owner.|    | [ Cancel ]       [ Save Owner ]  |    | [ + Create New Business ]        |
+----------------------------------+    +----------------------------------+    +----------------------------------+
```

- **`SCR-08` (Create / Edit / Archive Business):** Stacked form (`Name`, `Type`, `Currency [locked/warned after transactions]`, `Phone`, `Address`) + Danger Card checking child counts (`OD-001`): shows **"Archive Business (Recommended — Preserves 142 Records)"**; shows **"Delete Empty Business"** only when zero employees/transactions exist.

---

## 2. Dashboard Command Centre (`SCR-07`)

```text
+------------------------------------------+
| [Arjun Sharma] v  |  [Arjun Mart (INR)] v|  <- Persistent ContextHeader (NFR-USABILITY-001)
| [*] Offline Ready · Encrypted SQLCipher  |
+------------------------------------------+
| PHYSICAL CASH BALANCE         [?] Info   |  <- Prominent Emerald Hero Card
| ₹ 42,850.00                              |
| UPI ₹31,200 · Bank ₹58,400 · Card ₹9,100 |
+------------------------------------------+
| +---------+ +---------+ +--------------+ |
| | Income  | |Paid Exp.| |Cash-Basis    | |  <- FIN-REC-001 Option A explicit separation!
| | ₹1,42k  | | ₹78.4k  | |Net Profit    | |     (Sub-label: "Op. Surplus: +₹63,600 · Cash-basis")
| |         | |         | |+₹63,600.00   | |
| +---------+ +---------+ +--------------+ |
|                                          |
| WORKFORCE & PAYABLE LIABILITY            |
| [Att: 11/14] [Payable Sal: ₹54.5k][Adv ₹8.5k] <- Payable Salaries explicitly isolated
|                                          |
| QUICK ACTIONS                            |
| [+Income] [+Expense] [Attendance] [Cash] |  <- >=48dp touch targets
|                                          |
| RECENT ACTIVITY                    All > |
| + Daily Counter Sales   Cash  +₹12,400   |
| - Shop Electricity Bill UPI   -₹ 2,180   |
| - Advance: Ramesh K.    Cash  -₹ 3,000   |
+------------------------------------------+
| [Home] [Money] [Team] [Reports] [More]   |  <- Canonical 5 Bottom Tabs
+------------------------------------------+
```

---

## 3. Team: Employees, Attendance, Salary, Advances & Payroll (`SCR-09` – `SCR-16`)

```text
+----------------------------------+    +----------------------------------+    +----------------------------------+
| SCR-09: TEAM DIRECTORY           |    | SCR-11: DAILY & BULK ATTENDANCE  |    | SCR-12: SALARY STRUCTURE         |
+----------------------------------+    +----------------------------------+    +----------------------------------+
| ContextHeader: Arjun Mart (INR)  |    | <- Attendance   [03 Dec 2026 v]  |    | <- Salary: Ramesh Kumar (EMP01)|
| [Search name or code...]         |    | [Mark All Present] [Filter All v]|    | Type: [Monthly|Daily|Hourly|Fixed|
| [Active (14)] [Inactive (2)]     |    |----------------------------------|    | Base Amount (₹)  [ 18000.00    ] |
| Shortcuts: [Attendance][Payroll] |    | Note: Aug'26 is FINALIZED ->     |    | Allowances (₹)   [  2000.00    ] |
|----------------------------------|    | Edits log correction + adj (OD02)|    | Std Deduction(₹) [   500.00    ] |
| EMP01 Ramesh Kumar   Monthly     |    |----------------------------------|    | Half-Day Ratio   [50% (5000bps)] |
|   Present today · Adv: ₹3,000    |    | EMP01 Ramesh Kumar               |    | Overtime Rule    [1.5xHourly v]|
| EMP02 Kavitha Devi   Daily       |    |  [P] [A] [H] [L] [Hol]  OT:[ 0m] |    | Proration Basis  [Calendar Days] |
|   Half-day · Present             |    | EMP02 Kavitha Devi               |    | Effective From   [ 01 Dec 2026 ] |
|----------------------------------|    |  [P] [A] [H] [L] [Hol]  OT:[60m]|    | [Save New Version (v2)]          |
|                [ + Add Employee ]|    | [L] Leave Paid? (x)Paid ( )Unpaid|    | History: v1 (01 Jan - 30 Nov '26)|
+----------------------------------+    +----------------------------------+    +----------------------------------+

+----------------------------------+    +----------------------------------+    +----------------------------------+
| SCR-13: SALARY ADVANCES (OD-004) |    | SCR-14 & SCR-15: PAYROLL RUN     |    | SCR-16: SALARY SLIP (Read-Only)  |
+----------------------------------+    +----------------------------------+    +----------------------------------+
| <- Advances: Ramesh Kumar        |    | <- Payroll: Nov 2026 [CALCULATED]|    | <- Salary Slip  [Share PDF]      |
| Total Outstanding: ₹ 3,000.00    |    | 14 Staff · Net Pay: ₹ 2,14,500   |    | Arjun Mart · Nov 2026 FINALIZED  |
|----------------------------------|    |----------------------------------|    |----------------------------------|
| #2 Adv 01 Dec (Cash)  ₹2,000     |    | EMP01 Ramesh Kumar  Net: ₹15,850 |    | Ramesh Kumar (EMP01) · Monthly   |
|    Repaid: ₹0 | Open · ₹2,000    |    |  Gross ₹20,000 - Abs ₹667        |    | Att: 26P 1H 1PaidL 2A · OT 90m   |
|    [ Record Manual Repayment ]   |    |  + OD-002 Adj ₹0 - Adv ₹3,000    |    |----------------------------------|
| #1 Adv 12 Nov (UPI)   ₹4,000     |    |  - Std Ded ₹483                  |    | Basic + Allow    :   ₹20,000.00  |
|    Partially Repaid | Open ₹1,000|    |  Paid ₹10k | Partially Paid ₹5.85k|    | Overtime Pay     :     ₹ 450.00  |
|----------------------------------|    |----------------------------------|    | Gross Earned     :   ₹20,450.00  |
| [ + Issue New Salary Advance ]   |    | [ Finalize Payroll (Immutable) ] |    | Less Unpaid/Std  :  -₹ 1,600.00  |
|                                  |    |  Finalized · Immutable Snapshot  |    | Less Adv Deducted:  -₹ 3,000.00  |
|                                  |    |  Payable Salary Balance: ₹5,850  |    | NET PAYABLE      :   ₹15,850.00  |
+----------------------------------+    +----------------------------------+    +----------------------------------+
```

- **`SCR-10` (Employee Profile Hub):** Top profile header (`EMP01`, role, joining date, `Active`/`Inactive` pill) + quick tabs/cards (`Edit Info`, `Salary Config -> SCR-12`, `Attendance Log -> SCR-11`, `Advances -> SCR-13`, `Payslips -> SCR-16`) + `Deactivate Employee` button.

---

## 4. Money: Cash Drawer, Transactions, Month Close & Reports (`SCR-17` – `SCR-23`)

```text
+----------------------------------+    +----------------------------------+    +----------------------------------+
| SCR-17: MONEY OVERVIEW           |    | SCR-18 & SCR-19: TRANSACTIONS    |    | SCR-20: CASH DRAWER ADJUSTMENTS  |
+----------------------------------+    +----------------------------------+    +----------------------------------+
| ContextHeader: Arjun Mart (INR)  |    | <- Add Income / Expense          |    | <- Cash Adjustments (CASH ONLY)  |
| PHYSICAL CASH BALANCE            |    | Type: ( Income ) | (* Expense )  |    | Excluded from Operating Surplus  |
| ₹ 42,850.00  [Adjust Drawer ->20]|    | Amount (₹) *   [ 1450.00       ] |    | & Cash-Basis Net Profit.         |
|----------------------------------|    | Category *     [ Electricity   v ] |    | (Opening) (Deposit) (Withdrawal) |
| CHANNELS SUMMARY (This Month)    |    | Method * [Cash][UPI][Bank][Card] |    | (Drawer Correction)              |
| Cash: +₹18k  UPI: +₹31.2k        |    | Date *   [ 03 Dec 2026 ]         |    | Direction: (+)Inflow (-)Outflow  |
| Bank: +₹58.4k Card: +₹9.1k       |    | Vendor/Notes   [ BESCOM Bill   ] |    | Amount (₹) *  [ 10000.00       ] |
|----------------------------------|    | Receipt: [+ Attach Photo / PDF ] |    | Notes         [ Morning float  ] |
| FIN-REC-001 METRIC SEPARATION    |    |----------------------------------|    |----------------------------------|
| Operating Surplus   : +₹63,600   |    | Closed Period Check (OD-007):    |    | [ Save Cash Drawer Movement ]    |
| Cash-Basis Net Profit:+₹63,600   |    | Nov 2026 Closed · Reversal Need  |    |----------------------------------|
| Payable Salaries    :  ₹54,500   |    |----------------------------------|    | Ledger History (Cash Only):      |
| *(Cash-basis metric, not accrual)|    | [Home][Money][Team][Reports][More|    | + Opening Balance   ₹15,000      |
| [Month Close Control     ->SCR21]|    | SCR-19 Detail: Edit/Delete OR    |    | + Opening Balance   ₹15,000      |
+----------------------------------+    | Create Reversal (Closed Period)  |    | - Owner Withdrawal -₹ 5,000      |
                                        +----------------------------------+    +----------------------------------+

+----------------------------------+    +----------------------------------+    +----------------------------------+
| SCR-21: CLOSED MONTHS (OD-007)   |    | SCR-22: BUSINESS REPORTS         |    | SCR-23: CONSOLIDATED REPORTS     |
+----------------------------------+    +----------------------------------+    +----------------------------------+
| <- Month Closing Governance      |    | ContextHeader: Arjun Mart (INR)  |    | Owner Consolidated (Arjun Sharma)|
| Tip: Viewing reports never locks.|    | [Income][Expense][CashFlow][Team]|    | Strictly Own Businesses Only     |
|----------------------------------|    | Period: [ Nov 2026 v ] [PDF/CSV] |    |----------------------------------|
| 2026-11  [Closed]  Closed 01 Dec |    |----------------------------------|    | CURRENCY GROUP: INR (₹)          |
|          [ Controlled Unlock ]   |    | Cash-Basis Net Profit:+₹63,600.00|    | Cash-Basis Net Profit:+₹84,200.00|
|          (Requires audit reason) |    | Operating Surplus    :+₹63,600.00|    | Combined INR Cash    : ₹60,970.00|
| 2026-12  [Open]                  |    | Payable Salaries     : ₹54,500.00|    | Payable Salaries     : ₹54,500.00|
|          [ Close Month 2026-12 ] |    | Ending Cash Balance  : ₹42,850.00|    |  - Arjun Mart (Active)   +₹63,600|
+----------------------------------+    | [Category Breakdown Bar Chart]   |    |  - Arjun Logistics(Actv) +₹20,600|
                                        | Top Paid Exp: Salary, Rent, Elec |    |  - Old Kiosk (Archived)        ₹0|
                                        | * Cash-basis management metric   |    | CURRENCY GROUP: USD ($) (Zero Mix|
                                        | [Home][Money][Team][Reports][More|    | Export Consolidated PDF / CSV    |
                                        +----------------------------------+    | [Home][Money][Team][Reports][More|
                                                                                +----------------------------------+
```

---

## 5. Google Drive Backup, Restore, Credentials, Settings & Crash Recovery (`SCR-24` – `SCR-28`)

```text
+----------------------------------+    +----------------------------------+    +----------------------------------+
| SCR-24: GOOGLE DRIVE BACKUP      |    | SCR-25: RESTORE WIZARD (OD-008)  |    | SCR-26: RECOVERY CREDENTIALS     |
+----------------------------------+    +----------------------------------+    +----------------------------------+
| Google Account (drive.appdata)   |    | Step 2/3: Safety & Passphrase    |    | Recovery Passphrase (PBKDF2 600k)|
| [G] arjun@gmail.com   Connected  |    | Snapshot: 02 Dec 2026 21:14 (4MB)|    | [ ********************** ]       |
| Scope: App Data Folder Only      |    |----------------------------------|    | Strength: Strong (12+ chars)     |
|----------------------------------|    | [!] LOCAL DATA IS NEWER WARNING  |    |                                  |
| [   Create Encrypted Backup Now ]|    | Snapshot older than local edits! |    | OPTIONAL RECOVERY KEY (OD-013)   |
| Progress: Snapshot -> AES-256-GCM|    | Local safety backup created first|    | [x] Enable 256-bit Recovery Key  |
|----------------------------------|    | before overwriting active data.  |    | Key: XXXX-XXXX-XXXX-XXXX-...     |
| Auto Backup (Best-Effort):       |    |----------------------------------|    | [Copy Key]  [Print/Save Card]    |
| [x] Daily   [x] Wi-Fi Only       |    | Unlock With: (o)Passphrase ( )Key|    |----------------------------------|
| Last Run: Today 09:00 SUCCEEDED  |    | [ Enter Recovery Passphrase    ] |    | [!] Zero Escrow: Losing both     |
| History: 02 Dec (4.2MB) Verify OK|    | [ Verify, Safety Copy & Restore ]|    | phone & keys = permanent loss.   |
+----------------------------------+    +----------------------------------+    +----------------------------------+

+----------------------------------+    +----------------------------------+
| SCR-27: SECURITY & SETTINGS      |    | SCR-28: RESTORE DIAGNOSTIC GATE  |
+----------------------------------+    +----------------------------------+
| <- Settings & Security           |    | [!] Recovery Mode Activated      |
| Security                         |    | Interrupted restore / DB error   |
| * App Lock PIN (OD-009)  [ On  ] |    |----------------------------------|
| * Biometric Unlock       [ On  ] |    | Status: Rollback Pending         |
| * Screen Privacy Secure  [ On  ] |    | Safety Copy Preserved: Intact    |
| * Recovery Credentials   [SCR-26]|    | Detail: ENOSPC / Free storage low|
| Appearance & Data                |    |                                  |
| * Theme: Dark Ledger / Daylight  |    | [ Retry Safety Rollback ]        |
| * Categories (Income / Expense)  |    | [ Restore from Google Drive ]    |
| Danger Zone: [Reset Local Data]  |    | [ Export Redacted Diagnostics ]  |
+----------------------------------+    +----------------------------------+
```
