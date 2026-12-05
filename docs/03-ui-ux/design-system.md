# RUVILO Design System Specification (Step 8 & `RED-002` Violet Light Foundation)

**Document Version:** `2.0.0` (`2026-12-05`; updated under Owner-Approved `RED-002`)  
**Phase / Step:** Phase 3 Step 8 (`COMPLETED`) -> UI Redesign `RED-002` (`COMPLETED`)  
**Target Platform:** Android (`API 26+` / `NFR-COMPAT-001`; baseline compact phone `720×1600` dp-scaled `360×780 dp` e.g., OPPO A16 `CPH2269`)  
**Alignment:** [tokens.ts](file:///d:/learning/RUVILO/src/theme/tokens.ts), [gradients.ts](file:///d:/learning/RUVILO/src/theme/gradients.ts), [theme.ts](file:///d:/learning/RUVILO/src/theme/theme.ts), [REDESIGN-APPROVAL-RECORD.md](file:///d:/learning/RUVILO/docs/03-ui-ux/redesign/REDESIGN-APPROVAL-RECORD.md), `NFR-USABILITY-001`, `NFR-ACCESSIBILITY-001`, `OD-009`, `OD-010`, `OD-014`, `FIN-REC-001`

---

## 1. Brand Identity & Product Design Philosophy

**RUVILO — "YOUR BUSINESS. ONE PLACE."** is an offline-first multi-business financial and workforce ledger for small and mid-sized business owners. The visual language follows a **Fintech Command-Centre** direction:

1. **Trust & Precision First:** Clear typographic hierarchy, fixed-width tabular numerals (`tabular-nums`) across every currency, date, and count column, and explicit currency/unit labeling (`INR ₹` default per `OD-010`, strictly segregated in multi-business views).
2. **Instant Context Awareness (`NFR-USABILITY-001`):** A persistent **Owner + Business Switcher Pill** stays anchored at the top of operational workspaces with an unmistakable business-accent indicator so owners never record cash, payroll, or attendance into the wrong venture.
3. **Calm Offline-First Honesty:** No deceptive sync spinners. Operational screens affirm local persistence (`Encrypted on Device · Offline Ready`) while Google Drive appears only as an explicit **Manual / Scheduled Snapshot Backup** health badge inside Settings & Backup views.
4. **Clear Metric Separation (`FIN-REC-001`, `NFR-USABILITY-001`):** **Cash Balance** (physical drawer cash across `CASH` inflows minus outflows), **Channel Totals** (`UPI`, `Bank`, `Card`), **Operating Surplus** (total active income minus total active operating and paid salary expenses across all channels), **Cash-Basis Net Profit** (`Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses)`, explicitly labeled as a cash-basis management metric rather than accrual or tax accounting), and **Payable Salaries** (unpaid finalized payroll liability displayed separately) use distinct color roles, badges, and expandable info sheets so they are never conflated.
5. **High-Impact Guardrails & Human-Readable Status Labels:** Irreversible or locked-period operations (Payroll Finalization, Closed Month Unlock, Archive Business, Restore Overwrite) use unmistakable warning banners and confirmation sheets. User-facing pills and badges always render localized human-readable copy (`Active`, `Finalized`, `Partially Paid`, `Open`, `Partially Repaid`, `Closed`, `Succeeded`) instead of raw database enum codes.

---

## 2. Theme Architecture (Violet Light Default + Dark Ledger Preserved)

Per Owner-approved `RED-002` (`D1`), RUVILO launches by default in **RUVILO Violet Light** (`VioletLightTokens`, aliased as `DaylightLightTokens` for backward compatibility) matching the supplied purple/lavender/white reference images, while preserving **Dark Ledger** (`DarkLedgerTokens`) as a selectable option in **Settings** (`Theme: Violet Light` / `Theme: Dark Ledger`).

### 2.1 Semantic Color Tokens

| Token Path | Violet Light (`light`, Default) | Dark Ledger (`dark`) | Semantic Usage | WCAG AA Contrast Check (Light) |
|---|---|---|---|---|
| `colors.background` | `#F6F4FC` *(Pale Lavender)* | `#0F172A` *(Slate 900)* | Root app canvas | — |
| `colors.surface` / `card` | `#FFFFFF` *(Pure White)* | `#1E293B` *(Slate 800)* | Primary cards, bottom bar, rounded sheets | — |
| `colors.surfaceElevated` / `inputBackground` | `#F8F7FC` | `#263349` | Nested cards, input fills, info tiles | — |
| `colors.surfaceTint` | `#F3EFFD` | `#1E293B` | Tinted summary blocks & section headers | — |
| `colors.surfacePressed` | `#EDE9FE` | `#334155` | Active touch feedback | — |
| `colors.navigationBackground` | `#FFFFFF` | `#1E293B` | Bottom tab navigation bar | — |
| `colors.border` | `#E5E0F6` | `#334155` | Card hairlines (`1 dp`) | — |
| `colors.divider` | `#ECE8F8` | `#334155` | Key-value row dividers | — |
| `colors.borderFocus` | `#6D28D9` | `#60A5FA` | Active input / keyboard focus ring | — |
| `colors.textPrimary` | `#1E1B4B` *(Deep Navy)* | `#F8FAFC` | Headlines, primary totals, labels | `15.7:1` on white |
| `colors.textSecondary` | `#47456E` | `#CBD5E1` | Subtitles, metadata, table rows | `9.0:1` on white |
| `colors.textMuted` | `#625E84` | `#94A3B8` | Captions, placeholders, timestamps | `>= 5.5:1` on white/canvas |
| `colors.textDisabled` | `#938FB0` | `#64748B` | Disabled input/button labels | — |
| `colors.primary` / `primaryPressed` | `#6D28D9` / `#5B21B6` | `#3B82F6` / `#2563EB` | Primary CTAs, active tabs, links | `7.1:1` w/ `#FFFFFF` |
| `colors.primaryGradient` | `['#4C1D95', '#6D28D9', '#7C3AED']` | `['#0F172A', '#1E293B']` | Gradient headers (`GradientSurface`) | `>= 5.7:1` w/ `#FFFFFF` |
| `colors.secondary` / `secondaryText` | `#EDE9FE` / `#5B21B6` | `#263349` / `#F8FAFC` | Secondary button & selected chip fill | `7.6:1` |
| `colors.primarySoft` | `#EDE9FE` | `#1D4ED838` | Code badges, active filter pills | — |
| `colors.primaryText` | `#FFFFFF` | `#FFFFFF` | Text/icons on primary fill | `7.1:1` |
| `colors.success` / `successBg` | `#15803D` / `#DCFCE7` | `#22C55E` / `#14532D7A` | Income inflow, Present, Verified, Paid | `>= 4.59:1` |
| `colors.warning` / `warningBg` | `#9A4E04` / `#FEF3C7` | `#F59E0B` / `#78350F73` | Half-day, Partial pay, Outstanding | `>= 5.4:1` |
| `colors.error` / `errorBg` | `#B91C1C` / `#FEE2E2` | `#EF4444` / `#7F1D1D73` | Expense outflow, Absent, Destructive | `>= 5.5:1` |
| `colors.info` / `infoBg` | `#4338CA` / `#E0E7FF` | `#38BDF8` / `#0C4A6E73` | Leave/Holiday, Open period, Info tips | `>= 7.0:1` |
| `colors.channels` | `cash:#047857`, `upi:#6D28D9`, `bank:#1D4ED8`, `card:#C2410C` | `cash:#10B981`, `upi:#8B5CF6`, `bank:#3B82F6`, `card:#F97316` | Payment-channel indicator dots | — |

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
| **Spacing Scale (`4 dp` grid)** | `xxs: 2`, `xs: 4`, `sm: 8`, `mdCompact: 12`, `md: 16`, `mdPlus: 20`, `lg: 24`, `xl: 32`, `xlPlus: 40`, `xxl: 48` | Full `4–48 dp` scale preserving existing keys. |
| **Screen Padding** | Horizontal `16 dp`, Top `12 dp`, Bottom scroll inset `96 dp` (when FAB present) | Keeps content breathable on `360 dp` (`OPPO A16`) and capped at `maxWidth: 640 dp` centered on tablets/foldables. |
| **Border Radius** | `xs: 4`, `sm: 6`, `md: 10`, `lg: 14`, `xl: 20`, `pill: 999`; semantic aliases: `small: 8`, `medium: 12`, `large: 16`, `card: 16`, `button: 12`, `input: 12`, `modal: 24` | Aligns backward-compatible `AppTheme.radius` keys with reference card/button/input/sheet geometry. |
| **Elevation / Hairlines** | `elevation.none`, `elevation.card` (`elevation: 2` light / `1` dark), `elevation.sheet` (`elevation: 6`), `elevation.floating` (`elevation: 8`) paired with `1 dp` `border` | Soft violet-tinted shadow in Violet Light; clean hairline structure in Dark Ledger. |
| **Gradient & SVG Icon Foundations** | [GradientSurface.tsx](file:///d:/learning/RUVILO/src/shared/components/GradientSurface.tsx) (`expo-linear-gradient`), [AppIcon.tsx](file:///d:/learning/RUVILO/src/shared/components/AppIcon.tsx) (`react-native-svg`, `20 dp` default, `1.85` stroke) | Shared gradient presets (`header`, `accent`, `subtleSurface`) & consistent stroke iconography. |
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
