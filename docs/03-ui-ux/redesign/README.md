# RUVILO UI Redesign — Agent Entry Point

This directory contains the reference-driven UI redesign plan. Read the files in this exact order before taking action:

1. `REDESIGN-PLAN.md` — scope, source-of-truth hierarchy, analysis requirements, design constraints, acceptance criteria and approval gate.
2. `REDESIGN-RULES.md` — mandatory implementation rules for all agents and developers.
3. `REDESIGN-SKILL.md` — reusable procedure for analyzing, specifying, implementing and validating reference-led screen redesigns.
4. `REDESIGN-WORKFLOW.md` — gated workflow and sequenced task-by-task implementation plan.

## Current status

- Repository analysis: started from the `ui-redesign` branch and documented in the plan; agent must still complete the full exhaustive file-by-file audit and reference-asset registration before implementation.
- Design/implementation plan: drafted.
- App source changes: **none made by these planning documents**.
- Implementation authorization: **not granted by these documents**. Wait for explicit owner approval of reference mapping, theme strategy, component plan and task sequence.

## Before implementation

Read root `AGENTS.md`, `README.md`, `TASKS.md`, `CHANGELOG.md` and the relevant approved docs under `docs/00-project-overview` through `docs/06-release`. Then finish RED-000/RED-001 and obtain approval.

## Reference design baseline

The user's supplied images define a purple/violet gradient header, white rounded surfaces, pale lavender cards/borders, navy text, clear primary/secondary buttons, compact rounded filters and status chips. Employee records must remain text-only: **no employee images, portraits, avatars, initials, or avatar placeholders**.

Approved product behavior remains governed by requirements, decisions, ADRs, domain logic and tests. Visual references do not authorize new business behavior.
