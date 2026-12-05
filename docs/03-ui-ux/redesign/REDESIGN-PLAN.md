# RUVILO Reference-Driven UI Redesign Plan

**Status:** Proposal / analysis baseline  
**Target branch:** `ui-redesign`  
**Platform:** Android, React Native + Expo + TypeScript  
**Purpose:** Redesign the presentation and interaction layer using the project owner's supplied RUVILO reference images, while preserving approved product behavior and architecture.

## 1. Objective

Rework RUVILO's visual system and screen layouts to follow the supplied reference images. The references establish the visual direction: saturated violet/purple gradient headers, bright white content surfaces, pale lavender background accents, thin lavender borders, rounded cards and controls, deep navy text, restrained semantic status colors, and clear prominent actions.

The references are the primary authority for visual decisions. Do not substitute a generic dashboard, a different brand system, or a design inferred only from existing tokens.

## 2. Scope and Non-Goals

### In scope
- Visual audit of every current route and embedded tab screen.
- Reference-image inventory and screen-to-reference mapping.
- New RUVILO design tokens and reusable visual primitives, subject to approval where they affect shared architecture.
- Consistent screen headers, cards, forms, lists, chips, filters, bottom navigation, dialogs, sheets, empty/loading/error states.
- Feature-by-feature React Native presentation refactor.
- Accessibility, compact-device layout, dark/light behavior decision, and Android visual regression.
- Documentation and screenshots for completed redesign work.

### Not in scope without explicit owner approval
- Changing business requirements, calculations, financial recognition, payroll/advance behavior, attendance semantics, month closing, backup/restore protocol, security policy, database schema, ownership isolation, or repository architecture.
- Adding features or actions merely because a mockup depicts them.
- Switching the app from Android-only to iOS.
- Replacing SQLite/SQLCipher or making Google Drive a live sync/data source.
- Changing the canonical five-tab information architecture without explicit approval.
- Employee photos, avatars, initials, or profile images. The owner has explicitly said employee imagery is not used in this application.

## 3. Source-of-Truth Hierarchy

When there is a conflict, resolve it in this order:
1. Owner-approved requirements, open decisions, architecture decisions, security constraints, and financial policy.
2. Existing domain/use-case behavior and tests.
3. Owner-supplied reference images for visual appearance, component shape, layout, hierarchy, and interaction presentation.
4. Existing UI implementation, where consistent with the above.
5. Agent interpretation, which must be documented and raised for owner approval when it is not a purely visual detail.

A visual reference cannot authorize a behavior or business rule that is absent from approved requirements.

## 4. Required Repository Analysis Before Implementation

1. Confirm branch and working tree; make no changes to application source during analysis.
2. Read `AGENTS.md`, `README.md`, `TASKS.md`, `CHANGELOG.md`.
3. Read the relevant files under `docs/00-project-overview` through `docs/06-release`, especially product scope, BRD/SRS, functional/non-functional requirements, user stories, open decisions, owner approval register, traceability, ADRs, data/security architecture, financial data design, design system, component library specification, screen inventory, navigation architecture, and implementation/testing plans.
4. Enumerate the complete repository tree and identify all route screens, tab content, forms, modals/sheets, shared components, hooks, stores, repositories/use cases, theme files, and test suites.
5. Trace each visible screen to its navigation route, feature requirements, use cases, state source, and tests.
6. Inspect current design tokens and shared components. Record what can be reused, what must be extended, and what must not be changed.
7. Inspect every owner-provided reference image. Record image filename/ID, target screen(s), shared visual characteristics, layout, key visible controls, and any ambiguities.
8. Produce the baseline screen inventory, reference map, design gap report, risk register, and dependency graph.
9. Run only non-mutating baseline checks where practical; record exact commands and results. Do not claim device verification unless run on a device.
10. Produce a detailed implementation plan with small sequenced tasks, file ownership, dependencies, acceptance criteria, test plan, and rollback strategy.
11. Stop at the owner approval gate. Do not change feature source code until the plan and visual direction are approved.

## 5. Visual Direction Extracted from the References

Treat the supplied images as visual evidence, not permission to copy all sample data literally.

- Header: purple/violet gradient, compact title/subtitle hierarchy, white back/action icons.
- Page body: bright white rounded content region; pale lavender page backdrop where visible.
- Surfaces: white cards with light lavender/gray stroke, soft restrained shadow, consistent corner radius.
- Typography: deep navy headings, readable body labels, subdued metadata; currency/date/quantity values aligned and tabular.
- Primary action: solid purple fill with white label; secondary action: white/lavender fill with purple outline and label.
- Filters: rounded segmented chips, selected state filled purple, inactive state white with subtle border.
- Forms: explicit field labels, required markers, compact field spacing, visible validation, grouped radio/segmented options.
- Status: explicit human-readable text plus semantic visual cue. Do not depend on color alone.
- Icons: consistent line icons, consistent stroke and sizing.
- Employee data: display text and employee code only; no image, avatar, face, or initials placeholder.
- Navigation: preserve the approved five tabs (Home, Money, Team, Reports, More) unless owner separately authorizes a navigation change.
- Accessibility: all interactive targets at least 48 dp; readable contrast; keyboard-safe forms; screen reader labels; reduced-motion support.

## 6. Cross-Cutting Design Decisions to Resolve Before Coding

The images show a strong violet/white presentation direction, while the existing approved design-system document specifies Dark Ledger and Daylight Light themes with cobalt primary accents. Before replacing tokens globally, the owner must approve one of:
- Violet design becomes a new canonical theme (and whether Dark Ledger remains available).
- Violet design is the new Light theme while Dark Ledger remains available.
- Violet design is applied only to a defined redesign scope.

Do not silently delete or invalidate the approved themes. Determine gradient implementation and theme ownership, status-color mapping, typography family/scale, card/radius/elevation values, bottom-tab iconography, density for a 360 dp screen, and whether headers vary by route.

Any reference screen showing different tab names or additional actions must be reconciled against the canonical navigation and screen inventory before implementation.

## 7. Feature Groups for Implementation

1. Design foundation: tokens, theme provider, typography, gradient header, page surface, card, field, button, chip, status badge, bottom navigation, icon wrapper.
2. Workspace: onboarding, owner form, business form, owner switcher, business switcher, app lock.
3. Home and shell: context header, dashboard, quick actions, five-tab navigation.
4. Team: employee directory, employee form/profile, attendance board, attendance history.
5. Salary & workforce finance: salary management, salary structure, salary templates (list/form/details/assign), salary advance ledger, payroll periods/detail, salary slip.
6. Money: money overview, income ledger/detail/form, expense ledger/detail/form, cash adjustments, closed periods.
7. Reports and settings: business reports, owner-consolidated reports, settings hub, backup hub, restore wizard, recovery credentials, security/privacy.
8. Regression and polish: long lists, keyboard, edge states, offline state, owner/business switching, dark/light theme, Android device QA, screenshots.

The currently incomplete Wave 4 reports and backup/restore UI must remain visible in the plan; do not mark them complete merely because they are redesigned.

## 8. Implementation Rules

- Keep domain logic, use cases, data access, persistence, financial calculations, and business state transitions unchanged unless an approved defect is found and separately authorized.
- Reuse existing shared components where adequate; do not create feature-local duplicates of foundational controls.
- Prefer semantic, typed component APIs. No magic color values scattered through screens.
- Keep UI state presentation-only; do not move business rules into components.
- Preserve accessibility roles, labels, focus behavior, touch targets, and reduce-motion support.
- Never use employee photos or avatar placeholders.
- Show realistic empty, loading, success, error, disabled, read-only, archived, locked-period, reversed, and offline states when supported by the actual feature.
- Avoid unsupported states such as expense approval if no requirement or implementation supports them.
- Maintain strict owner/business context visibility on operational screens.
- Keep currency and financial metrics semantically distinct. Follow `FIN-REC-001`; do not merge Cash Balance, Operating Surplus, Cash-Basis Net Profit, and Payable Salaries.
- Use explicit confirmations for destructive or irreversible operations.
- Do not introduce networking or cloud dependencies into offline workflows.
- Keep changes focused and update documentation and changelog.

## 9. Acceptance Criteria

A redesign task is complete only when:
- The screen is mapped to a reference image and approved screen specification.
- Visual hierarchy, colors, spacing, card treatment, controls, and navigation follow the reference system.
- All visible actions map to existing approved functionality.
- No unsupported feature or employee imagery is introduced.
- Light/dark behavior and small-screen layout are validated.
- 48 dp minimum touch targets and accessibility requirements pass.
- Existing business behavior remains unchanged and relevant tests pass.
- Typecheck, lint, unit/integration tests, Android build, and defined device checks pass as applicable.
- Screenshot evidence is captured at the target Android size and reviewed.
- Documentation, screen inventory, task tracker, and changelog are updated.

## 10. Approval Gate

**No application implementation starts until the owner approves:**
1. The reference-image mapping and screen scope.
2. The proposed violet visual system and relationship to existing themes.
3. Any shared component or navigation changes.
4. The prioritized implementation plan and acceptance criteria.

After approval, execute one feature group at a time; test and review each group before proceeding.
