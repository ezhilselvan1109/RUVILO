# RUVILO Design System Specification (Step 8)

**Document Version:** `1.0.0` (`2026-12-03`)  
**Phase / Step:** Phase 3 — Step 8 (`COMPLETED` pending Phase 3 Owner Gate)  
**Target Platform:** Android (`API 26+` / `NFR-COMPAT-001`; baseline compact phone `720×1600` dp-scaled `360×780 dp` e.g., OPPO A16 `CPH2269`)  
**Alignment:** [AppTheme](file:///d:/learning/RUVILO/src/theme/theme.ts), `NFR-USABILITY-001`, `NFR-ACCESSIBILITY-001`, `OD-009`, `OD-010`, `OD-014`, `FIN-REC-001`

---

## 1. Brand Identity & Product Design Philosophy

**RUVILO — "YOUR BUSINESS. ONE PLACE."** is an offline-first multi-business financial and workforce ledger for small and mid-sized business owners. The visual language follows a **Fintech Command-Centre** direction:

1. **Trust & Precision First:** Clear typographic hierarchy, fixed-width tabular numerals (`tabular-nums`) across every currency, date, and count column, and explicit currency/unit labeling (`INR ₹` default per `OD-010`, strictly segregated in multi-business views).
2. **Instant Context Awareness (`NFR-USABILITY-001`):** A persistent **Owner + Business Switcher Pill** stays anchored at the top of operational workspaces with an unmistakable business-accent indicator so owners never record cash, payroll, or attendance into the wrong venture.
3. **Calm Offline-First Honesty:** No deceptive sync spinners. Operational screens affirm local persistence (`Encrypted on Device · Offline Ready`) while Google Drive appears only as an explicit **Manual / Scheduled Snapshot Backup** health badge inside Settings & Backup views.
4. **Clear Metric Separation (`FIN-REC-001`, `NFR-USABILITY-001`):** **Cash Balance** (physical drawer cash across `CASH` inflows minus outflows), **Channel Totals** (`UPI`, `Bank`, `Card`), **Operating Surplus** (total active income minus total active operating and paid salary expenses across all channels), **Cash-Basis Net Profit** (`Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses)`, explicitly labeled as a cash-basis management metric rather than accrual or tax accounting), and **Payable Salaries** (unpaid finalized payroll liability displayed separately) use distinct color roles, badges, and expandable info sheets so they are never conflated.
5. **High-Impact Guardrails & Human-Readable Status Labels:** Irreversible or locked-period operations (Payroll Finalization, Closed Month Unlock, Archive Business, Restore Overwrite) use unmistakable warning banners and confirmation sheets. User-facing pills and badges always render localized human-readable copy (`Active`, `Finalized`, `Partially Paid`, `Open`, `Partially Repaid`, `Closed`, `Succeeded`) instead of raw database enum codes.

---

## 2. Theme Architecture (Dark Ledger Primary + Daylight High-Contrast Light)

RUVILO ships an authoritative **Dark Ledger** theme matching the seeded [AppTheme](file:///d:/learning/RUVILO/src/theme/theme.ts) base (`#0F172A`) and a crisp **Daylight Slate** light theme for bright retail shopfloors, selectable in **Settings** (`System Default | Dark Ledger | Daylight Light`).

### 2.1 Semantic Color Tokens

| Token Path | Dark Ledger (`dark`) | Daylight Light (`light`) | Semantic Usage | WCAG AA Contrast Check |
|---|---|---|---|---|
| `bg.canvas` | `#0F172A` *(Slate 900)* | `#F8FAFC` *(Slate 50)* | Root app background | — |
| `bg.surface` | `#1E293B` *(Slate 800)* | `#FFFFFF` *(Pure White)* | Primary cards, bottom bar, headers | — |
| `bg.surfaceElevated` | `#263349` | `#F1F5F9` *(Slate 100)* | Nested cards, input fills, sheets | — |
| `bg.surfacePressed` | `#334155` *(Slate 700)* | `#E2E8F0` *(Slate 200)* | Active touch feedback / alt surface | — |
| `border.subtle` | `#334155` *(Slate 700)* | `#CBD5E1` *(Slate 300)* | Card hairlines (`1 dp`), dividers | — |
| `border.focus` | `#60A5FA` *(Blue 400)* | `#2563EB` *(Blue 600)* | Active input / keyboard focus ring | — |
| `text.primary` | `#F8FAFC` *(Slate 50)* | `#0F172A` *(Slate 900)* | Headlines, primary totals, labels | `> 15:1` on surface |
| `text.secondary` | `#CBD5E1` *(Slate 300)* | `#475569` *(Slate 600)* | Subtitles, metadata, table rows | `> 7.5:1` on surface |
| `text.muted` | `#94A3B8` *(Slate 400)* | `#64748B` *(Slate 500)* | Captions, placeholders, timestamps | `>= 4.6:1` on canvas |
| `brand.primary` | `#3B82F6` *(Cobalt 500)* | `#2563EB` *(Cobalt 600)* | Primary CTAs, active tabs, links | `4.9:1` / `5.2:1` w/ `#FFFFFF` |
| `brand.primaryContainer` | `#1D4ED826` | `#DBEAFE` | Selected pill background, active chip | — |
| `brand.onPrimary` | `#FFFFFF` | `#FFFFFF` | Text/icons on primary fill | `>= 4.9:1` |
| `status.success` | `#22C55E` *(Emerald 500)* | `#15803D` *(Emerald 700)* | Income inflow, Present, Verified, Paid | `>= 4.8:1` |
| `status.successBg` | `#14532D4D` | `#DCFCE7` | Positive badge/pill surface | — |
| `status.warning` | `#F59E0B` *(Amber 500)* | `#B45309` *(Amber 700)* | Half-day, Partial pay, Restore overwrite | `>= 5.0:1` (use dark text `#0F172A` on Amber fill) |
| `status.warningBg` | `#78350F4D` | `#FEF3C7` | Caution banner surface | — |
| `status.danger` | `#EF4444` *(Red 500)* | `#B91C1C` *(Red 700)* | Expense outflow, Absent, Destructive, Failed | `>= 4.8:1` |
| `status.dangerBg` | `#7F1D1D4D` | `#FEE2E2` | Negative badge / alert surface | — |
| `status.info` | `#38BDF8` *(Sky 400)* | `#0369A1` *(Sky 700)* | Holiday, Drive snapshot metadata, Info tips | `>= 5.2:1` |
| `metric.cash` | `#10B981` *(Emerald 500)* | `#047857` | Physical Cash Balance channel accent | — |
| `metric.upi` | `#8B5CF6` *(Violet 500)* | `#6D28D9` | UPI digital channel accent | — |
| `metric.bank` | `#3B82F6` *(Blue 500)* | `#1D4ED8` | Bank transfer channel accent | — |
| `metric.card` | `#F97316` *(Orange 500)* | `#C2410C` | Card channel accent | — |

> **Accessibility Rule:** Status badges and financial signs **never** rely on color alone—every badge pairs **hue + icon/symbol + explicit label** (e.g., `+ ₹4,250.00 Income`, `− ₹1,800.00 Expense`, `● FINALIZED (Locked)`).

---

## 3. Typography System

Uses Android system UI sans-serif (`Roboto` / `sans-serif`) with `allowFontScaling: true` (tested up to `1.3×` OS font scale) and `fontVariant: ['tabular-nums']` mandatory on all financial figures, dates, employee codes, and counters.

| Role Token | Size (`sp`) | Line Height (`sp`) | Weight | Letter Spacing | Usage |
|---|---|---|---|---|---|
| `display.hero` | `28` | `34` | `700` | `-0.4` | Primary Dashboard Cash Balance / Net Metric KPI |
| `heading.xl` | `22` | `28` | `700` | `-0.2` | Onboarding titles, Backup Vault heading |
| `heading.lg` | `18` | `24` | `700` | `-0.1` | Screen titles, Payroll Period header |
| `heading.md` | `16` | `22` | `600` | `0` | Section headers, Card titles (`CardHeader`) |
| `body.lg` | `15` | `22` | `500` | `0` | Primary list titles, employee names, form values |
| `body.md` | `14` | `20` | `400` | `0` | Descriptions, notes, modal copy, guidance banners |
| `label.md` | `13` | `18` | `600` | `0.2` | Input labels, filter chips, tab badges |
| `caption.sm` | `12` | `16` | `500` | `0.2` | Secondary timestamps, currency tags, payment method pills |
| `overline.xs` | `11` | `14` | `700` | `0.8` | Section eyebrows (e.g., `THIS MONTH · CLOSED`), schema status |

---

## 4. Spacing, Layout Grid, Radius & Elevation

| Category | Tokens (`dp`) | Rules & Viewport Behavior |
|---|---|---|
| **Spacing Scale (`4 dp` grid)** | `xs: 4`, `sm: 8`, `md: 12`, `lg: 16`, `xl: 24`, `2xl: 32`, `3xl: 48` | Preserves seeded `AppTheme.spacing` keys while adding `12 dp` (`compactCardGap`) for dense mobile ledgers. |
| **Screen Padding** | Horizontal `16 dp`, Top `12 dp`, Bottom scroll inset `96 dp` (when FAB present) | Keeps content breathable on `360 dp` (`OPPO A16`) and capped at `maxWidth: 640 dp` centered on tablets/foldables. |
| **Border Radius** | `xs: 4`, `sm: 6`, `md: 10`, `lg: 14`, `xl: 20`, `pill: 999` | Aligns directly with `AppTheme.radius` (`6 / 10 / 14`) plus bottom sheets (`20 top-left/top-right`). |
| **Elevation / Hairlines** | Cards use crisp `1 dp` border (`border.subtle`) over subtle elevation (`elevation: 0` flat cards, `elevation: 4` floating CTA / bottom sheets, `elevation: 8` lock/modal overlays). | Avoids muddy gray shadows in Dark Ledger mode; preserves clean hairline structure at `60 fps` on Helio G35 (`OPPO A16`). |
| **Touch Targets (`NFR-ACCESSIBILITY-001`)** | `minTouchTargetDp: 48` (`>= 48×48 dp`) for **every** tap target (`hitSlop` extends compact badges/icons if visual box < 48 dp). | Minimum `8 dp` vertical/horizontal gap between adjacent destructive and safe actions. |

---

## 5. TypeScript Design Token Contract (`src/theme/tokens.ts` Target Specification)

Phase 4 extends [src/theme/theme.ts](file:///d:/learning/RUVILO/src/theme/theme.ts) without breaking existing `AppTheme` imports:

```ts
export type ThemeMode = 'dark' | 'light';

export interface RuviloDesignTokens {
  mode: ThemeMode;
  colors: {
    background: string;
    surface: string;
    surfaceAlt: string;
    surfaceElevated: string;
    primary: string;
    primaryText: string;
    primarySoft: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    success: string;
    successBg: string;
    warning: string;
    warningBg: string;
    error: string;
    errorBg: string;
    info: string;
    infoBg: string;
    border: string;
    borderFocus: string;
    channels: {
      cash: string;
      upi: string;
      bank: string;
      card: string;
    };
  };
  typography: Record<
    'displayHero' | 'headingXl' | 'headingLg' | 'headingMd' | 'bodyLg' | 'bodyMd' | 'labelMd' | 'captionSm' | 'overlineXs',
    { fontSize: number; lineHeight: number; fontWeight: '400' | '500' | '600' | '700'; letterSpacing: number }
  >;
  spacing: { xxs: 2; xs: 4; sm: 8; mdCompact: 12; md: 16; lg: 24; xl: 32; xxl: 48 };
  radius: { xs: 4; sm: 6; md: 10; lg: 14; xl: 20; pill: 999 };
  minTouchTargetDp: 48;
  motion: {
    fastMs: 120;
    normalMs: 200;
    sheetMs: 260;
    reduceMotionFallback: true;
  };
}
```

---

## 6. Android & Accessibility Checklist

- **Safe Areas & Navigation Bar:** Every screen wraps root inside `SafeAreaView` (`react-native-safe-area-context`) honoring gesture/3-button Android nav insets and display cutouts.
- **Currency & Sign Conventions (`OD-010`):** Amounts format using business currency minor units (`2` decimal places default, Indian lakh/crore or ISO grouping per currency code) and negative/outflow rows show explicit `−` prefix + semantic badge (`Outflow`, `Expense`, `Deduction`).
- **Sensitive Screen Privacy (`security-architecture.md` §6):** App Lock PIN screen, Recovery Key reveal/export modal, and Salary Slip preview request Android `FLAG_SECURE` when enabled in Security Settings.
- **TalkBack / Screen Reader Support:** All icon-only controls (`Back`, `Close`, `Business Switcher`, `Filter`, `Attach Receipt`, `Delete`) require explicit `accessibilityLabel`, `accessibilityRole`, and `accessibilityState` (`disabled`, `selected`, `busy`).
