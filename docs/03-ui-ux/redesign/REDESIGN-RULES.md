# RUVILO UI Redesign Rules

**Applies to:** Antigravity agents, developers, UI reviewers  
**Authority:** Read together with root `AGENTS.md`, approved requirements, ADRs, and `REDESIGN-PLAN.md`.

## Rule 1 — Reference Images Are the Visual Authority
Every redesigned screen MUST cite one or more supplied reference images in its task and design note. Match their purple gradient headers, white rounded surfaces, lavender borders, navy typography, spacing, cards, chips, forms, and action-button hierarchy. Do not replace the references with a generic design system.

## Rule 2 — Requirements Remain the Behavioral Authority
Reference images govern visual presentation. Approved BRD/SRS, owner decisions, ADRs, existing use cases, and tests govern behavior. Never infer a new business rule from sample text or decorative mockup content.

## Rule 3 — No Employee Images
Do not add employee photographs, avatars, profile pictures, generated faces, initials circles, or avatar placeholders. Use employee name, code, role, and status as text.

## Rule 4 — No Unapproved Architecture or Product Changes
Do not change database schema, migrations, repositories, use cases, financial calculations, authentication, encryption, backup protocol, tenant isolation, route semantics, or core requirements. Ask for approval and document an ADR/change proposal before any such change.

## Rule 5 — Preserve Offline-First Semantics
Core features continue to work without network. SQLite/SQLCipher remains the primary local store. Google Drive remains backup/restore only; never display fake real-time sync or claim cloud persistence.

## Rule 6 — Preserve Owner and Business Context
Operational views must make active owner/business context clear. Switching contexts must not leak previous owner/business data or stale filters.

## Rule 7 — Preserve Financial Meaning
Follow `FIN-REC-001` exactly. Keep Cash Balance, Operating Surplus, Cash-Basis Net Profit, and Payable Salaries distinct and clearly labeled. Do not conflate advances, repayments, salary payable, income, or expenses.

## Rule 8 — Keep Canonical Navigation
Keep Home / Money / Team / Reports / More unless navigation modification is explicitly approved. Do not reproduce sample tab labels that conflict with the canonical five-tab structure.

## Rule 9 — Tokens, Not Scattered Styling
Use shared semantic design tokens for color, typography, spacing, radius, elevation, borders, motion, and touch targets. No arbitrary per-screen color literals or one-off button styles.

## Rule 10 — Shared Components First
Use or extend shared components for headers, cards, buttons, inputs, selectors, segmented controls, badges, list rows, modals, sheets, empty states, loading states, alerts, and navigation. Do not fork a component per screen without evidence and approval.

## Rule 11 — Accessibility Is Mandatory
Maintain at least 48 dp touch targets, meaningful accessibility roles and labels, readable contrast, status text in addition to color, visible focus/pressed/disabled states, keyboard-safe forms, and reduced-motion support.

## Rule 12 — Small Android Screens Are the Baseline
Validate at 360×780 dp (or the repository's current agreed baseline) and on the available target device. Avoid clipped amounts, overflowing chips, horizontal scroll for essential content, and controls hidden under the keyboard or bottom bar.

## Rule 13 — Data Density Must Remain Legible
Use compact but readable cards and rows. Align numeric values, use tabular numerals for monetary values and counts, and keep labels explicit. Do not shrink text just to fit more content.

## Rule 14 — Human-Readable States
Show user-facing labels such as Active, Inactive, Draft, Finalized, Partially Paid, Fully Paid, Open, Closed, Reopened, Partially Repaid, Reversed, Archived, Offline Ready. Never expose raw enum codes.

## Rule 15 — Render Every Supported State
Where supported, design empty, loading, error, success, disabled, read-only, archived, locked-period, attachment-warning, reversed, offline, and validation states. Do not invent unsupported states such as approvals or cloud sync.

## Rule 16 — Forms Must Be Safe and Clear
Use persistent labels, required markers, input types, formatting, validation text, selection affordances, disabled/loading submit states, safe cancellation, and keyboard-aware bottom sheets. Avoid placeholder-only labels.

## Rule 17 — Destructive Actions Need Guardrails
Archive, delete, reset, finalize, reverse, unlock, and restore overwrite actions require the existing confirmation and audit behavior. Do not simplify safeguards for visual convenience.

## Rule 18 — Preserve Route and State Contracts
Do not rename or remove routes, change params, or alter navigation flow unless explicitly approved. Make layout and component changes around existing contracts.

## Rule 19 — Test Without Changing Expected Behavior
Add/update presentation tests only as needed. Existing feature, database, isolation, finance, security, and restore tests must remain valid. Never weaken tests to make a redesign pass.

## Rule 20 — Evidence Before Completion
For each screen group, provide reference mapping, screenshots, test commands/results, known deviations, accessibility checks, and owner review. No task is complete without evidence.

## Rule 21 — No Bulk Blind Refactor
Implement one shared foundation slice and one feature group at a time. Keep commits small, reviewable, and reversible.

## Rule 22 — Document Decisions
Document token changes, component contracts, navigation exceptions, and visual deviations. Update screen inventory, implementation plan, TASKS, and CHANGELOG.

## Rule 23 — Stop on Ambiguity
If the references conflict with approved requirements, existing app behavior, each other, or the current route contract, stop and create a decision item. Do not silently guess.

## Rule 24 — No Completion Claims Without Verification
Do not mark a screen or wave completed until typecheck, lint, relevant Jest tests, Android build, and planned device/screenshot verification are complete. Record unverified items as open.
