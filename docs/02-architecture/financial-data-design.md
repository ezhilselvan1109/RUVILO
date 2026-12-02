# Financial and Cash Data Architecture — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — `FIN-REC-001` Option A, `ADR-009`, `OD-005`, `OD-007`, `OD-014`, `ARCH-FIX-001`)  
**Related Requirements:** `FR-INCOME-001`–`003`, `FR-EXPENSE-001`–`003`, `FR-CASH-001`–`002`, `FR-PAYROLL-003`, `FR-ADVANCE-001`–`002`

---

## 1. Architectural Pattern: Hybrid Source Transactions + Unified `payment_records` Ledger (`ADR-009`)

- Domain tables (`income_transactions`, `expense_transactions`, `salary_advances`, `advance_repayments`, `cash_adjustments`) preserve full domain semantics, categories, attachments, and payroll/period links.
- Every active monetary movement affecting `CASH`, `UPI`, `BANK`, or `CARD` atomically writes (inside the same `BEGIN IMMEDIATE` transaction) **at most one active row** in `payment_records` enforced by `UNIQUE (source_type, source_id) WHERE status = 'POSTED'`.

---

## 2. Transaction & Posting Rules (Zero Double-Counting)

| Business Event | Domain Record Created | `payment_records` Posting | P&L Impact | Cash / Channel Impact |
|---|---|---|---|---|
| **Record Income** (`FR-INCOME-001`) | `income_transactions` | `source_type='INCOME'`, `INFLOW` | **+Income** | **+Channel Balance** (`CASH`/`UPI`/`BANK`/`CARD`) |
| **Record Direct Expense** (`FR-EXPENSE-001`) | `expense_transactions` (`salary_payment_id = NULL`) | `source_type='EXPENSE'`, `OUTFLOW` | **+Non-Salary Expense** | **−Channel Balance** |
| **Finalize Payroll (with Advance Deduction)** (`FR-PAYROLL-002`) | `payroll_items` (`FINALIZED`) + `advance_repayments` (`PAYROLL_DEDUCTION`) | **0** *(non-cash deduction; cash moved when advance was issued)* | **0 on Cash-Basis Net Profit**; increases **Payable Salaries** | **0** *(until salary is paid)* |
| **Pay Salary (Full or Installment)** (`FR-PAYROLL-003`, `OD-005`) | `salary_payments` + 1 linked `expense_transactions` (`salary_payment_id`) | `source_type='EXPENSE'` (linked to that expense ID), `OUTFLOW` | **+Paid Salary Expense** *(reduces Payable Salaries)* | **−Channel Balance** (`amount_paise` paid) |
| **Issue Salary Advance** (`FR-ADVANCE-001`) | `salary_advances` | `source_type='SALARY_ADVANCE'`, `OUTFLOW` | **0** *(Employee receivable, NEVER expense)* | **−Channel Balance** |
| **Manual Advance Repayment** (`FR-ADVANCE-002`) | `advance_repayments` (`MANUAL`) | `source_type='ADVANCE_REPAYMENT'`, `INFLOW` | **0** *(Receivable recovery, NEVER income)* | **+Channel Balance** |
| **Opening Cash / Drawer Adjustment** (`OD-014`, `ARCH-FIX-001` §F) | `cash_adjustments` (`CHECK (payment_method = 'CASH')`) | `source_type='CASH_ADJUSTMENT'`, `CASH` `INFLOW`/`OUTFLOW` | **0** *(Never income or expense)* | **±Physical Cash Balance** |

> **Duplicate-Posting Safeguards (`ARCH-FIX-001` §D):**
> 1. `expense_transactions` enforces `UNIQUE (salary_payment_id) WHERE salary_payment_id IS NOT NULL AND status = 'ACTIVE'`, guaranteeing one active expense per salary payout while allowing replacement if a payout is reversed.
> 2. Payroll-linked `expense_transactions` rows cannot be edited or deleted directly in Expense Management (`FR-EXPENSE-002`).
> 3. Payroll Advance Deductions (`PAYROLL_DEDUCTION`) never post to `payment_records` or `expense_transactions`.

---

## 3. Payment Channel Differentiation & `CASH`-Only Adjustments

Every row in `payment_records` carries `payment_method IN ('CASH', 'UPI', 'BANK', 'CARD')`.
- Physical **Cash Balance** aggregates exclusively `payment_method = 'CASH'` flows.
- `cash_adjustments` enforces `CHECK (payment_method = 'CASH')` directly in SQLite (`ARCH-FIX-001` §F) so opening cash, owner till deposits, and owner cash withdrawals affect **Cash Balance** only and never pollute P&L income/expenses.

---

## 4. Approved Financial Recognition Policy (`FIN-REC-001` — Option A)

**Owner-Approved Policy (`2026-12-02`):** **Option A — Cash-Paid Payroll Basis for MVP Net Profit**, explicitly labeled in the UI and Reports as a **cash-basis management metric**, not a complete accrual accounting or tax statement.

### 4.1 Four Distinct Required Metrics

1. **Cash Balance (Physical Drawer Liquidity as of Date $D$):**
   $$\text{Cash Balance}_{\le D} = \sum_{\substack{\text{method}=\text{CASH} \\ \text{date} \le D}} \text{Inflows}_{\text{paise}} - \sum_{\substack{\text{method}=\text{CASH} \\ \text{date} \le D}} \text{Outflows}_{\text{paise}}$$
   *(Includes Opening Cash, Cash Adjustments, Cash Income, Cash Expenses, Cash Salary Payouts, Cash Advances, Cash Repayments. Excludes UPI/Bank/Card.)*

2. **Operating Surplus (Period Cash/Payment Operating Flow $[D_1, D_2]$):**
   $$\text{Operating Surplus}_{[D_1, D_2]} = \text{Total Active Income}_{[D_1, D_2]} - \text{Total Active Operating \& Paid Salary Expenses}_{[D_1, D_2]}$$
   *(Includes `Cash`, `UPI`, `Bank`, `Card` income and expenses; excludes Opening Cash, `cash_adjustments`, and `salary_advances` / `advance_repayments`.)*

3. **Cash-Basis Net Profit (Cash-Basis Management Metric $[D_1, D_2]$):**
   $$\text{Cash-Basis Net Profit}_{[D_1, D_2]} = \text{Total Active Income}_{[D_1, D_2]} - \text{Non-Salary Operating Expenses}_{[D_1, D_2]} - \text{Paid Salary Expenses}_{[D_1, D_2]}$$
   *(Under approved `FIN-REC-001` Option A, excludes unpaid finalized payroll, advances, advance repayments, opening cash, and non-P&L cash adjustments, and never double-counts salary payments.)*

4. **Payable Salaries (Unpaid Finalized Payroll Liability Snapshot):**
   $$\text{Payable Salaries}_{\text{as of } D} = \sum_{\substack{\text{status} \in \{\text{FINALIZED}, \text{PARTIALLY\_PAID}\} \\ \text{period\_end} \le D}} (\text{net\_payable\_paise} - \text{paid\_paise})$$

### 4.2 Illustrative Multi-Month Example (Payroll Finalized in Month 1, Paid in Month 2)

Assume Business A starts with `₹0` Cash Balance, has no advances, and performs the following:
- **Month 1 (January 2027):**
  - Income: `₹50,000` (`UPI`)
  - Direct Rent Expense: `₹10,000` (`Bank`)
  - Jan 31: Payroll finalized for Staff A with `Net Payable = ₹15,000` (`status = 'FINALIZED'`, `paid_paise = 0`).
  - **January Results:**
    - `Cash Balance`: **`₹0`** (all transactions UPI/Bank)
    - `Operating Surplus`: `₹50,000 − ₹10,000` = **`₹40,000`**
    - `Cash-Basis Net Profit`: `₹50,000 − ₹10,000 − ₹0` = **`₹40,000`**
    - `Payable Salaries` *(reported separately)*: **`₹15,000`**
- **Month 2 (February 2027):**
  - Income: `₹45,000` (`Cash`)
  - Direct Electricity Expense: `₹3,000` (`Cash`)
  - Feb 05: Owner pays Jan Payroll installment 1 = `₹10,000` (`Bank`) and Feb 10 installment 2 = `₹5,000` (`Cash`).
  - **February Results:**
    - `Cash Balance`: `₹0 + ₹45,000 − ₹3,000 − ₹5,000` = **`₹37,000`**
    - `Operating Surplus`: `₹45,000 − (₹3,000 + ₹15,000)` = **`₹27,000`**
    - `Cash-Basis Net Profit`: `₹45,000 − ₹3,000 − ₹15,000` = **`₹27,000`** *(paid salary recognized cleanly once on payout dates without double-counting)*
    - `Payable Salaries`: `₹15,000 − ₹15,000` = **`₹0`**

---

## 5. Controlled Month Closing & Reversal Audit (`OD-007` Option B, `ARCH-FIX-001` §E)

- **Explicit Month Closing (`closed_periods`):** Viewing or exporting any report never closes a period. Only an explicit owner **Close Month** action inserts/updates `closed_periods(business_id, period_month, status = 'CLOSED')`.
- **Closed-Period Protection:** Direct edits/deletions of `income_transactions`, `expense_transactions`, or `cash_adjustments` inside a `CLOSED` month are blocked. Corrections require either:
  1. **Controlled Reversal + Replacement:** Atomically mark original row & `payment_records` as `REVERSED` (populating `reversed_at_utc`, `reversal_reason`), and insert replacement entry linking `reverses_id = <original_id>` (in an open adjustment date or logged period reopen), OR
  2. **Logged Period Reopen:** Owner records reason in `period_unlock_logs`, corrects entry atomically, and re-closes the month.
