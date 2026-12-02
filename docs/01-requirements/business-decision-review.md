# Business Decision Review — RUVILO

**Document Status:** `AWAITING_OWNER_APPROVAL`  
**Source Register:** [open-decisions.md](file:///d:/learning/RUVILO/docs/01-requirements/open-decisions.md)  
**Architecture Impact Reference:** [open-decisions-impact.md](file:///d:/learning/RUVILO/docs/02-architecture/open-decisions-impact.md)

> **Governance Notice:** All recommendations below are **preliminary discussion recommendations** only. None of these 14 decisions have been approved or converted into active requirements. Explicit project owner sign-off in [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md) is required before finalizing domain rules and implementation.

---

## `OD-001` — Business Deletion Versus Archival

- **Original Question:** Can an owner delete a business that already contains historical employee, payroll, or financial records?
- **Existing Options:**
  - **A.** Disallow hard deletion once history exists; allow **Archive/Deactivate** only (allow hard delete only for empty businesses).
  - **B.** Allow full cascade hard delete with multi-step confirmation and backup prompt.
  - **C.** Allow delete from active lists via soft-delete with a restore window.
- **Existing Recommendation (`open-decisions.md`):** Option A
- **Recommended Choice for RUVILO:** **A — Archive businesses with historical records** (hard deletion permitted only for businesses with zero historical records).
- **Business Reasoning:** Small business owners frequently operate seasonal or discontinued ventures and later need historical revenue, expense, and salary records for owner consolidated reviews or tax/staff inquiries. Archiving preserves complete institutional memory without cluttering daily active switchers.
- **Financial Impact:** Preserves multi-year historical totals in Owner Consolidated Reports (`FR-REPORT-004`) and avoids sudden disappearance of historical cash/expense totals.
- **Database Impact:** Enforces `ON DELETE RESTRICT` on all child FKs referencing `businesses(id)`; uses `businesses.status = 'ARCHIVED'` and `archived_at_utc` (`database-design.md`). Empty businesses with zero child rows can safely hard-delete.
- **UI/UX Impact:** Business Switcher filters to `ACTIVE` businesses by default; Business Settings offers **Archive Business** (or **Delete Business** when empty) plus an "Archived Businesses" read-only filter in Consolidated Reports.
- **Risks:** Owners wanting permanent erasure of an active test business after adding dummy entries must either archive it or reset app data (unless a "Delete empty/test data" flow exists).
- **Alternative Consequences:** Choosing Option B (`ON DELETE CASCADE`) risks irreversible loss of multi-year payroll/tax evidence and breaks historical consolidated reports on a single accidental confirmation.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-002` — Attendance Editing After Payroll Finalization

- **Original Question:** Can attendance records be edited or deleted after payroll for that period has been finalized?
- **Existing Options:**
  - **A.** Lock attendance for dates covered by finalized payroll (require explicit payroll void/reopen if supported).
  - **B.** Allow attendance editing with warning, without changing the finalized payroll snapshot.
  - **C.** Allow attendance editing and prompt to generate an adjustment entry in the next payroll.
- **Existing Recommendation (`open-decisions.md`):** Option A *(preliminary shift in Step 4 review to Option C)*
- **Recommended Choice for RUVILO:** **C — Preserve finalized payroll and handle later attendance corrections through controlled adjustments.**
- **Business Reasoning:** In small businesses, owners occasionally discover a missed half-day, late leave note, or marking error *after* month-end salaries were already paid. Hard-locking attendance (Option A) forces awkward reversals of paid salaries, while silently mutating payroll violates `DR-002`. Controlled adjustments keep the original finalized payroll immutable while letting the owner reconcile the difference cleanly in the next payroll cycle (or via explicit adjustment).
- **Financial Impact:** Original finalized payroll and salary payouts remain 100% immutable (`FR-PAYROLL-002`); the pay delta (positive addition or negative deduction) flows transparently into the subsequent period's `manual_adjustment_paise` / adjustment line item.
- **Database Impact:** **Requires architecture extension if approved** (currently `open-decisions-impact.md` & `payroll-and-advance-design.md` assumed Option A strict lock): would require either an `attendance_adjustments` / `payroll_adjustments` audit table linking the corrected attendance record to the next open `payroll_period`, and clear distinction on `attendance` between `locked/original_snapshot` vs `corrected_status`.
- **UI/UX Impact:** Editing attendance inside a finalized period displays a clear notice: *"January payroll is already finalized and will not change. Record a controlled correction and create a carry-forward adjustment for February?"*
- **Risks:** Increases calculation and UX complexity compared to Option A; if the employee leaves immediately after the finalized period, a carry-forward adjustment may never be settled unless settled manually.
- **Alternative Consequences:** Choosing Option A keeps attendance and salary slips trivially 1:1 consistent with simpler code, but blocks legitimate post-payday corrections without reversing finalized payroll. Choosing Option B causes Attendance Reports and historical Salary Slips to disagree silently.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-003` — Unpaid Absence Salary Calculation (`Monthly` and `Fixed`)

- **Original Question:** How should unpaid absence (and unpaid leave) affect `Monthly` and `Fixed` salary calculations?
- **Existing Options:**
  - **A.** Calendar-days proration (`Monthly Rate / Days in Month × Unpaid Days`).
  - **B.** Fixed 30-day divisor (`Monthly Rate / 30 × Unpaid Days`).
  - **C.** Configurable working-days divisor per business/employee.
  - **D.** `Fixed` salary is never prorated unless manually deducted; `Monthly` prorates.
- **Existing Recommendation (`open-decisions.md`):** Option A or C
- **Recommended Choice for RUVILO:** **A — Calendar-day proration for `Monthly` salaries, with `Fixed` salary handled according to an explicitly selected policy** (confirm whether `Fixed` defaults to zero auto-proration unless manually adjusted).
- **Business Reasoning:** Calendar-day proration (`Monthly Rate / Calendar Days in Period`) is intuitive and accurate across 28-, 30-, and 31-day months (e.g., February vs. March), while preserving an explicit distinction between `Monthly` (attendance-prorated) and `Fixed` (flat retainer unless explicitly configured otherwise).
- **Financial Impact:** Directly determines `unpaid_deduction_paise` and `basic_earned_paise` using integer minor-unit rounding (`Math.round` / half-up paise rule documented in calculator).
- **Database Impact:** Supported directly by `salary_structures.proration_basis` (`CALENDAR_DAYS` vs `NONE` for Fixed) and frozen on `payroll_items.proration_basis_snapshot` (`database-design.md`).
- **UI/UX Impact:** Salary Configuration clearly explains how `Monthly` prorates by calendar days in the month and prompts/displays the `Fixed` proration policy explicitly on Payroll Preview and Salary Slips.
- **Risks:** Some trades expect a fixed 26-day or 30-day divisor regardless of month length; if needed later, `ProrationStrategy` already supports adding `FIXED_30` or `CUSTOM_DAYS` without schema rewrite.
- **Alternative Consequences:** Choosing Option B (`30`-day divisor) can result in paying less or more than 100% on 28- or 31-day months when combined with partial attendance; choosing no auto-proration for `Monthly` breaks expectations around unpaid absences.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-004` — Multiple Concurrent Open Salary Advances

- **Original Question:** Can an employee receive multiple concurrent open salary advances?
- **Existing Options:**
  - **A.** Yes — allow multiple open advances, tracked individually and summed for total outstanding balance.
  - **B.** No — block new advance until existing advance is settled.
  - **C.** Allow multiple with a configurable soft warning.
- **Existing Recommendation (`open-decisions.md`):** Option A
- **Recommended Choice for RUVILO:** **A — Allow multiple concurrent salary advances.**
- **Business Reasoning:** In shops, cafés, restaurants, and service businesses, staff routinely take an advance early in the month (e.g., medical need) and another mid-month (e.g., travel) before payday. Blocking a second advance forces owners to record off-book notes or fake expenses.
- **Financial Impact:** Each advance maintains its own `outstanding_paise`; employee total outstanding advance is the exact sum across all open advances; cash outflows match each individual disbursement date and payment method.
- **Database Impact:** Already modeled cleanly as `1:N` (`employees` → `salary_advances`) with `advance_repayments` linked per `salary_advance_id`.
- **UI/UX Impact:** Advance screen shows both employee total outstanding balance and itemized open advances; Payroll deduction must clearly specify allocation order (e.g., FIFO oldest-first by `issue_date` or per-advance selection).
- **Risks:** Multiple small advances require clear FIFO allocation rules during partial payroll deduction so repayment ledgers stay intuitive.
- **Alternative Consequences:** Choosing Option B frustrates real-world cash workflows and pushes transactions back to paper notebooks.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-005` — Partial / Installment Salary Payments

- **Original Question:** Can a finalized salary (payroll) be paid in multiple installments?
- **Existing Options:**
  - **A.** Yes — support partial/installment payouts (`PARTIALLY_PAID` → `FULLY_PAID`) with each payout creating a linked expense/cash record.
  - **B.** No — require single full payment of `net_payable` per finalized payroll.
- **Existing Recommendation (`open-decisions.md`):** Option A
- **Recommended Choice for RUVILO:** **A — Allow salary payment in installments.**
- **Business Reasoning:** Small businesses frequently pay part of monthly staff salary in cash on the 1st and the remainder via bank/UPI a few days later based on cash drawer liquidity.
- **Financial Impact:** Each installment creates one `salary_payments` row and one linked `expense_transactions` (`SALARY_PAYMENTS`) + `payment_records` outflow on the exact date and payment channel used, preventing cash-flow distortion and zero double-counting.
- **Database Impact:** Fully supported by the 1:N `salary_payments` child table and `payroll_items.paid_paise` / `PARTIALLY_PAID` status (`database-design.md`).
- **UI/UX Impact:** Payroll list and Salary Slip show **Net Payable**, **Paid So Far**, and **Remaining Balance**, with a "Pay Remaining / Record Installment" button until settled.
- **Risks:** Requires careful state transitions (`FINALIZED` → `PARTIALLY_PAID` → `FULLY_PAID`) and explicit reversal handling if an installment was entered with wrong payment method.
- **Alternative Consequences:** Choosing Option B forces owners to delay recording any payout until 100% is paid, distorting daily cash balance accuracy in the meantime.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-006` — Manual vs. Automatic Payroll Draft Generation

- **Original Question:** Should period payroll be generated manually by the owner or automatically as a scheduled draft?
- **Existing Options:**
  - **A.** Manual trigger by owner (generate draft on demand for chosen period, review, finalize).
  - **B.** Automatic draft generation at period end (still requiring manual owner review & finalization).
- **Existing Recommendation (`open-decisions.md`):** Option A
- **Recommended Choice for RUVILO:** **A — Manual payroll draft generation.**
- **Business Reasoning:** Small business owners run payroll on varied pay cycles (monthly on 1st/5th, weekly, bi-weekly) and often finish entering late attendance corrections before running payroll. Manual generation is predictable, transparent, and never creates unwanted stale drafts offline.
- **Financial Impact:** None — drafts have zero financial or advance impact until explicitly finalized (`FR-PAYROLL-002`).
- **Database Impact:** None (`payroll_periods` uses `DRAFT` state regardless).
- **UI/UX Impact:** Clear **Run / Generate Payroll** CTA on Payroll screen and Dashboard quick actions.
- **Risks:** Low; an owner might forget to run payroll unless reminded, which can be solved in future UX via a non-intrusive reminder badge without auto-creating DB drafts.
- **Alternative Consequences:** Choosing Option B introduces edge cases around partial attendance, custom pay cycles, and background execution limits on Android/iOS.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-007` — Editing Income/Expenses After Monthly Reports

- **Original Question:** Should income and expense transactions be editable/deletable after monthly reports are viewed/generated or after a period closes?
- **Existing Options:**
  - **A.** Always editable/deletable with audit timestamp (except payroll-linked expenses).
  - **B.** Soft-lock after explicit "Close Month" action; require unlock or adjustment entry.
  - **C.** Lock automatically once a monthly report is exported/archived.
- **Existing Recommendation (`open-decisions.md`):** Option A *(preliminary shift in Step 4 review to Option B)*
- **Recommended Choice for RUVILO:** **B — Controlled month closing and correction workflow.**
- **Business Reasoning:** Viewing a report should never lock data accidentally, yet once an owner formally closes a month (e.g., after reconciling cash and sharing monthly figures with an accountant/partner), unguarded edits to prior months silently alter historical P&L and cash balances. Explicit **Close Month** gives owners audit discipline while preserving a controlled unlock or reversal/adjustment workflow for legitimate fixes.
- **Financial Impact:** Closed periods guarantee stable historical Monthly Income, Expense, and Cash Flow reports; post-close corrections occur via explicit unlock with audit reason or dated reversal/adjustment entry.
- **Database Impact:** **Requires schema addition if approved:** add a `closed_periods` table (or `businesses.closed_until_date` + `period_unlock_logs`) plus reversal-linking columns (`reverses_transaction_id`, `reversal_reason`) on `income_transactions` and `expense_transactions`, since `open-decisions-impact.md` previously treated `OD-007` as Option A editable.
- **UI/UX Impact:** Reports/Cash screen offers an explicit **Close Period / Month** action; editing a transaction inside a closed month prompts for controlled unlock or creating a correction/reversal entry.
- **Risks:** Adds period-close workflow complexity for very casual shop owners if closing is mandatory; keeping "Close Month" optional (owner-initiated) mitigates friction.
- **Alternative Consequences:** Choosing Option A risks silent retroactive drift in past closed months; choosing Option C causes frustrating surprise locks merely from previewing a report.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-008` — Older Backup Restoration Over Newer Local Data

- **Original Question:** What should happen when restoring an older Google Drive backup over newer local data?
- **Existing Options:**
  - **A.** Warn explicitly showing local vs. backup timestamps/counts and require typed/confirmed confirmation before replacing local data.
  - **B.** Warn and offer "Create local backup first / Export safety copy" before replacing.
  - **C.** Block overwrite unless user explicitly resets local app data first.
- **Existing Recommendation (`open-decisions.md`):** Option B (or A)
- **Recommended Choice for RUVILO:** **B — Create a verified local safety backup before restoring an older Drive snapshot** (paired with explicit comparison warning).
- **Business Reasoning:** Restoring an older backup over newer transactions is destructive. Requiring/offering a verified local safety copy (or safety export) before overwriting protects business owners from catastrophic accidental loss if they meant to recover a different snapshot.
- **Financial Impact:** Protects newer unbacked-up sales, expenses, payrolls, and advances from silent erasure.
- **Database Impact:** Uses `application_settings.last_local_mutation_utc` compared against `manifest.last_local_mutation_utc` / `created_at_utc`; staging manager preserves a verified local safety snapshot before swap (`backup-architecture.md`).
- **UI/UX Impact:** Shows side-by-side comparison (*Local Latest Change vs. Selected Backup Date & Record Counts*) with primary safe action **Save Local Safety Backup & Restore** (and explicit abort option).
- **Risks:** Requires sufficient free device storage for the temporary safety snapshot; pre-flight disk-space check is needed.
- **Alternative Consequences:** Choosing Option A alone leaves no recovery path if the owner regrets overwriting newer local data; choosing Option C creates extra manual steps when intentionally rolling back corrupted entries.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-009` — Mandatory vs. Optional PIN / Biometric Protection

- **Original Question:** Should application PIN / biometric protection be mandatory or optional?
- **Existing Options:**
  - **A.** Optional (user enables PIN/biometric in Settings; also optional per-owner PIN if desired).
  - **B.** Mandatory PIN setup on first launch (with optional biometric unlock).
  - **C.** Optional app lock, mandatory PIN when switching between multiple owner profiles.
- **Existing Recommendation (`open-decisions.md`):** Option A (with Option C worth considering)
- **Recommended Choice for RUVILO:** **A — Optional application PIN/biometric lock.**
- **Business Reasoning:** Many sole proprietors already protect their phone with OS screen lock and prioritize instant speed when logging counter sales. Making RUVILO's internal PIN/biometric lock optional (easily enabled in Settings and subtly encouraged when creating a second owner profile) avoids onboarding friction while supporting privacy-conscious users.
- **Financial Impact:** Indirect — reduces unauthorized tampering with cash/payroll entries when enabled.
- **Database Impact:** `application_settings` stores `app_lock_enabled` and `biometric_enabled`; PIN salted hash resides in OS Secure Storage (`Keychain`/`Keystore`). *(Note: `owners.pin_hash` in `database-design.md` is unused unless per-owner PIN is also desired; can remain nullable/optional.)*
- **UI/UX Impact:** Onboarding stays fast; Security Settings provides toggle for App Lock PIN + Biometric fallback (`FR-SETTINGS-001`).
- **Risks:** On shared multi-owner devices where owners leave App Lock disabled, another user holding the unlocked phone can switch owner profiles.
- **Alternative Consequences:** Choosing Option B slows down first-time onboarding and risks lockouts if users forget an unwanted mandatory PIN offline.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-010` — MVP Languages and Currencies

- **Original Question:** Which languages and currencies should the MVP support?
- **Existing Options:**
  - **A.** English UI only in MVP, configurable currency symbol/code per business (default `INR ₹` or user-selected ISO currency).
  - **B.** Multi-language UI (specify languages) + single global currency.
  - **C.** Multi-language UI + per-business currency.
- **Existing Recommendation (`open-decisions.md`):** Option A
- **Recommended Choice for RUVILO:** **A — English UI for MVP, configurable currency per business, default INR.**
- **Business Reasoning:** Shipping a high-accuracy English UI first accelerates MVP quality while defaulting to `INR` (`₹`, 2 minor units = paise) fits the primary target market—yet allowing each business to choose its currency code avoids hardcoding `₹` globally.
- **Financial Impact:** Integer minor-unit storage adapts via `currency_minor_units`; Owner Consolidated Reports (`FR-REPORT-004`) must group totals by `currency_code` rather than adding mixed currencies without FX conversion.
- **Database Impact:** Already supported on `businesses` (`currency_code DEFAULT 'INR'`, `currency_minor_units DEFAULT 2`) and `application_settings.locale_code`.
- **UI/UX Impact:** Currency formatted consistently per active business; UI copy isolated in structured i18n strings for post-MVP translation expansion.
- **Risks:** Non-English-first shop owners may request regional Indian/global languages soon after MVP; keeping i18n keys externalized mitigates rework cost.
- **Alternative Consequences:** Choosing multi-language MVP immediately expands QA/UI layout effort across 15 modules and delays core MVP delivery.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-011` — Half-Day Pay Ratio and Overtime Calculation

- **Original Question:** How should `Half-day` pay ratio and `Overtime` pay be calculated?
- **Existing Options:**
  - **A.** `Half-day` = `0.5` day rate; `Overtime` = configurable hourly overtime rate (flat rate or multiplier).
  - **B.** Fixed `0.5` day and manual lump-sum overtime bonus during payroll.
  - **C.** Configurable per business or per employee salary config.
- **Existing Recommendation (`open-decisions.md`):** Option C
- **Recommended Choice for RUVILO:** **C — Configurable half-day ratio and overtime method** (per employee salary configuration, with sensible defaults like `0.50` half-day ratio and explicit OT method selection).
- **Business Reasoning:** Different trades (cafés vs. repair shops vs. restaurants) pay half-days at `0.5×` or custom fractions, and pay overtime via fixed hourly rates, `1.5×`/`2×` multipliers, or manual lump sums. Configurability prevents RUVILO from imposing wrong statutory assumptions.
- **Financial Impact:** Directly drives `basic_earned_paise` and `overtime_pay_paise` on every payroll calculation (`FR-PAYROLL-001`).
- **Database Impact:** Supported on `salary_structures` / `salary_structure_history` via `half_day_ratio_bps`, `overtime_rate_type`, and `overtime_rate_value`; **consistency note:** these fields should also be snapshotted onto `payroll_items` (`architecture-review-findings.md`).
- **UI/UX Impact:** Salary Configuration form provides clear defaults (`0.5` half-day, `None` / `Fixed Hourly` / `Multiplier` / `Manual` OT) so simple setups take seconds while advanced configs remain supported.
- **Risks:** Slightly more fields in Salary Configuration form; mitigated by clean default values and progressive disclosure.
- **Alternative Consequences:** Hardcoding a single multiplier (e.g., `1.5×`) would produce wrong payroll for businesses using flat hourly OT or manual overtime bonuses.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-012` — Paid vs. Unpaid Treatment of `Leave` and `Holiday`

- **Original Question:** Are `Leave` and `Holiday` attendance statuses paid or unpaid by default?
- **Existing Options:**
  - **A.** `Holiday` = paid by default; `Leave` = explicitly marked Paid or Unpaid (or configurable policy).
  - **B.** Both `Leave` and `Holiday` paid by default (only `Absent` unpaid).
  - **C.** Both configurable per business/employee policy.
- **Existing Recommendation (`open-decisions.md`):** Option A
- **Recommended Choice for RUVILO:** **A — Holidays paid by default; leave explicitly marked paid or unpaid.**
- **Business Reasoning:** Most businesses treat declared public/shop holidays as paid for salaried/regular staff while distinguishing casual paid leave from unpaid leave—without needing complex annual leave-accrual quotas in MVP (`project-scope.md`).
- **Financial Impact:** Paid leaves/holidays count as paid days without deduction; unpaid leaves feed `unpaid_leave_days` and prorate/deduct per `OD-003`.
- **Database Impact:** `attendance.is_paid` (`1 | 0`) records the exact paid/unpaid treatment at entry time (`Holiday` defaults to `1`; `Leave` prompts/defaults clearly and stores `1` or `0`), eliminating ambiguity in `PayrollCalculator`. (`leave_records` remains optional/deferred unless extra leave notes are needed.)
- **UI/UX Impact:** When owner selects `Leave` in daily/bulk attendance, UI presents a quick toggle (`Paid Leave` / `Unpaid Leave`).
- **Risks:** Bulk-marking `Leave` must clearly prompt or show the paid/unpaid badge so owners don't misclassify unpaid leave accidentally.
- **Alternative Consequences:** Treating all `Leave` as always paid (Option B) forces owners to mis-mark unpaid leave as `Absent`, distorting attendance reports.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-013` — Portable Backup Encryption Recovery Mechanism

- **Original Question:** Which recovery credential mechanism should encrypt/decrypt Google Drive backups for replacement-device recovery?
- **Existing Options:**
  - **A.** User-created Backup Passphrase (derived via KDF).
  - **B.** App-generated 256-bit Recovery Key saved by user.
  - **C.** Recovery Passphrase with optional exported portable Recovery Key.
- **Existing Recommendation (`open-decisions.md`):** Option C (or A)
- **Recommended Choice for RUVILO:** **C — Recovery passphrase with optional portable recovery key.**
- **Business Reasoning:** A memorable passphrase makes daily restore intuitive on a new phone, while an optional exported 256-bit Recovery Key gives users a printable/offline fallback if they forget their passphrase—achieving zero dependence on Device A hardware keys (`NFR-SECURITY-002`).
- **Financial Impact:** Protects sensitive business financial and payroll archives in Google Drive against unauthorized access while safeguarding business continuity during phone loss/replacement.
- **Database Impact:** `backup_history` logs `encryption_scheme_version` (no plaintext credentials stored); `.rvbak` header stores dual wrapped-DEK key slots (Passphrase KEK slot + optional Recovery Key slot) per [backup-architecture.md](file:///d:/learning/RUVILO/docs/02-architecture/backup-architecture.md).
- **UI/UX Impact:** Backup setup guides the user to set a strong Recovery Passphrase and optionally save/print their Backup Recovery Key with clear warning that RUVILO cannot reset lost credentials.
- **Risks:** If a user forgets their passphrase *and* never saved the Recovery Key, encrypted backups cannot be decrypted (`TR-004`).
- **Alternative Consequences:** Passphrase-only (Option A) offers no fallback if forgotten; Recovery-Key-only (Option B) creates higher user friction and transcription errors during restore.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

## `OD-014` — Opening Cash Balance and Non-P&L Cash Adjustments

- **Original Question:** How should Opening Cash Balance and non-income/non-expense Cash Drawer Adjustments (e.g., owner cash put into till or withdrawn) be recorded?
- **Existing Options:**
  - **A.** Dedicated `Cash Adjustment / Opening Cash` entry type (excluded from Income/Expense P&L).
  - **B.** Track only operational inflows/outflows starting from `0`.
- **Existing Recommendation (`open-decisions.md`):** Option A
- **Recommended Choice for RUVILO:** **A — Opening cash and non-P&L adjustments recorded separately.**
- **Business Reasoning:** Every real shop/café starts with existing cash in the drawer and sees owners add petty cash or withdraw personal drawings. Mixing those with sales/expenses corrupts Operating Surplus and Net Profit (`FR-CASH-002`).
- **Financial Impact:** Updates physical **Cash Balance** accurately via `payment_records` (`source_type = 'CASH_ADJUSTMENT'`) while leaving **Operating Surplus** and **Net Profit** 100% pure (`financial-data-design.md`).
- **Database Impact:** Uses dedicated `cash_adjustments` table (`OPENING_BALANCE`, `OWNER_DEPOSIT`, `OWNER_WITHDRAWAL`, `DRAWER_CORRECTION`); **consistency note:** clarify explicitly that `cash_adjustments` is `CASH`-channel only (or add explicit `payment_method` check).
- **UI/UX Impact:** Cash Management screen provides an **Adjust Cash / Set Opening Balance** action clearly separated from **Add Income** and **Add Expense**.
- **Risks:** Users must understand when to use "Owner Withdrawal / Cash Adjustment" vs. "Expense" (solved via brief helper labels in UI).
- **Alternative Consequences:** Choosing Option B forces owners to enter fake "Other Income" / "Other Expense" entries to match their physical till, corrupting monthly profit reports.
- **Status:** `AWAITING_OWNER_APPROVAL`
