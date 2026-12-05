# Skill: RUVILO Reference-Driven UI Redesign

## Purpose
Guide an AI coding agent through evidence-based redesign of RUVILO React Native screens using the owner's supplied visual reference images while preserving approved app behavior.

## When to Use
Use for any task that changes RUVILO screen layout, styling, navigation presentation, design tokens, shared UI components, forms, cards, tabs, dialogs, sheets, or visual states.

## Required Inputs
- Repository and exact branch.
- Owner-provided reference image files or image IDs.
- Screen(s) or feature group in scope.
- Root `AGENTS.md`, approved requirements, relevant ADRs, design-system documents and tests.
- Owner approval for shared design-system, navigation, architecture, or requirement changes.

## Skill Procedure

### Phase A — Establish Context
1. Confirm exact repository and branch.
2. Inspect git status and latest commit; never assume the branch working tree is clean.
3. Read `AGENTS.md`, `README.md`, `TASKS.md`, `CHANGELOG.md`.
4. Read relevant docs for project scope, functional requirements, NFRs, open decisions, owner approvals, architecture, financial data, security, UI inventory, navigation, components, planning and tests.
5. Build a source map of screen -> route -> use case -> state/store -> repository -> tests.
6. List all image assets and map the owner-provided references by file and target screen.

### Phase B — Baseline Audit
For each screen record:
- Current route and entry points.
- Existing components and theme tokens.
- Content hierarchy and data density.
- Supported actions and states.
- Requirement/decision/ADR mapping.
- Accessibility and Android sizing behavior.
- Current tests and baseline results.
- Visual mismatch against the reference image.

Do not edit code in this phase.

### Phase C — Visual Specification
For each screen:
1. Create a reference-to-screen mapping.
2. Annotate header, content surface, cards, controls, spacing, type scale, iconography, button hierarchy, statuses, and bottom navigation.
3. Specify normal, loading, empty, error, disabled, read-only and destructive confirmation states where supported.
4. Identify any image/reference element that conflicts with product behavior.
5. Convert ambiguous items into decision records; do not invent behavior.

### Phase D — Design System Plan
Define or extend shared tokens for:
- Brand and semantic colors, including approved gradient stops.
- Background, surface, elevation, border and shadow.
- Typography, font weights, line heights and tabular numerals.
- Spacing, radius, sizes and icon dimensions.
- Touch targets, focus, pressed, disabled and error states.
- Motion durations and reduced-motion fallback.
- Light/dark theme mapping.

Use a design-token migration plan and obtain approval before changing shared app theme semantics.

### Phase E — Architecture-Safe Implementation Plan
1. Identify shared components to reuse or extend.
2. Identify affected screens and dependencies.
3. Separate visual-only changes from behavior changes.
4. Define implementation order: tokens -> primitives -> composite components -> shell/navigation -> feature screens.
5. Specify exact files, tests, acceptance criteria, screenshots and rollback commit boundaries.
6. Do not change domain, persistence, calculations, security, or backup protocols.

### Phase F — Owner Approval
Submit:
- Baseline audit.
- Reference mapping.
- Token proposal and theme compatibility.
- Navigation preservation statement.
- Component inventory.
- Detailed sequenced implementation plan.
- Risks and unresolved questions.

Stop and wait for explicit approval before source implementation if shared UI architecture or existing approved theme behavior must change.

### Phase G — Controlled Implementation
After approval:
1. Work on one branch and a clean working tree.
2. Implement shared tokens and components in small commits.
3. Implement one feature group at a time.
4. Reuse existing repositories/use cases and preserve route types.
5. Keep employee data text-only; no photo/avatar placeholders.
6. Run tests after each group and compare screenshots to references.
7. Fix regressions before proceeding.
8. Record deviations and owner decisions.

### Phase H — Verification and Handover
Run the repository-defined checks:
- `npm run typecheck`
- `npm run lint`
- `npm test -- --runInBand` (or the project's approved Jest command)
- Relevant unit and integration test subsets.
- Android prebuild/build as configured.
- Target-device screenshot and touch/keyboard checks.

Report:
- Files changed.
- Screens completed.
- Reference match evaluation.
- Test and build results.
- Android/device coverage.
- Accessibility results.
- Remaining deviations/open decisions.
- Changelog/task tracker updates.

## Definition of Done
A screen is done when it visually matches its approved reference mapping, preserves existing supported behavior, uses shared components/tokens, meets accessibility and Android layout constraints, passes relevant tests, has screenshot evidence, and is documented.
