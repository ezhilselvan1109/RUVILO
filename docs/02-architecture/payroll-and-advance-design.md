# Payroll and Salary Advance Architecture — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — Aligned with `OD-002`, `OD-003`, `OD-004`, `OD-005`, `OD-006`, `OD-011`, `OD-012`, `ADR-008`, `ARCH-FIX-001`)  
**Related Requirements:** `FR-SALARY-001`–`002`, `FR-ADVANCE-001`–`004`, `FR-PAYROLL-001`–`004`, `DR-002`

---

## 1. Payroll Lifecycle Architecture

### 1.1 Payroll Item State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT : "Manual Period Creation (OD-006)"
    DRAFT --> CALCULATED : "Run PayrollCalculator"
    CALCULATED --> CALCULATED : "Recalculate / Adjust Draft"
    CALCULATED --> FINALIZED : "Freeze Snapshot, Apply Adjustments & Deduct Advances"
    DRAFT --> CANCELLED : "Discard Unfinalized Draft"
    CALCULATED --> CANCELLED : "Discard Unfinalized Draft"
    FINALIZED --> PARTIALLY_PAID : "Record Installment Payout (OD-005)"
    FINALIZED --> FULLY_PAID : "Record Full Payout"
    PARTIALLY_PAID --> PARTIALLY_PAID : "Record Next Installment (paid < net)"
    PARTIALLY_PAID --> FULLY_PAID : "Final Installment (paid == net)"
    FINALIZED --> REVERSED : "Controlled Administrative Reversal"
    PARTIALLY_PAID --> REVERSED : "Controlled Reversal (reverses payouts & advance links)"
```

### 1.2 Valid State Transitions & Guards

| From | To | Trigger | Invariants & Atomic Side Effects |
|---|---|---|---|
| `[*]` | `DRAFT` | Owner initiates period (`OD-006` Option A) | Verifies no non-cancelled `payroll_items` exist for `(business_id, employee_id, overlapping_period)`. |
| `DRAFT` / `CALCULATED` | `CALCULATED` | `PayrollCalculator.calculate(...)` | Reads attendance summary, effective `salary_structure_history`, pending `payroll_adjustments` (`OD-002`), and open advances (`OD-004`); writes preview totals without mutating `salary_advances`. |
| `CALCULATED` | `FINALIZED` | `FinalizePayrollUseCase` | **Single `BEGIN IMMEDIATE` transaction:** freezes all `*_snapshot*` fields on `payroll_items`; sets `finalized_at_utc`; marks included `payroll_adjustments` as `APPLIED`; creates `advance_repayments` rows (`PAYROLL_DEDUCTION`) and decrements `salary_advances.outstanding_paise`. |
| `DRAFT` / `CALCULATED` | `CANCELLED` | Owner discards draft | Zero financial or advance mutations occurred yet. |
| `FINALIZED` | `PARTIALLY_PAID` | `PaySalaryUseCase` (`0 < paid_paise < net_payable_paise`) | Permitted per `OD-005` Option A. Inserts `salary_payments`, creates linked `expense_transactions` (`SALARY_PAYMENTS`), posts `payment_records` outflow. |
| `FINALIZED` / `PARTIALLY_PAID` | `FULLY_PAID` | `PaySalaryUseCase` (`total_paid == net_payable_paise`) | Same atomic payout + expense + cash posting; marks `FULLY_PAID`. |
| `FINALIZED` / `PARTIALLY_PAID` | `REVERSED` | Explicit owner reversal action | Never mutates/deletes original calculated figures: marks `REVERSED` with `reversed_at_utc`/`reversal_reason`, reverses linked `advance_repayments` (restoring `outstanding_paise`), and reverses linked `salary_payments`/`expense_transactions`/`payment_records`. |

---

## 2. Payroll Snapshot Completeness & Database Immutability (`ARCH-FIX-001` §B–C)

Per `FR-PAYROLL-002`, `DR-002`, and `ADR-008`, finalized payroll records never change when an employee's profile or salary configuration changes later:

1. **Salary Revision Versioning (`salary_structure_history`):** Updating salary creates a new version row (`version_number + 1`) while retaining prior versions untouched.
2. **Materialized Snapshot Columns on `payroll_items`:** At `FINALIZED` transition, `payroll_items` freezes:
   - Employee identity: `employee_name_snapshot`, `employee_code_snapshot`
   - Full salary structure snapshot (`ARCH-FIX-001` §B): `salary_type_snapshot`, `base_amount_snapshot_paise`, `allowances_snapshot_paise`, `standard_deductions_snapshot_paise`, `half_day_ratio_bps_snapshot`, `overtime_rate_type_snapshot`, `overtime_rate_value_snapshot`, `proration_basis_snapshot`
   - Attendance snapshot: `present_days`, `absent_days`, `half_days`, `paid_leave_days`, `unpaid_leave_days`, `holiday_days`, `overtime_minutes`
   - Monetary breakdown: `basic_earned_paise`, `overtime_pay_paise`, `gross_pay_paise`, `unpaid_deduction_paise`, `standard_deduction_paise`, `controlled_adjustment_paise`, `manual_adjustment_paise`, `advance_deduction_paise`, `net_payable_paise`
3. **Database-Level `BEFORE UPDATE` Protection (`ARCH-FIX-001` §C):**
   - SQLite `BEFORE UPDATE` trigger on `payroll_items` fires whenever `OLD.status IN ('FINALIZED', 'PARTIALLY_PAID', 'FULLY_PAID')`.
   - It **aborts** (`RAISE(ABORT, ...)`) any update modifying snapshot columns, attendance counts, or calculated earnings/deductions/net payable.
   - It **explicitly permits** legitimate payment-status & reversal updates (`paid_paise`, `status`, `reversed_at_utc`, `reversal_reason`, `updated_at_utc`).

---

## 3. Approved Calculation Rules (`OD-002`, `OD-003`, `OD-011`, `OD-012`)

- **Attendance Classification (`OD-012` Option A):** `PRESENT` (1.0 day), `HOLIDAY` (paid by default, `is_paid = 1`), `LEAVE` (explicitly marked Paid `is_paid = 1` or Unpaid `is_paid = 0`), `HALF_DAY` (`half_day_ratio_bps / 10000`, default `0.50` per `OD-011` Option C), `ABSENT` (unpaid).
- **Salary Proration (`OD-003` Custom Hybrid):**
  - **`MONTHLY`:** Uses **actual calendar days in the relevant month** ($D_m \in \{28, 29, 30, 31\}$):
    - $\text{unpaid\_units} = \text{absent\_days} + \text{unpaid\_leave\_days} + \text{half\_days} \times (1 - \text{half\_day\_ratio})$
    - $\text{unpaid\_deduction\_paise} = \text{round\_half\_up}\!\left(\frac{\text{base\_amount\_paise} \times \text{unpaid\_units}}{D_m}\right)$, clamped to `[0, base_amount_paise]`
    - $\text{basic\_earned\_paise} = \text{base\_amount\_paise} - \text{unpaid\_deduction\_paise}$
    - *Edge Cases:* Mid-month join/exit employees earn proportionally to active calendar days in $D_m$; multi-month custom ranges split per calendar month so February (`28`/`29`) and March (`31`) each use their true $D_m$.
  - **`FIXED`:** **No automatic absence proration by default** (`proration_basis = 'NONE'`, `unpaid_deduction_paise = 0`, `basic_earned_paise = base_amount_paise`). Any deduction requires either an explicitly configured per-structure policy (`CALENDAR_DAYS`) or an authorized `manual_adjustment_paise` during payroll draft review.
  - **`DAILY` / `HOURLY`:** Computed directly from paid worked days (including half-days at `half_day_ratio_bps` and paid holidays/leaves where applicable) or logged worked hours × configured rate.
- **Overtime (`OD-011` Option C):** Computed per structure's `overtime_rate_type` (`NONE`, `FIXED_HOURLY`, `MULTIPLIER`, or `MANUAL` draft input) using integer minor-unit rounding.
- **Post-Finalization Attendance Corrections (`OD-002` Option C):**
  - When an owner corrects an attendance entry for a date already covered by a finalized `payroll_items` row:
    1. The finalized `payroll_items` row stays **100% immutable**.
    2. Prior and new attendance values, reason, and timestamp are appended to `attendance_correction_history`.
    3. The computed pay delta is recorded in `payroll_adjustments` (`PENDING`) and automatically surfaced in `controlled_adjustment_paise` on that employee's next open payroll draft (`APPLIED` upon finalization).

### 3.1 Ratified Wave 3 Payroll Calculation, Proration, Closed-Month & Slip Additions (`W3-Q5`–`Q10`, `W3-F7-Q1`–`Q4` Option A, `2026-12-04`)

1. **`W3-Q5` (`HOURLY` Base & `MULTIPLIER` OT + `standard_work_minutes_per_day = 480`, active `schema v3`):**
   - `standard_work_minutes_per_day` (default `480` min = `8h`, range `1..1440`) configures regular daily working minutes on salary structures/templates and snapshots onto `payroll_items.standard_work_minutes_snapshot` (protected by recreated `trg_payroll_items_immutable_snapshot`).
   - `HOURLY` employees earn `standard_work_minutes_per_day` on Paid `LEAVE` (`is_paid = 1`) and Paid `HOLIDAY` (`is_paid = 1`), `half_day_ratio_bps` on `HALF_DAY`, and `0` on Unpaid `LEAVE`/`ABSENT` (`OD-012`), parity-matched in `computeControlledPayrollDeltaPaise`.
   - `MULTIPLIER` OT hourly base rate: `MONTHLY`/`FIXED` = `base_amount_paise / (D_m × standard_hours_per_day)`; `DAILY` = `base_amount_paise / standard_hours_per_day`; `HOURLY` = `base_amount_paise`, using `BigInt` overflow-safe integer `round_half_up`.
2. **`W3-F7-Q1` (Mid-Period Salary Revisions):** Split `[period_start_date, period_end_date]` at each `salary_structure_history` effective date, calculate earnings/OT per segment using `BigInt` `round_half_up`, sum into `payroll_items`, persist period-end effective salary snapshot, and show segment breakdown details on `SCR-15`/`SCR-16`.
3. **`W3-F7-Q2` (Partial-Month Allowance & Standard Deduction Proration):** For mid-month joiners/exits (`active_days < D_m`), prorate `allowances_paise` and `standard_deductions_paise` via `round_half_up(configured × active_days / D_m)` (`BigInt`); full-month staff receive 100% (`unpaid_deduction_paise` deducts base only).
4. **`W3-Q6` (`UNMARKED` Gate) & `W3-Q7` (FIFO Advances & Negative Net):** Prorate outside `[joining_date, exit_date]` cleanly; visibly highlight active `UNMARKED` days and block `FINALIZED` for `MONTHLY` staff until resolved; allocate open advances FIFO (`allocateAdvanceDeductionsFifo`) capped at `min(outstanding, max(0, available_net))`; block `FINALIZED` if `net_payable_paise < 0`.
5. **`W3-Q8`, `W3-Q9` & `W3-F7-Q3` (Drafts, Payouts & Closed Months):** Cleanly delete discarded unfinalized `DRAFT`/`CALCULATED` periods; block overlapping non-cancelled periods; allow non-cash `FinalizePayroll` accrual even in `CLOSED` months; enforce `OD-007` `closed_periods` on `salary_payments.payment_date` and block `REVERSED` payroll reversal when linked `COMPLETED` `salary_payments` fall in a `CLOSED` month (`SCR-21` reopen required).
6. **`W3-Q10` & `W3-F7-Q4` (`SCR-16` Slip & `FLAG_SECURE`):** Render offline finalized snapshot slip + `Share.share` text summary; enforce native Android `WindowManager.LayoutParams.FLAG_SECURE` on `SCR-16` & `SCR-03` honoring `ApplicationSettingsRepository.flagSecureEnabled`.

---

## 4. Salary Advance Lifecycle Architecture (`OD-004`)

### 4.1 Advance State Machine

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

### 4.2 Advance Issuance, Multi-Advance Allocation & Duplicate Prevention

1. **Issuance (`IssueAdvanceUseCase`):** Multiple concurrent open advances per employee are allowed (`OD-004` Option A). Inside one atomic transaction, inserts `salary_advances` (`outstanding_paise = advance_amount_paise`) and `payment_records` (`source_type = 'SALARY_ADVANCE'`, `OUTFLOW`). Not counted as P&L expense (`FIN-REC-001`).
2. **Manual Repayments (`RecordManualRepaymentUseCase`):** Validates `0 < amount_paise <= outstanding_paise`; atomically inserts `advance_repayments` (`MANUAL`), decrements `outstanding_paise`, and posts `payment_records` (`INFLOW`).
3. **Payroll Deductions & Duplicate Prevention (`FinalizePayrollUseCase`):**
   - Multiple open advances allocate deterministically FIFO by `(issue_date ASC, created_at_utc ASC)` unless owner specifies per-advance allocation.
   - Database enforces `UNIQUE (payroll_item_id, salary_advance_id) WHERE payroll_item_id IS NOT NULL AND status = 'APPLIED'`.
   - Domain re-checks `requested_deduction <= current_outstanding_paise` inside `BEGIN IMMEDIATE` transaction and asserts `payroll_items.advance_deduction_paise == SUM(APPLIED advance_repayments.amount_paise)`.
4. **Outstanding Balance Invariant:** `outstanding_paise === advance_amount_paise - SUM(APPLIED advance_repayments.amount_paise)`.
