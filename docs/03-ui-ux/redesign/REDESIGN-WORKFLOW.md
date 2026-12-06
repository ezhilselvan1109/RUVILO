# RUVILO UI Redesign Workflow & Detailed Implementation Plan

**Workflow mode:** Sequential, gated, evidence-first  
**Target branch:** `ui-redesign`  
**Current stage:** Repository analysis and planning  
**Implementation status:** Not started by this plan  
**Approval:** Required before source-code redesign begins

## 1. End-to-End Workflow

```mermaid
flowchart TD
  A[Start: Confirm repository and branch] --> B[Read AGENTS, README, TASKS, CHANGELOG]
  B --> C[Read requirements, ADRs, UI docs, tests]
  C --> D[Inventory full codebase and routes]
  D --> E[Map screens to references]
  E --> F[Audit current UI and shared components]
  F --> G[Record gaps, conflicts and risks]
  G --> H[Create redesign specification and detailed plan]
  H --> I{Owner approval?}
  I -- No --> J[Revise plan only]
  J --> H
  I -- Yes --> K[Design tokens and shared primitives]
  K --> L[Shared navigation and shell]
  L --> M[Feature group implementation]
  M --> N[Typecheck, lint, unit/integration tests]
  N --> O[Android build and device screenshot review]
  O --> P{Acceptance criteria met?}
  P -- No --> Q[Fix current group and rerun checks]
  Q --> N
  P -- Yes --> R[Update docs, TASKS, CHANGELOG]
  R --> S[Owner review and next feature group]
```

## 2. Sequential Execution Contract

Each task follows:
1. **Analyze** relevant requirements, source files, route, use cases and tests.
2. **Design** the screen against the owner reference and write acceptance criteria.
3. **Implement** only the approved UI scope.
4. **Test** that task's code and relevant existing behavior.
5. **Review** screenshots, accessibility, layout and regression results.
6. **Document** result and changed files.
7. Move to the next task only after the current task passes and is reviewable.

If a task fails, fix and retest that task before continuing. Do not allow the agent to jump over failed tasks or execute independent tasks out of order when they share tokens/components.

## 3. Repository Analysis Checklist (Must Complete First)

### 3.1 Governance and product
- `AGENTS.md`, `README.md`, `TASKS.md`, `CHANGELOG.md`.
- `docs/00-project-overview/*`.
- `docs/01-requirements/*`: BRD, SRS, functional/NFRs, stories, decisions, approvals, traceability.
- `docs/02-architecture/*`: ADRs, system, database, financial, security, backup, folder structure.
- `docs/03-ui-ux/*`: design system, component specification, screen inventory, navigation, existing mockups, device captures.
- `docs/04-planning/*`: feature implementation plan and wave closure/active scope.
- `docs/05-testing/*`: test strategy, test catalogue, device evidence.
- `docs/06-release/*`: build and release constraints.
- Explicitly list documents not found or not applicable; do not silently omit them.

### 3.2 Codebase
- Enumerate complete `src/`, `tests/`, `assets/`, `plugins/`, `scripts/` tree.
- Inspect `RootNavigator`, `WorkspaceShellScreen`, navigation types and every registered route.
- Inspect all `src/features/**/screens`, forms, modals and sheets.
- Inspect shared component exports and implementations.
- Inspect theme tokens/provider and all direct token overrides.
- Trace each screen to hooks/stores, use cases, repositories, DB models and test coverage.
- Find styling duplication, one-off colors, hard-coded dimensions, unsafe density, keyboard overlap, missing accessibility labels and route inconsistencies.
- Record baseline: git status, commit, package versions, typecheck/lint/test/build results if executable in the environment.

### 3.3 Reference images
For each supplied image, record:
- Exact asset path or attachment ID.
- Screen(s) it governs.
- Header and safe-area treatment.
- Color/gradient samples and surfaces.
- Type scale and hierarchy.
- Card/list/form/table patterns.
- Button, filter and status patterns.
- Navigation treatment.
- States visible or missing.
- Text/data that is placeholder-only.
- Any conflicts with product requirements or current routes.

## 4. Detailed Implementation Sequence

### RED-000 — Analysis and Baseline (No application code edits)
**Deliverables:** analysis report, route/screen inventory, image index, current component map, tests baseline, risk/decision log.

Acceptance:
- All source and docs areas inspected or listed as unavailable.
- Every existing screen and modal is accounted for.
- Requirements/ADR/test relationships are traceable.
- No source code changed.

### RED-001 — Reference Specification and Owner Approval
**Deliverables:** screen-reference matrix, annotated visual specifications, token proposal, navigation preservation map, acceptance checklist.

Acceptance:
- Each target screen maps to a supplied image.
- Purple system and existing theme coexistence is resolved.
- Conflicts and unknown behavior are recorded as approval decisions.
- Owner sign-off recorded.

### RED-002 — Design Token Foundation
**Potential files:** `src/theme/tokens.ts`, `src/theme/theme.ts`, new gradient/theme utilities as approved, token tests, design-system document.

Tasks:
- Define brand gradient stops and semantic violet palette.
- Define page, surface, nested surface, border, shadow and divider tokens.
- Define typography and tabular-number treatment.
- Define spacing/radius/icon dimensions and touch-target constants.
- Specify dark theme behavior or retain existing Dark Ledger theme.
- Ensure status semantics remain distinct from brand purple.
- Add token-level contrast and unit tests.

Acceptance:
- No hard-coded arbitrary palette values required in individual feature screens.
- Light/dark behavior is explicit.
- Existing theme consumers continue to render correctly.

### RED-003 — Shared Component Library
**Potential area:** `src/shared/components/*`.

Build/refine in this order:
1. Gradient screen header and context header.
2. Page surface and scroll container.
3. Card, metric card and section header.
4. Primary/secondary/tertiary buttons and icon button.
5. Text/currency/date inputs and dropdown.
6. Segmented control, filter chip and status pill.
7. List/transaction/employee rows and key-value detail rows.
8. Bottom sheet, confirmation modal and toast/banner.
9. Empty, loading, error, offline and read-only states.
10. Canonical bottom navigation.

Acceptance:
- Typed props and accessibility.
- 48 dp targets.
- Consistent visual match to reference.
- Component tests for state and variants.
- No duplicate per-feature foundation components.

### RED-004 — App Shell and Navigation Presentation
**Files to inspect/update:** `WorkspaceShellScreen.tsx`, `RootNavigator.tsx`, ContextHeader, switchers and navigation-related shared components.

Tasks:
- Apply purple visual header and white content surface.
- Preserve owner/business switch controls and clear active scope.
- Redesign canonical Home / Money / Team / Reports / More bottom navigation.
- Maintain existing route names, params and navigation behavior.
- Validate keyboard/modal stacking and app lock overlay.

Acceptance:
- No unintended route changes.
- Context switching remains isolated.
- Tabs remain canonical unless separately approved.

### RED-005 — Onboarding and Workspace
**Screens:** Welcome/onboarding, owner form, business form, owner switcher, business switcher, App Lock.
Tasks: style onboarding steps and forms, validation, optional contact fields, PIN state, switcher search/list/selected state, archived business state, biometric/PIN lock.
Acceptance: creation and switching behavior unchanged; no irrelevant person/employee illustration added; security guardrails preserved.

### RED-006 — Home Dashboard
**Screen:** Dashboard command centre.
Tasks: reorganize metrics and quick actions visually; retain source-of-truth metric definitions and context.
Acceptance: Cash Balance, Operating Surplus, Cash-Basis Net Profit and Payable Salaries remain separately defined and labeled; values match existing use cases.

### RED-007 — Employee and Attendance
**Screens:** Employee Directory, Employee Profile, Attendance Board, Attendance History.
Tasks: text-only employee rows and information; employee status lifecycle; daily mark controls; bulk mark; paid/unpaid leave; holiday/overtime; monthly summary and audit history.
Acceptance: no photos/avatars/initials, history preserved, attendance/payroll correction rules unchanged.

### RED-008 — Salary Configuration and Templates
**Screens:** Salary Management, Salary Structure, Template List, Template Form, Template Details, Assign Template.
Tasks: earnings/deductions, salary type, effective dates, revisions, version and assignment states.
Acceptance: finalized payroll snapshots remain immutable; existing salary computation rules unchanged.

### RED-009 — Salary Advances
**Screen:** Salary Advance Ledger and its issue/detail/repayment sheets where implemented.
Tasks: outstanding/issued/repaid totals, status filters, employee text rows, issue form, repayment history, cancellation/reversal affordances.
Acceptance: `Advance − Repayments = Outstanding`; no over-repayment or duplicate payroll deduction; all existing channel semantics retained.

### RED-010 — Payroll
**Screens:** Payroll Periods, Payroll Period Detail, Salary Slip.
Tasks: draft/finalized states, period totals, employee rows, calculate/finalize, payment/installment entry, immutable salary slip and share.
Acceptance: manual payroll generation, overlap restrictions, finalization guard, payout-to-expense linkage and payable salary logic unchanged.

### RED-011 — Money and Income
**Screens:** Money Overview, Income Ledger, Income Detail, Income Form.
Tasks: cash/channel summaries, period filter, category/payment filters, transaction detail/reversal/receipt, add/edit form.
Acceptance: currency/channel totals and financial recognition remain correct; offline entry persists locally.

### RED-012 — Expenses and Month Closing
**Screens:** Expense Ledger, Expense Detail, Expense Form, Closed Periods.
Tasks: amount and active-entry count, All Types/Salary Only, All Months/current month, search, payment/category filters, receipt, salary-linked/closed/reversed indicators, controlled period close/reopen.
Acceptance: no unsupported approval state; salary-linked expenses remain protected; closed months block direct mutations; reopening requires audit reason.

### RED-013 — Cash, Reports, Settings, Backup and Restore
**Screens:** Cash Adjustment, business reports, consolidated reports, Settings Hub, backup hub, restore wizard, recovery credentials.
Tasks: design each screen only against approved feature scope and Wave 4 status; keep report metric and currency group boundaries; backup/restore warning states.
Acceptance: cash adjustment remains Cash-only; currencies never mixed; Google Drive backup/restore only; restore safety-copy/credential guardrails remain intact; incomplete Wave 4 work remains marked incomplete.

### RED-014 — Regression and Visual QA
Tasks:
- Validate baseline 360×780 dp and available Android device.
- Verify portrait layout, long names, large currency amounts, empty data, large lists, keyboard, sheets, status/navigation bars.
- Verify light/dark theme if supported.
- Verify screen reader order, labels, contrast and touch areas.
- Capture screenshots for each redesigned screen group.
- Run typecheck, lint, Jest unit/integration, Android build.
- Run targeted owner/business isolation, offline and financial regression suites.

Acceptance:
- All required automated checks pass.
- No business/domain regressions.
- Screenshots are reviewed against references.
- Deferred QA items remain explicitly open and are not silently marked done.

### RED-015 — Documentation and Release Gate
Tasks:
- Update design system and component library docs.
- Update screen inventory and reference matrix.
- Update feature implementation plan and test evidence.
- Update TASKS and CHANGELOG.
- Produce visual QA and completion report.
- Submit for owner review.

Acceptance: verifiable source links, test results, screenshot evidence, known gaps, and owner sign-off.

## 5. Suggested Task Execution Order

`RED-000 → RED-001 → RED-002 → RED-003 → RED-004 → RED-005 → RED-006 → RED-007 → RED-008 → RED-009 → RED-010 → RED-011 → RED-012 → RED-013 → RED-014 → RED-015`

Dependencies must be respected. A task with failed tests or unresolved product behavior blocks the next dependent task.

## 6. Risk Register

| Risk | Impact | Mitigation |
|---|---|---|
| Reference differs from approved behavior | New/incorrect feature inferred | Keep requirements as behavior authority; record decision |
| Existing theme replacement breaks consumers | Global regression | Token compatibility audit and staged migration |
| Inconsistent gradient usage | Screen-to-screen drift | Central header/gradient tokens and shared component |
| Small screen overflow | Controls/actions clipped | 360×780 dp plus target-device checks |
| Employee images accidentally introduced | Violates product intent | Explicit no-photo/no-avatar rule and screenshot review |
| Financial values visually conflated | Misleading owner decisions | Preserve FIN-REC-001 semantic hierarchy |
| Navigation altered by mockup labels | User flow breaks | Preserve canonical five tabs and route contracts |
| Feature scope/Wave 4 overstated | Incorrect completion reporting | Keep current wave statuses and acceptance evidence |
| Large-batch edits hide regressions | Hard to rollback | One group, tests, screenshot review, small commits |

## 7. Rollback Strategy

- Capture baseline commit SHA and ensure working tree is clean.
- Keep each RED task in its own commit or small reviewable commit group.
- Never combine visual redesign and business behavior changes.
- If a component change causes broad regressions, revert the component slice before continuing.
- Do not reset or force-push shared branches.
- Preserve all baseline screenshots and test logs for comparison.

## 8. Implementation Prompt Contract

The agent implementing the approved plan must receive:
- This workflow.
- `REDESIGN-PLAN.md` and `REDESIGN-RULES.md`.
- The Skill document.
- Exact reference images and screen mapping.
- Exact approved task ID and scope.
- Relevant requirements and test files.

The agent must complete one RED task, report results, and stop before the next task unless the user has explicitly authorized sequential execution across the approved plan.
