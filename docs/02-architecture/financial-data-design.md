# Financial and Cash Data Architecture — RUVILO

**Document Status:** Proposed for Architecture Review  
**Related Requirements:** `FR-INCOME-001`–`003`, `FR-EXPENSE-001`–`003`, `FR-CASH-001`–`002`, `FR-PAYROLL-003`, `FR-ADVANCE-001`–`002`  
**Open Decision Dependencies:** `OD-005`, `OD-007`, `OD-010`, `OD-014`

---

## 1. Architectural Pattern: Hybrid Source Transactions + Unified `payment_records` Ledger

### Options Evaluated
1. **Pure Source-Table Aggregation (No Unified Ledger):** Cash Management unions `income_transactions`, `expense_transactions`, `salary_advances`, `advance_repayments`, and `cash_adjustments` on every query.
   - *Drawback:* Complex 5-way `UNION ALL` queries on every Dashboard/Cash render and harder to enforce single-posting invariants.
2. **Pure Single Ledger (All Income/Expense/Payroll Mixed in One Table):**
   - *Drawback:* Loses rich domain columns (`category_id`, `salary_payment_id`, `vendor_name`, `adjustment_type`) or creates sparse nullable tables.
3. **Recommended — Hybrid Approach (Domain Source Tables + Unified `payment_records` Channel Ledger):**
   - Domain tables (`income_transactions`, `expense_transactions`, `salary_advances`, `advance_repayments`, `cash_adjustments`) store full domain semantics and category/payroll linkages.
   - Every monetary flow affecting `Cash`, `UPI`, `Bank`, or `Card` atomically writes (in the same `BEGIN IMMEDIATE` transaction) exactly one active row in `payment_records` with `(source_type, source_id, direction, payment_method, amount_paise, transaction_date)`.

### Why Hybrid Is Optimal for RUVILO
- **Fast O(indexed) Cash & Channel Queries:** Cash Balance and daily Cash/UPI/Bank/Card summaries scan a single indexed table `payment_records(business_id, transaction_date, payment_method, status)`.
- **Structural Duplicate-Posting Prevention:** Partial unique index `UNIQUE (source_type, source_id) WHERE status = 'POSTED'` guarantees no event can post twice to Cash Management.
- **Clean Separation of Cash Movements vs. P&L Expenses:** Non-P&L cash movements (`SALARY_ADVANCE`, `ADVANCE_REPAYMENT`, `CASH_ADJUSTMENT`) appear in `payment_records` (affecting Cash/Bank balances) while remaining completely separate from `income_transactions` and `expense_transactions` (affecting Operating Surplus and Net Profit).

---

## 2. Transaction & Posting Rules (Zero Double-Counting)

| Business Event | Domain Record Created | `payment_records` Posting | P&L Impact (`Income` / `Expense`) | Cash / Channel Impact |
|---|---|---|---|---|
| **Record Income** (`FR-INCOME-001`) | `income_transactions` | `source_type='INCOME'`, `INFLOW` | **+Income** | **+Channel Balance** (`CASH`/`UPI`/`BANK`/`CARD`) |
| **Record Direct Expense** (`FR-EXPENSE-001`) | `expense_transactions` (`salary_payment_id = NULL`) | `source_type='EXPENSE'`, `OUTFLOW` | **+Expense** | **−Channel Balance** |
| **Finalize Payroll (with Advance Deduction)** (`FR-PAYROLL-002`) | `payroll_items` (`FINALIZED`) + `advance_repayments` (`PAYROLL_DEDUCTION`) | **None at finalization** *(non-cash deduction; cash already moved when advance was issued)* | **Recognized payroll cost** *(see §4)* | **0** *(until salary is paid)* |
| **Pay Salary** (`FR-PAYROLL-003`) | `salary_payments` + 1 linked `expense_transactions` (`salary_payment_id`) | `source_type='EXPENSE'` (linked to that `expense_transactions.id`), `OUTFLOW` | **Salary Expense** (`paid` or `finalized` per §4) | **−Channel Balance** (`amount_paise` paid) |
| **Issue Salary Advance** (`FR-ADVANCE-001`) | `salary_advances` | `source_type='SALARY_ADVANCE'`, `OUTFLOW` | **0** *(Employee receivable, NOT expense)* | **−Channel Balance** |
| **Manual Advance Repayment** (`FR-ADVANCE-002`) | `advance_repayments` (`MANUAL`) | `source_type='ADVANCE_REPAYMENT'`, `INFLOW` | **0** *(Receivable recovery, NOT income)* | **+Channel Balance** |
| **Opening Cash / Drawer Adjustment** (`OD-014`) | `cash_adjustments` (`CASH`) | `source_type='CASH_ADJUSTMENT'`, `INFLOW` or `OUTFLOW` | **0** *(Capital/Drawer adjustment, NOT revenue/cost)* | **±Cash Balance** |

> **Critical Duplicate-Posting Safeguard:**
> 1. `expense_transactions` enforces `UNIQUE (salary_payment_id) WHERE salary_payment_id IS NOT NULL`, preventing two expense rows for one salary payment.
> 2. Payroll-linked `expense_transactions` rows cannot be directly edited or deleted from Expense Management (`FR-EXPENSE-002`).
> 3. Payroll Advance Deduction (`PAYROLL_DEDUCTION`) never creates a `payment_records` cash inflow because net cash paid out to the employee is already reduced by `advance_deduction_paise`!

---

## 3. Payment Channel Differentiation

Every movement in `payment_records` carries an explicit enum `payment_method`:
- `CASH`: Physical cash drawer / till.
- `UPI`: Unified Payments Interface digital transfers.
- `BANK`: Direct bank transfer / NEFT / IMPS / cheque cleared.
- `CARD`: Debit/credit card terminal / POS settlements.

**Daily & Period Aggregations (`FR-CASH-001`):**
- **Cash Received:** `SUM(amount_paise)` where `payment_method = 'CASH'` and `direction = 'INFLOW'` (operational + manual repayments + cash inflows, or broken down cleanly between Operational Cash In vs Opening/Adjustments).
- **Cash Paid:** `SUM(amount_paise)` where `payment_method = 'CASH'` and `direction = 'OUTFLOW'`.
- **UPI / Bank / Card Totals:** Reported per channel (`Inflows`, `Outflows`, `Net Channel Movement`) strictly isolated from physical **Cash Balance**.

---

## 4. Exact Separation: Cash Balance vs. Operating Surplus vs. Net Profit

Per `FR-CASH-002` and `AC-CASH-002`, RUVILO enforces three distinct definitions and labels:

### 4.1 Cash Balance (Physical Liquidity on Hand)
$$\text{Cash Balance}_{\text{as of } D} = \sum_{\substack{\text{method}=\text{CASH} \\ \text{date} \le D}} \text{Inflows}_{\text{paise}} - \sum_{\substack{\text{method}=\text{CASH} \\ \text{date} \le D}} \text{Outflows}_{\text{paise}}$$
- **Includes:** Opening Cash, Owner Cash Deposits/Withdrawals (`cash_adjustments`), Cash Sales/Income, Cash Expenses, Cash Salary Payouts, Cash Salary Advances, Cash Manual Advance Repayments.
- **Excludes:** All `UPI`, `Bank`, and `Card` transactions.

### 4.2 Operating Surplus (Period Core Operating Cash-Basis / Payment-Channel Operating Result)
$$\text{Operating Surplus}_{[D_1, D_2]} = \sum_{[D_1, D_2]} \text{Active Income}_{\text{all methods}} - \sum_{[D_1, D_2]} \text{Active Operating \& Salary Payout Expenses}_{\text{all methods}}$$
- **Includes:** Income and Expense transactions across **all** payment channels (`Cash`, `UPI`, `Bank`, `Card`).
- **Excludes:** Opening Cash, Owner Deposits/Withdrawals (`cash_adjustments`), and Employee Salary Advance issuances/manual repayments (which are balance-sheet receivable transfers, not operating revenue/cost).

### 4.3 Net Profit (Period Economic Earnings)
$$\text{Net Profit}_{[D_1, D_2]} = \sum_{[D_1, D_2]} \text{Recognized Income} - \sum_{[D_1, D_2]} \left(\text{Non-Salary Operating Expenses} + \text{Recognized Payroll Cost}\right)$$

> **Assumptions Requiring Stakeholder Confirmation (No Invented Accounting/Tax Policy):**
> 1. **Cash vs. Accrual Payroll Recognition for Net Profit:** In small-business cash bookkeeping (`AC-CASH-002`), when salary is finalized and paid in the same period, `Operating Surplus` and `Net Profit` match (`Income − (Direct Expenses + Salary Expense)`). If a payroll is **finalized** in Month 1 (`gross_pay_paise`) but **paid** in Month 2 (`salary_payments`), confirm whether MVP `Net Profit` should recognize:
>    - **Option A (Cash-Paid Basis — matching `expense_transactions`):** Both Operating Surplus and Net Profit reflect paid salary expenses (plus unpaid finalized payroll liability shown separately as *Payable Salaries*), OR
>    - **Option B (Accrual Payroll Basis):** Net Profit deducts finalized `gross_pay_paise` in the payroll period (making Net Profit distinct from cash-paid Operating Surplus even before payment), while `Operating Surplus` tracks cash/digital operating inflows minus paid expenses.
> 2. **Tax / Depreciation Exclusion:** Per MVP scope (`project-scope.md`), GST/VAT, income tax provisions, and asset depreciation are explicitly **out of scope** and excluded from MVP Net Profit calculations.

---

## 5. Edit, Deletion & Reversal Integrity

- Editing an editable `income_transactions` or `expense_transactions` row (`OD-007`) updates its paired `payment_records` row inside the same SQLite transaction.
- Deleting/reversing a transaction marks `status = 'DELETED' | 'REVERSED'` (or reverses `payment_records`) rather than leaving orphaned `payment_records` rows, and cleans up orphaned attachment files only when safe.
- Any `expense_transactions` row with `salary_payment_id IS NOT NULL` is read-only in Expense Management (`FR-EXPENSE-002`).
