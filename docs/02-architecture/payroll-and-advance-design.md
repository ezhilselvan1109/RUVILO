# Payroll and Salary Advance Architecture — RUVILO

**Document Status:** Proposed for Architecture Review  
**Related Requirements:** `FR-SALARY-001`–`002`, `FR-ADVANCE-001`–`004`, `FR-PAYROLL-001`–`004`, `DR-002`  
**Open Decision Dependencies:** `OD-002`, `OD-003`, `OD-004`, `OD-005`, `OD-006`, `OD-011`, `OD-012`

---

## 1. Payroll Lifecycle Architecture

### 1.1 Payroll Item State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT : "Create Period / Employee Draft"
    DRAFT --> CALCULATED : "Run PayrollCalculator"
    CALCULATED --> CALCULATED : "Recalculate / Adjust Draft"
    CALCULATED --> FINALIZED : "Finalize Snapshot & Deduct Advances"
    DRAFT --> CANCELLED : "Discard Unfinalized Draft"
    CALCULATED --> CANCELLED : "Discard Unfinalized Draft"
    FINALIZED --> PARTIALLY_PAID : "Record Installment Payout (if OD-005=Yes)"
    FINALIZED --> FULLY_PAID : "Record Full Payout"
    PARTIALLY_PAID --> PARTIALLY_PAID : "Record Next Installment (paid < net)"
    PARTIALLY_PAID --> FULLY_PAID : "Final Installment (paid == net)"
    FINALIZED --> REVERSED : "Explicit Reversal (only if unpaid & permitted)"
    PARTIALLY_PAID --> REVERSED : "Explicit Reversal (reverses payouts & advance links)"
```

### 1.2 Valid State Transitions & Guards

| From | To | Trigger | Invariants & Atomic Side Effects |
|---|---|---|---|
| `[*]` | `DRAFT` | Owner initiates period (`OD-006`) | Verifies no non-cancelled `payroll_items` exist for `(business_id, employee_id, overlapping_period)`. |
| `DRAFT` / `CALCULATED` | `CALCULATED` | `PayrollCalculator.calculate(...)` | Reads attendance summary, effective `salary_structure_history` for the period, overtime minutes, and open advances; writes preview totals without mutating `salary_advances`. |
| `CALCULATED` | `FINALIZED` | `FinalizePayrollUseCase` | **Single `BEGIN IMMEDIATE` transaction:** freezes all `*_snapshot*` fields on `payroll_items`; sets `finalized_at_utc`; creates `advance_repayments` rows (`PAYROLL_DEDUCTION`) and decrements `salary_advances.outstanding_paise`. |
| `DRAFT` / `CALCULATED` | `CANCELLED` | Owner discards draft | Zero financial or advance mutations occurred yet. |
| `FINALIZED` | `PARTIALLY_PAID` | `PaySalaryUseCase` (`0 < paid_paise < net_payable_paise`) | Permitted only if `OD-005` approves installments. Inserts `salary_payments`, creates linked `expense_transactions` (`SALARY_PAYMENTS`), posts `payment_records` outflow. |
| `FINALIZED` / `PARTIALLY_PAID` | `FULLY_PAID` | `PaySalaryUseCase` (`total_paid == net_payable_paise`) | Same atomic payout + expense + cash posting; marks `FULLY_PAID`. |
| `FINALIZED` / `PARTIALLY_PAID` | `REVERSED` | Explicit owner reversal action *(if enabled)* | Never mutates/deletes original numbers silently: marks `REVERSED`, reverses linked `advance_repayments` (restoring `outstanding_paise`), and reverses linked `salary_payments`/`expense_transactions`/`payment_records`. |

---

## 2. How Payroll Snapshots Preserve Historical Values

Per `FR-PAYROLL-002` and `DR-002`, finalized payroll records must never change when an employee's name, role, or salary structure is edited later:

1. **Salary Revision Versioning (`salary_structure_history`):** Updating an employee's salary creates a new version row (`version_number + 1`) with a new `effective_from_date` while retaining prior versions untouched.
2. **Materialized Snapshot Columns on `payroll_items`:** At `FINALIZED` transition, `payroll_items` persists immutable copies of:
   - Employee identity at finalization (`employee_name_snapshot`, `employee_code_snapshot`)
   - Compensation configuration (`salary_type_snapshot`, `base_amount_snapshot_paise`, `allowances_snapshot_paise`, `proration_basis_snapshot`)
   - Attendance counts (`present_days`, `absent_days`, `half_days`, `paid_leave_days`, `unpaid_leave_days`, `holiday_days`, `overtime_minutes`)
   - Calculated monetary lines (`basic_earned_paise`, `overtime_pay_paise`, `gross_pay_paise`, `unpaid_deduction_paise`, `standard_deduction_paise`, `manual_adjustment_paise`, `advance_deduction_paise`, `net_payable_paise`)
3. **Read Path Discipline:** Salary Slips (`FR-PAYROLL-004`) and Salary Reports (`FR-REPORT-002`) read **exclusively** from `payroll_items` snapshot columns—never re-joining `salary_structures` to recompute historical periods.

---

## 3. Salary Advance Lifecycle Architecture

### 3.1 Advance State Machine

```mermaid
stateDiagram-v2
    [*] --> CREATED : "Issue Advance (outstanding == advance_amount)"
    CREATED --> PARTIALLY_REPAID : "Manual Repayment or Payroll Deduction (0 < outstanding < amount)"
    CREATED --> FULLY_REPAID : "Full Repayment or Payroll Deduction (outstanding == 0)"
    PARTIALLY_REPAID --> PARTIALLY_REPAID : "Partial Repayment (0 < outstanding)"
    PARTIALLY_REPAID --> FULLY_REPAID : "Final Repayment (outstanding == 0)"
    CREATED --> CANCELLED : "Cancel Before Any Repayment (reverses cash outflow)"
    PARTIALLY_REPAID --> REVERSED : "Explicit Administrative Reversal"
```

### 3.2 Advance Issuance, Repayment & Duplicate Deduction Prevention

1. **Issuance (`IssueAdvanceUseCase`):**
   - Checks `OD-004` policy (allow multiple open advances vs single open advance).
   - Inside one atomic transaction: inserts `salary_advances` (`outstanding_paise = advance_amount_paise`, `status = 'CREATED'`) and inserts `payment_records` (`source_type = 'SALARY_ADVANCE'`, `direction = 'OUTFLOW'`, matching `payment_method`).
   - **Important:** Issuing an advance is **NOT** posted as an `expense_transactions` row—it is an employee receivable affecting **Cash/Channel Balance**, not P&L Operating Expenses (preventing double-counting when salary is earned/deducted).
2. **Manual Repayments (`RecordManualRepaymentUseCase`):**
   - Validates `0 < amount_paise <= advance.outstanding_paise`.
   - Atomically inserts `advance_repayments` (`repayment_source = 'MANUAL'`, `payroll_item_id = NULL`), updates `repaid_amount_paise` and `outstanding_paise`, transitions status to `PARTIALLY_REPAID` or `FULLY_REPAID`, and posts `payment_records` (`INFLOW`).
3. **Payroll Deductions & Duplicate Recovery Prevention (`FinalizePayrollUseCase`):**
   - During `CALCULATED` preview, draft stores requested `advance_deduction_paise` only as a proposed number; `salary_advances` is **not** modified until `FINALIZED`.
   - At `FINALIZED`, for each allocated advance:
     - Database enforces partial unique index `UNIQUE (payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED'`.
     - Domain re-checks `requested_deduction <= current_outstanding_paise` inside the `BEGIN IMMEDIATE` transaction (preventing race/stale-draft over-deduction if a manual repayment occurred while the draft was open!).
     - Inserts `advance_repayments` (`PAYROLL_DEDUCTION`) and decrements `outstanding_paise`.
   - **Result:** Re-opening, retrying, or viewing a finalized payroll can never trigger a second deduction.
4. **Outstanding Balance Invariant:**
   - Enforced on every mutation and verified in integration tests:
     `outstanding_paise === advance_amount_paise - SUM(APPLIED advance_repayments.amount_paise)`.

---

## 4. Open-Decision Dependencies in Calculation Engine

| Rule | Pluggable Strategy / Policy Hook | Blocked Until Approved? |
|---|---|---|
| `OD-002` (Post-payroll attendance edit) | `AttendanceLockPolicy`: queries `payroll_items` (`FINALIZED`/`PARTIALLY_PAID`/`FULLY_PAID`) overlapping `attendance_date`. | **Yes** |
| `OD-003` (Monthly/Fixed unpaid absence proration) | `ProrationStrategy`: `CALENDAR_DAYS` vs `FIXED_30` vs `CUSTOM_DAYS` vs `NONE` (Fixed). | **Yes** |
| `OD-004` (Multiple concurrent advances) | `AdvanceIssuancePolicy`: `ALLOW_MULTIPLE` vs `SINGLE_ACTIVE_ONLY`. | Configurable |
| `OD-005` (Installment payouts) | `SalaryPaymentPolicy`: `ALLOW_INSTALLMENTS` vs `FULL_PAYMENT_ONLY`. | **Yes** |
| `OD-011` (Half-day ratio & OT rate) | `CompensationFormulaConfig`: `half_day_ratio_bps` + `overtime_rate_type` (`FIXED_HOURLY`/`MULTIPLIER`/`MANUAL`). | **Yes** |
| `OD-012` (Leave & Holiday paid status) | `AttendancePayWeightResolver`: uses `attendance.is_paid` + business default for `HOLIDAY` & `LEAVE`. | **Yes** |
