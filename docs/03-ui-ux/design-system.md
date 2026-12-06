# RUVILO Design System Specification

- **Document Version:** `3.0.0` (`2026-12-06`; synchronized under `RED-015`)
- **Phase / Gate:** `RED-002` Foundation through `RED-014` QA (`OWNER_APPROVED`) -> `RED-015` Documentation Sync
- **Target Platform:** Android (`API 26+` / `NFR-COMPAT-001`; compact phone baseline `360×780 dp` e.g., OPPO A16 `CPH2269`)
- **Source of Truth:** [tokens.ts](../../src/theme/tokens.ts), [gradients.ts](../../src/theme/gradients.ts), [theme.ts](../../src/theme/theme.ts), [GradientSurface.tsx](../../src/shared/components/GradientSurface.tsx), [AppIcon.tsx](../../src/shared/components/AppIcon.tsx), [REDESIGN-APPROVAL-RECORD.md](redesign/REDESIGN-APPROVAL-RECORD.md)
- **Policy Alignment:** `NFR-USABILITY-001`, `NFR-ACCESSIBILITY-001`, `OD-009`, `OD-010`, `OD-014`, `FIN-REC-001`, `D1–D5`

---

## 1. Product Visual Direction & Guardrails

**RUVILO** is an offline-first multi-owner, multi-business financial and workforce ledger for Android. All styling follows the owner-approved **Violet Light** (`light`, default) and **Dark Ledger** (`dark`) system verified in `RED-002`–`RED-014`:

1. **Numeric & Financial Precision (`FIN-REC-001`):** Tabular numerals (`fontVariant: ['tabular-nums']`) and explicit currency formatting (`INR ₹` default per `OD-010`, strictly currency-segregated) apply across all monetary displays, counts, dates, and employee codes. **Cash Balance**, **Operating Surplus**, **Cash-Basis Net Profit**, and **Payable Salaries (Shown Separately)** remain visually distinct and never conflated.
2. **Active Tenant Context (`NFR-USABILITY-001`):** Operational workspaces surface the active Owner and Business via `ContextHeader` pills so multi-owner and multi-business operations remain unambiguous and strictly isolated.
3. **Offline-First Honesty (`D5`):** UI badges affirm local encrypted persistence (`Offline · Encrypted`, `Offline Ready · Encrypted`). Real-time cloud sync spinners or live Drive persistence claims are never shown; Google Drive backup/restore UI (`W4-F12`) remains `NOT_IMPLEMENTED`.
4. **Text-Only Employee Presentation (`D3`):** Employees are identified strictly by employee code (`CodeBadge`), full name, role title, and human-readable status pills (`Active`, `Inactive`) — zero employee photos, profile pictures, avatars, or initials circles.
5. **Human-Readable Labels (`Rule 14`):** All visible badges and status rows display localized human-readable copy (`Active`, `Draft`, `Finalized`, `Partially Paid`, `Open`, `Closed`, `Reopened`, `Reversed`, `Archived`) rather than raw enum codes.

---

## 2. Theme Architecture (`Violet Light` Default + `Dark Ledger`)

Configured in [theme.ts](../../src/theme/theme.ts), [App.tsx](../../src/app/App.tsx), and [ApplicationSettingsRepository.ts](../../src/features/settings/repositories/ApplicationSettingsRepository.ts):

- **Default Theme (`Violet Light`):** `VioletLightTokens` (`mode: 'light'`, also exported as `DaylightLightTokens` for backward compatibility; `AppTheme = VioletLightTokens`). Fresh installations launch in `light` mode unless the user switches theme.
- **Secondary Theme (`Dark Ledger`):** `DarkLedgerTokens` (`mode: 'dark'`), toggled in [SettingsHubScreen.tsx](../../src/features/settings/screens/SettingsHubScreen.tsx) via `SegmentedControl` (`Violet Light` | `Dark Ledger`) and persisted offline per device installation.
- **Dual-Theme Consumption:** All `29` active screen/navigation shell files call `useAppTheme()` and enforce **zero hardcoded hex/rgba color literals** outside [tokens.ts](../../src/theme/tokens.ts) and [gradients.ts](../../src/theme/gradients.ts).

### 2.1 Color Tokens ([tokens.ts](../../src/theme/tokens.ts))

| Token Path | Violet Light (`light`, Default) | Dark Ledger (`dark`) | Semantic Usage |
|---|---|---|---|
| `colors.background` | `#F6F4FC` | `#0F172A` | Root app & scrollable screen canvas |
| `colors.surface` | `#FFFFFF` | `#1E293B` | Primary cards, bottom bar, modal sheets |
| `colors.surfaceAlt` | `#EFEBFB` | `#334155` | Secondary containers & inactive chips |
| `colors.surfaceElevated` | `#F8F7FC` | `#263349` | Nested summary tiles & detail panels |
| `colors.surfacePressed` | `#EDE9FE` | `#334155` | Active touch press state |
| `colors.surfaceTint` | `#F3EFFD` | `#1E293B` | Tinted sections & card headers |
| `colors.card` | `#FFFFFF` | `#1E293B` | Backward-compatible card fill alias |
| `colors.inputBackground` | `#F8F7FC` | `#263349` | Input boxes & dropdown triggers |
| `colors.navigationBackground` | `#FFFFFF` | `#1E293B` | Bottom tab navigation bar (`BottomTabBar`) |
| `colors.primary` | `#6D28D9` | `#3B82F6` | Primary CTAs, selected tabs, focus rings |
| `colors.primaryPressed` | `#5B21B6` | `#2563EB` | Pressed primary CTA fill |
| `colors.primaryGradient` | `['#4C1D95', '#6D28D9', '#7C3AED']` | `['#0F172A', '#1E293B']` | Header & accent gradients (`GradientSurface`) |
| `colors.primaryText` | `#FFFFFF` | `#FFFFFF` | Text/icons on primary fill |
| `colors.primarySoft` | `#EDE9FE` | `rgba(29, 78, 216, 0.22)` | Active tab pill, `CodeBadge`, soft icon boxes |
| `colors.secondary` | `#EDE9FE` | `#263349` | Secondary CTA fill |
| `colors.secondaryText` | `#5B21B6` | `#F8FAFC` | Secondary CTA text |
| `colors.textPrimary` | `#1E1B4B` | `#F8FAFC` | Primary headings, amounts, labels |
| `colors.textSecondary` | `#47456E` | `#CBD5E1` | Subtitles, row metadata, body copy |
| `colors.textMuted` | `#625E84` | `#94A3B8` | Helper copy, timestamps, placeholders |
| `colors.textDisabled` | `#938FB0` | `#64748B` | Disabled labels |
| `colors.headerText` | `#FFFFFF` | `#F8FAFC` | Gradient header title & controls |
| `colors.headerSubtext` | `rgba(255, 255, 255, 0.86)` | `#CBD5E1` | Gradient header subtitle |
| `colors.headerSurface` | `rgba(255, 255, 255, 0.18)` | `#263349` | Translucent header pills (`ContextHeader`, `IconButton`) |
| `colors.headerBorder` | `rgba(255, 255, 255, 0.28)` | `#334155` | Hairline border inside header pills |
| `colors.success` / `successBg` | `#15803D` / `#DCFCE7` | `#22C55E` / `rgba(20, 83, 45, 0.48)` | Income inflow, Present, Verified, Paid |
| `colors.warning` / `warningBg` | `#9A4E04` / `#FEF3C7` | `#F59E0B` / `rgba(120, 53, 15, 0.45)` | Half-day, Partial pay, Payable liability, Outstanding |
| `colors.error` / `errorBg` | `#B91C1C` / `#FEE2E2` | `#EF4444` / `rgba(127, 29, 29, 0.45)` | Expense outflow, Absent, Destructive alerts |
| `colors.info` / `infoBg` | `#4338CA` / `#E0E7FF` | `#38BDF8` / `rgba(12, 74, 110, 0.45)` | Info callouts, Leave/Holiday, Cash-Basis Profit |
| `colors.border` | `#E5E0F6` | `#334155` | Standard `1 dp` card & button border |
| `colors.divider` | `#ECE8F8` | `#334155` | Row separators (`KeyValueRow`) |
| `colors.borderFocus` | `#6D28D9` | `#60A5FA` | Active input border (`2 dp`) |
| `colors.overlayScrim` | `rgba(30, 27, 75, 0.48)` | `rgba(2, 6, 23, 0.72)` | `BottomSheetModal` / `ConfirmationModal` backdrop |
| `colors.channels.cash` | `#047857` | `#10B981` | Cash payment channel indicator |
| `colors.channels.upi` | `#6D28D9` | `#8B5CF6` | UPI payment channel indicator |
| `colors.channels.bank` | `#1D4ED8` | `#3B82F6` | Bank payment channel indicator |
| `colors.channels.card` | `#C2410C` | `#F97316` | Card payment channel indicator |

---

## 3. Typography System

All text uses Android system UI fonts with OS scaling (`allowFontScaling` default) and `fontVariant: ['tabular-nums']` applied to amounts, codes, dates, and counters. Minimum readable metadata size is `11 sp` (`overlineXs`).

| Token Key (Canonical / Alias) | Size (`sp`) | Line Height (`sp`) | Weight | Letter Spacing | Intended Usage |
|---|---|---|---|---|---|
| `displayHero` / `display` | `28` | `34` | `700` | `-0.4` | Hero Cash Balance & headline totals |
| `headingXl` / `h1` | `22` | `28` | `700` | `-0.2` | Onboarding & major modal titles |
| `headingLg` / `h2` | `18` | `24` | `700` | `-0.1` | Screen titles (`GradientHeader`), Payroll period headers |
| `headingMd` / `h3` | `16` | `22` | `600` | `0` | Section headers (`SectionHeader`), Card headers |
| `bodyLg` / `body` | `15` | `22` | `500` | `0` | Primary list row titles, employee names, form values |
| `bodyMd` / `bodySmall` | `14` | `20` | `400` | `0` | Body copy, subtitles, banner descriptions |
| `labelMd` / `label` | `13` | `18` | `600` | `0.2` | Input labels, filter chips, small badges |
| `captionSm` / `caption` | `12` | `16` | `500` | `0.2` | Timestamps, secondary metadata, tab bar labels |
| `overlineXs` | `11` | `14` | `700` | `0.8` | Eyebrow labels, uppercase tile headings |
| `button` | `15` | `20` | `600` | `0.1` | `AppButton` labels |

---

## 4. Spacing, Radius, Elevation & Motion (`4 dp` Grid)

| Scale | Implemented Values (`tokens.ts`) |
|---|---|
| **`spacing`** | `xxs: 2`, `xs: 4`, `sm: 8`, `mdCompact: 12`, `md: 16`, `mdPlus: 20`, `lg: 24`, `xl: 32`, `xlPlus: 40`, `xxl: 48` |
| **`radius`** | Base: `xs: 4`, `sm: 6`, `md: 10`, `lg: 14`, `xl: 20`, `pill: 999`; Semantic aliases: `small: 8`, `medium: 12`, `large: 16`, `card: 16`, `button: 12`, `input: 12`, `modal: 24` |
| **`elevation.none`** | `{ shadowOpacity: 0, shadowRadius: 0, elevation: 0 }` |
| **`elevation.card`** | Light: `shadowColor: '#4C1D95'`, offset `(0, 2)`, opacity `0.06`, radius `6`, `elevation: 2` · Dark: `shadowColor: '#000000'`, offset `(0, 1)`, opacity `0.16`, radius `3`, `elevation: 1` |
| **`elevation.sheet`** | Light: `shadowColor: '#1E1B4B'`, offset `(0, -2)`, opacity `0.12`, radius `12`, `elevation: 6` · Dark: `shadowColor: '#000000'`, offset `(0, 4)`, opacity `0.3`, radius `10`, `elevation: 6` |
| **`elevation.floating`** | Light: `shadowColor: '#4C1D95'`, offset `(0, 4)`, opacity `0.14`, radius `10`, `elevation: 8` · Dark: `shadowColor: '#000000'`, offset `(0, 6)`, opacity `0.35`, radius `12`, `elevation: 8` |
| **`minTouchTargetDp`** | `48` |
| **`motion`** | `{ fastMs: 120, normalMs: 200, sheetMs: 260, reduceMotionFallback: true }` (`LoadingSkeleton` checks `AccessibilityInfo.isReduceMotionEnabled()`) |

---

## 5. Gradients & Vector Iconography

### 5.1 Gradients ([gradients.ts](../../src/theme/gradients.ts) & [GradientSurface.tsx](../../src/shared/components/GradientSurface.tsx))

`getGradientConfig(tokens, preset)` resolves three presets backed by `expo-linear-gradient`:
- `'header'`: `tokens.colors.primaryGradient` diagonally `(0, 0) -> (1, 1)` for `ContextHeader`, `GradientHeader`, and `OnboardingScreen`.
- `'accent'`: Last two stops of `primaryGradient` (or `[primary, primaryPressed]`) diagonally `(0, 0) -> (1, 1)`.
- `'subtleSurface'`: Vertical `[surface, surfaceTint]` from `(0, 0) -> (0, 1)`.

### 5.2 SVG Icon System ([AppIcon.tsx](../../src/shared/components/AppIcon.tsx))

`AppIcon` renders clean stroke icons (`default size = 20`, `default strokeWidth = 1.85`, theme-aware `color`) via `react-native-svg` across **`34` typed `AppIconName` glyphs**:
`home`, `wallet`, `users`, `chart`, `more`, `settings`, `calendar`, `payroll`, `arrowLeft`, `chevronRight`, `chevronLeft`, `chevronDown`, `plus`, `close`, `check`, `search`, `filter`, `edit`, `trash`, `lock`, `fingerprint`, `shield`, `eye`, `eyeOff`, `cloudUpload`, `download`, `share`, `info`, `warning`, `building`, `user`, `paperclip`, `sliders`, `refresh`.

---

## 6. Accessibility Requirements & Shared UI Patterns

1. **Minimum Touch Targets (`>= 48×48 dp`):** Every button, header icon action, tab item, dropdown row, filter chip, segmented option, picker field, and switch row enforces `minHeight >= tokens.minTouchTargetDp` (`48`).
2. **Screen Reader & State Parity:** Interactive controls provide `accessibilityRole`, `accessibilityLabel`, and `accessibilityState` (`disabled`, `selected`, `checked`, `busy`). Badges pair hue + icon/prefix symbol + human-readable text.
3. **Android Privacy & Keyboard Safety:** Sensitive views (`AppLockScreen`, `SalarySlipScreen`) integrate Android `FLAG_SECURE`; scrollable screens and forms use `PageSurface` (`keyboardAware`, `stickyFooter`) and `BottomSheetModal` (`KeyboardAvoidingView` + safe-area insets + `BackHandler`).
4. **Screen Anatomy:** Stack screens use `GradientHeader` (`includeTopSafeArea`, `overlapBottom`) paired with a curved `PageSurface` (`radius.modal`); tab roots render inside `WorkspaceShellScreen` with `ContextHeader` + curved workspace canvas + canonical 5-tab `BottomTabBar` (`Home`, `Money`, `Team`, `Reports`, `More`).
