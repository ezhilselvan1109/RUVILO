# RUVILO Component Library Specification (`36` Shared Components — Step 12 + `RED-003`)

**Document Version:** `2.0.0` (`2026-12-05`)  
**Phase / Step:** `RED-003` Shared Component Library (`ui-redesign` branch; evolved from Step 12 `19`-component baseline)  
**Target Directory:** `src/shared/components/`  
**Constraints:** Strict TypeScript (`strict: true`, zero `any`), zero hardcoded color hex/rgba literals in `src/shared/components/`, [design-system.md](file:///d:/learning/RUVILO/docs/03-ui-ux/design-system.md) (`VioletLightTokens` default + `DarkLedgerTokens`), Android `>= 48×48 dp` touch target (`NFR-ACCESSIBILITY-001`), ESLint 5-layer isolation (UI components never import repositories directly), and **strictly text-only employee records (no photographs, avatars, initials circles, or avatar placeholders)**.

---

## 1. Component Inventory (`36` Exported Shared Components)

### Original Step 12 Core Components (`19`)

| # | Component | Category | Primary Role | `RED-003` Status / File |
|---|---|---|---|---|
| 1 | `AppButton` | Action | Primary, secondary, tertiary, outline, ghost & destructive actions (`48 dp+`) | Upgraded ([AppButton.tsx](file:///d:/learning/RUVILO/src/shared/components/AppButton.tsx)) |
| 2 | `AppInput` | Form | Validated text/numeric input with focus border, `inputBackground` & error hint | Upgraded ([AppInput.tsx](file:///d:/learning/RUVILO/src/shared/components/AppInput.tsx)) |
| 3 | `CurrencyInput` | Form | Minor-unit integer (`MoneyPaise`) currency input with live grouping | Upgraded ([CurrencyInput.tsx](file:///d:/learning/RUVILO/src/shared/components/CurrencyInput.tsx)) |
| 4 | `DatePickerField` | Form | `YYYY-MM-DD` local business date & `YYYY-MM` picker | Upgraded ([DatePickerField.tsx](file:///d:/learning/RUVILO/src/shared/components/DatePickerField.tsx)) |
| 5 | `SelectDropdown` | Form | Searchable bottom-sheet single selector (`Categories`, `Currency`, `Type`) | Upgraded ([SelectDropdown.tsx](file:///d:/learning/RUVILO/src/shared/components/SelectDropdown.tsx)) |
| 6 | `MetricCard` | Display | Hero cash/profit/KPI card with tints, `AppIcon`, `tabular-nums` & info tip | Upgraded ([MetricCard.tsx](file:///d:/learning/RUVILO/src/shared/components/MetricCard.tsx)) |
| 7 | `ListCard` | Display | Elevated bordered row container (`default`, `tinted`, `outlined`) | Upgraded ([ListCard.tsx](file:///d:/learning/RUVILO/src/shared/components/ListCard.tsx)) |
| 8 | `EmptyState` | Feedback | Centered action-driven empty placeholder with lavender SVG icon badge | Upgraded ([EmptyState.tsx](file:///d:/learning/RUVILO/src/shared/components/EmptyState.tsx)) |
| 9 | `LoadingSkeleton` | Feedback | Smooth placeholder bars matching metric/row/detail card height | Upgraded ([LoadingSkeleton.tsx](file:///d:/learning/RUVILO/src/shared/components/LoadingSkeleton.tsx)) |
| 10 | `ToastBanner` | Feedback | Non-blocking success / warning / offline / error notification banner | Upgraded ([ToastBanner.tsx](file:///d:/learning/RUVILO/src/shared/components/ToastBanner.tsx)) |
| 11 | `ConfirmationModal` | Guardrail | High-impact guardrail dialog (Finalize Payroll, Delete, Overwrite Restore) | Upgraded ([ConfirmationModal.tsx](file:///d:/learning/RUVILO/src/shared/components/ConfirmationModal.tsx)) |
| 12 | `BottomSheetModal` | Overlay | Drag/back-dismissible Android sheet for forms & pickers | Upgraded ([BottomSheetModal.tsx](file:///d:/learning/RUVILO/src/shared/components/BottomSheetModal.tsx)) |
| 13 | `ContextHeader` | Context | Purple gradient top bar displaying active Owner, Business, Currency & Offline state | Upgraded ([ContextHeader.tsx](file:///d:/learning/RUVILO/src/shared/components/ContextHeader.tsx)) |
| 14 | `BusinessSwitcherModal` | Context | Fast `ACTIVE` business switcher (`OD-001` archive aware) | Preserved ([BusinessSwitcherModal.tsx](file:///d:/learning/RUVILO/src/shared/components/BusinessSwitcherModal.tsx)) |
| 15 | `OwnerSwitcherModal` | Context | Multi-owner switcher gating PIN/biometrics before switching | Preserved ([OwnerSwitcherModal.tsx](file:///d:/learning/RUVILO/src/shared/components/OwnerSwitcherModal.tsx)) |
| 16 | `AttendanceRow` | Domain UI | 5-state pill selector (`P/A/H/L/Hol`) + paid toggle + OT chip | Preserved ([AttendanceRow.tsx](file:///d:/learning/RUVILO/src/shared/components/AttendanceRow.tsx)) |
| 17 | `TransactionRow` | Domain UI | Unified Income/Expense/Advance/Payment row with tinted SVG icon box & amount | Upgraded ([TransactionRow.tsx](file:///d:/learning/RUVILO/src/shared/components/TransactionRow.tsx)) |
| 18 | `ReportChartCard` | Visualization | Lightweight View/SVG bar breakdown card (`tabular-nums`) | Preserved ([ReportChartCard.tsx](file:///d:/learning/RUVILO/src/shared/components/ReportChartCard.tsx)) |
| 19 | `AppSwitch` | Form | Accessible `48×48 dp` labeled toggle switch (`OD-009`, `FLAG_SECURE`, `Paid Leave`) | Upgraded ([AppSwitch.tsx](file:///d:/learning/RUVILO/src/shared/components/AppSwitch.tsx)) |

### `RED-002`, `RED-003`, & Infrastructure Additions (`17` Additional Exports)

| # | Component | Group | Primary Role | File |
|---|---|---|---|---|
| 20 | `GradientSurface` | Foundation (`RED-002`) | `expo-linear-gradient` wrapper (`header`, `accent`, `subtleSurface`) | [GradientSurface.tsx](file:///d:/learning/RUVILO/src/shared/components/GradientSurface.tsx) |
| 21 | `AppIcon` | Foundation (`RED-002`) | `react-native-svg` line icon component (`34` typed `AppIconName` glyphs) | [AppIcon.tsx](file:///d:/learning/RUVILO/src/shared/components/AppIcon.tsx) |
| 22 | `GradientHeader` | `RED-003.1` | Purple gradient top header with optional back button (`48×48 dp`), brand mark & slots | [GradientHeader.tsx](file:///d:/learning/RUVILO/src/shared/components/GradientHeader.tsx) |
| 23 | `PageSurface` | `RED-003.2` | Rounded white/canvas sheet surface supporting scroll, keyboard avoidance & sticky footer | [PageSurface.tsx](file:///d:/learning/RUVILO/src/shared/components/PageSurface.tsx) |
| 24 | `SectionHeader` | `RED-003.3` | Section title, subtitle, optional `48×48 dp` info icon & `actionLabel` button | [SectionHeader.tsx](file:///d:/learning/RUVILO/src/shared/components/SectionHeader.tsx) |
| 25 | `IconButton` | `RED-003.4` | Standalone SVG icon button (`header`, `headerTranslucent`, `surface`, `tinted`, `ghost`; `>= 48 dp`) | [IconButton.tsx](file:///d:/learning/RUVILO/src/shared/components/IconButton.tsx) |
| 26 | `SegmentedControl` | `RED-003.6` | Two/multi-segment rounded pill switcher (`tablist`/`tab` roles, `>= 48 dp` height) | [SegmentedControl.tsx](file:///d:/learning/RUVILO/src/shared/components/SegmentedControl.tsx) |
| 27 | `FilterChipGroup` | `RED-003.6` | Horizontally scrollable or wrapped filter chips with optional numeric counts (`>= 48 dp`) | [FilterChipGroup.tsx](file:///d:/learning/RUVILO/src/shared/components/FilterChipGroup.tsx) |
| 28 | `StatusPill` | `RED-003.6` | Semantic rounded pill (`success`, `warning`, `danger`, `info`, `neutral`) with optional `AppIcon` | [StatusPill.tsx](file:///d:/learning/RUVILO/src/shared/components/StatusPill.tsx) |
| 29 | `CodeBadge` | `RED-003.7` | Lavender monospace-aligned code badge (`EMP001`, category/period codes) | [CodeBadge.tsx](file:///d:/learning/RUVILO/src/shared/components/CodeBadge.tsx) |
| 30 | `EmployeeRow` | `RED-003.7` | **Text-only** employee directory/selection card (`CodeBadge` + name + subtitle + `StatusPill`; **no avatars or initials**) | [EmployeeRow.tsx](file:///d:/learning/RUVILO/src/shared/components/EmployeeRow.tsx) |
| 31 | `KeyValueRow` | `RED-003.7` | Structured financial/summary row with `tabular-nums` value tone & optional divider | [KeyValueRow.tsx](file:///d:/learning/RUVILO/src/shared/components/KeyValueRow.tsx) |
| 32 | `SettingsRow` | `RED-003.7` | Icon-prefixed settings navigation/action row (`>= 48 dp`, badge, danger variant, right slot) | [SettingsRow.tsx](file:///d:/learning/RUVILO/src/shared/components/SettingsRow.tsx) |
| 33 | `StateBanner` | `RED-003.9` | Persistent status banner (`offline`, `readonly`, `archived`, `error`, `success`, `info`, `disabled`) | [StateBanner.tsx](file:///d:/learning/RUVILO/src/shared/components/StateBanner.tsx) |
| 34 | `BottomTabBar` | `RED-003.10` | Canonical 5-tab bar (`Home`, `Money`, `Team`, `Reports`, `More`; `>= 48 dp` targets) | [BottomTabBar.tsx](file:///d:/learning/RUVILO/src/shared/components/BottomTabBar.tsx) |
| 35 | `ErrorBoundary` | Infrastructure | Fallback crash boundary UI (`AppTheme`-styled) | [ErrorBoundary.tsx](file:///d:/learning/RUVILO/src/shared/components/ErrorBoundary.tsx) |
| 36 | `LoadingScreen` | Infrastructure | Full-screen startup/migration loader | [LoadingScreen.tsx](file:///d:/learning/RUVILO/src/shared/components/LoadingScreen.tsx) |

---

## 2. Detailed Component Specifications

### 2.1 `AppButton`
- **Props:** `{ title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost'; size?: 'md' | 'lg'; loading?: boolean; disabled?: boolean; leftIcon?: string; fullWidth?: boolean; testID?: string; accessibilityHint?: string }`
- **States:** `default`, `pressed` (`opacity: 0.85` / `surfacePressed`), `loading` (replaces icon/label with `ActivityIndicator` while keeping `minHeight: 48` & `disabled`), `disabled` (`opacity: 0.45`).
- **Accessibility:** `accessibilityRole="button"`, `accessibilityState={{ disabled: disabled || loading, busy: loading }}`, `minHeight: 48 dp` (`lg: 54 dp`), `minWidth: 48 dp`.
- **Example:** `<AppButton title="Finalize Payroll" variant="primary" loading={isFinalizing} onPress={handleConfirm} />`

### 2.2 `AppInput`
- **Props:** `{ label: string; value: string; onChangeText: (text: string) => void; placeholder?: string; error?: string; helperText?: string; required?: boolean; multiline?: boolean; maxLength?: number; keyboardType?: KeyboardTypeOptions; secureTextEntry?: boolean; editable?: boolean; testID?: string }`
- **States:** `default` (`border.subtle`), `focused` (`border.focus` `2 dp`), `error` (`status.danger` border + error icon + inline text), `disabled` / `readOnly` (`opacity: 0.65`, muted fill).
- **Validation Integration:** Accepts Zod field error string directly from form controller; trims leading/trailing validation feedback cleanly on blur.
- **Accessibility:** Associates `accessibilityLabel={required ? "${label}, required" : label}`, `accessibilityHint={error ?? helperText}`, height `>= 52 dp`.

### 2.3 `CurrencyInput`
- **Props:** `{ label: string; amountPaise: number | null; onChangePaise: (paise: number | null) => void; currencyCode: string; minorUnits?: number; allowZero?: boolean; error?: string; editable?: boolean; testID?: string }`
- **States:** Same visual states as `AppInput`; left fixed currency prefix badge (`₹` / `currencyCode`), right numeric alignment, `tabular-nums`, keyboard `decimal-pad`.
- **Validation Rules:** Parses strictly to integer minor units (`MoneyPaise`) with maximum 2 fractional digits (or `minorUnits`), rejecting floating-point drift, NaN, and negative inputs unless explicitly flagged.
- **Example:** `<CurrencyInput label="Basic Salary" currencyCode={business.currencyCode} amountPaise={paise} onChangePaise={setPaise} />`

### 2.4 `DatePickerField`
- **Props:** `{ label: string; valueIsoDate: string; onChangeIsoDate: (isoDate: string) => void; mode?: 'date' | 'month'; minDate?: string; maxDate?: string; error?: string; disabled?: boolean }`
- **States:** `default`, `open` (native Android date dialog or month-grid modal), `error`, `disabled`.
- **Validation:** Emits strict canonical `YYYY-MM-DD` (or `YYYY-MM` for `mode="month"`) validated against `BusinessDate`.
- **Accessibility:** `accessibilityRole="button"`, `accessibilityLabel="${label}, selected date ${formatted}"`, `minHeight: 52 dp`.

### 2.5 `SelectDropdown`
- **Props:** `<T extends string>({ label: string; value: T | null; options: Array<{ label: string; value: T; subtitle?: string; badge?: string }>; onSelect: (val: T) => void; searchable?: boolean; placeholder?: string; error?: string; disabled?: boolean })`
- **States:** Trigger button (`>= 52 dp`), open `BottomSheetModal` with search bar when `options.length > 6`, selected checkmark indicator, disabled state.
- **Accessibility:** Trigger `accessibilityRole="combobox"` / `button`; option items `minHeight: 52 dp`, `accessibilityState={{ selected }}`.

### 2.6 `MetricCard`
- **Props:** `{ title: string; formattedAmount: string; subtitle?: string; badgeText?: string; badgeTone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral'; accentColor?: string; onInfoPress?: () => void; onPress?: () => void; compact?: boolean }`
- **States:** `default`, `pressed` (when `onPress` provided), `loading` (delegates to `LoadingSkeleton`).
- **Usability (`NFR-USABILITY-001`, `FIN-REC-001`):** Optional `?` info button triggers explainer popover clarifying **Cash Balance vs Operating Surplus vs Cash-Basis Net Profit (`Total Active Income − (Non-Salary Operating Expenses + Paid Salary Expenses)`) vs Payable Salaries**. Explicitly states Cash-Basis Net Profit is a cash-basis management metric, not accrual or tax accounting. Always sets `fontVariant: ['tabular-nums']`.

### 2.7 `ListCard`
- **Props:** `{ children: ReactNode; onPress?: () => void; onLongPress?: () => void; selected?: boolean; disabled?: boolean; padding?: 'sm' | 'md'; accessibilityLabel?: string }`
- **States:** `default` (`bg.surface`, `1 dp border.subtle`), `pressed`, `selected` (`border.focus` + `primaryContainer` tint).

### 2.8 `EmptyState` *(Evolved from seeded component)*
- **Props:** `{ title: string; description: string; iconName?: string; actionLabel?: string; onAction?: () => void; secondaryActionLabel?: string; onSecondaryAction?: () => void }`
- **States:** Responsive centered card fitting both full screen and inline tab views.

### 2.9 `LoadingSkeleton`
- **Props:** `{ variant: 'metric' | 'listRow' | 'detail'; count?: number }`
- **Motion:** Static subtle contrast pulse (`opacity 0.45 <-> 0.8`) honoring OS reduce-motion settings so scrolling remains smooth on Helio G35.

### 2.10 `ToastBanner`
- **Props:** `{ visible: boolean; tone: 'success' | 'warning' | 'error' | 'info' | 'offline'; title: string; message?: string; actionLabel?: string; onAction?: () => void; onDismiss?: () => void; durationMs?: number }`
- **Accessibility:** Announces dynamically via `accessibilityLiveRegion="polite"` (`assertive` for `error`).

### 2.11 `ConfirmationModal`
- **Props:** `{ visible: boolean; tone: 'warning' | 'danger' | 'info'; title: string; description: string; bulletWarnings?: string[]; requireCheckboxText?: string; confirmLabel: string; cancelLabel?: string; loading?: boolean; onConfirm: () => void; onCancel: () => void }`
- **Guardrail Enforcement:** Used for Payroll Finalization (`OD-002`), Archive Business (`OD-001`), Closed Month Unlock (`OD-007`), Older Snapshot Restore Overwrite (`OD-008`), and Credential Rotation (`OD-013`). Optional confirmation checkbox locks primary button until ticked.

### 2.12 `BottomSheetModal`
- **Props:** `{ visible: boolean; title: string; subtitle?: string; onClose: () => void; children: ReactNode; maxHeightRatio?: number }`
- **States:** Slides up `260 ms` respecting `SafeAreaView` bottom inset and Android hardware back press. Close `[X]` button guaranteed `48×48 dp`.

### 2.13 `ContextHeader` *(Evolved from seeded component)*
- **Props:** `{ onPressOwnerSwitcher: () => void; onPressBusinessSwitcher: () => void; showOfflineBadge?: boolean }`
- **Behavior:** Reads active owner, business, and currency from `useSessionStore`. Uses distinct interactive pills (`>= 48 dp` height) for quick switching (`NFR-USABILITY-001`). Shows warning color when zero active business is selected.

### 2.14 `BusinessSwitcherModal`
- **Props:** `{ visible: boolean; onClose: () => void; onCreateBusiness: () => void }`
- **Behavior:** Lists `ACTIVE` businesses for `activeOwnerId` only (`FR-OWNER-004`). Includes toggle for Archived view (`OD-001` read-only label) and dispatches `SessionStore.setActiveBusiness(...)` + navigation stack reset guard.

### 2.15 `OwnerSwitcherModal`
- **Props:** `{ visible: boolean; onClose: () => void; onCreateOwner: () => void; onRequirePinChallenge: (ownerId: string) => void }`
- **Behavior:** Lists local owners (`FR-OWNER-003`). Selecting a PIN-locked owner triggers `AppLockModal` verification before changing `activeOwnerId`.

### 2.16 `AttendanceRow`
- **Props:** `{ employeeName: string; employeeCode: string; status: 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LEAVE' | 'HOLIDAY' | null; isPaid: boolean; overtimeMinutes: number; isLockedPeriod?: boolean; onSelectStatus: (status: AttendanceStatus) => void; onTogglePaidLeave: (paid: boolean) => void; onEditOvertime: () => void }`
- **States:** Unmarked, Marked (color + text code pill `P` / `A` / `H` / `L` / `Hol`), Locked Period (`isLockedPeriod` displays subtle lock indicator triggering `OD-002` correction modal). Every status pill `>= 48×48 dp` with `4 dp` spacing.

### 2.17 `TransactionRow`
- **Props:** `{ title: string; categoryName: string; dateIso: string; amountPaise: number; currencyCode: string; direction: 'INFLOW' | 'OUTFLOW'; paymentMethod: 'CASH' | 'UPI' | 'BANK' | 'CARD'; statusBadge?: 'REVERSED' | 'SALARY_LINKED' | 'CLOSED_MONTH' | 'HAS_RECEIPT'; onPress: () => void }`
- **Formatting:** Tabular currency alignment (`+ ₹12,400.00` green / `− ₹2,180.00` red), channel color dot, human-readable status pill (`Reversed`, `Salary Payout`, `Closed Month`, `Receipt`), and struck-through mute styling if reversed.

### 2.18 `ReportChartCard`
- **Props:** `{ title: string; subtitle?: string; currencyCode: string; series: Array<{ label: string; valuePaise: number; color: string }>; chartType: 'horizontalBar' | 'comparisonPair'; emptyMessage: string }`
- **Offline Rendering:** Pure RN/SVG lightweight bar geometry needing zero webviews or external chart CDNs (`NFR-OFFLINE-001`).

### 2.19 `AppSwitch`
- **Props:** `{ label: string; description?: string; value: boolean; onValueChange: (next: boolean) => void; disabled?: boolean; testID?: string }`
- **Accessibility:** Full row clickable (`minHeight: 56 dp`), `accessibilityRole="switch"`, `accessibilityState={{ checked: value, disabled }}`.

---

## 3. `RED-002` & `RED-003` Shared Component Specifications (`src/shared/components/`)

1. **`GradientSurface` & `AppIcon` (`RED-002`):**
   - `GradientSurface`: `{ preset?: 'header' | 'accent' | 'subtleSurface'; start?; end?; style?; children; testID? }` rendering `expo-linear-gradient` bound to active theme tokens.
   - `AppIcon`: `{ name: AppIconName; size?: number; color?: string; strokeWidth?: number; accessibilityLabel?; testID? }` supporting `34` typed SVG line glyphs.
2. **`GradientHeader` (`RED-003.1`):**
   - Props: `{ title: string; subtitle?: string; showBrandMark?: boolean; onBack?: () => void; backAccessibilityLabel?: string; rightSlot?: ReactNode; children?: ReactNode; includeTopSafeArea?: boolean; overlapBottom?: boolean; testID?: string }`
   - Back action uses `48×48 dp` `Pressable` with `AppIcon('arrowLeft')` and `accessibilityRole="button"`.
3. **`PageSurface` (`RED-003.2`):**
   - Props: `{ children: ReactNode; scrollable?: boolean; keyboardAware?: boolean; overlapHeader?: boolean; surfaceTone?: 'background' | 'surface'; stickyFooter?: ReactNode; safeBottom?: boolean; contentContainerStyle?; style?; testID? }`
   - Provides white rounded top-edge sheet (`radius.sheet`) or `#F6F4FC` canvas backing and safe-area sticky footer bar.
4. **`SectionHeader` (`RED-003.3`):**
   - Props: `{ title: string; subtitle?: string; actionLabel?: string; onAction?: () => void; onInfoPress?: () => void; infoAccessibilityLabel?: string; rightSlot?: ReactNode; testID?: string }` (`>= 48 dp` info and action buttons).
5. **`IconButton` (`RED-003.4`):**
   - Props: `{ icon: AppIconName; accessibilityLabel: string; accessibilityHint?: string; onPress: () => void; variant?: 'header' | 'headerTranslucent' | 'surface' | 'tinted' | 'ghost'; size?: number; iconSize?: number; iconColor?: string; disabled?: boolean; loading?: boolean; testID?: string }` (`minWidth/minHeight >= 48 dp`).
6. **`SegmentedControl`, `FilterChipGroup`, `StatusPill` (`RED-003.6`):**
   - `SegmentedControl<T>`: `{ options: Array<{ label: string; value: T; disabled?: boolean; testID?: string }>; value: T; onChange: (value: T) => void; disabled?: boolean; testID?: string }` (`tablist` / `tab`, `>= 48 dp`).
   - `FilterChipGroup<T>`: `{ options: Array<{ label: string; value: T; count?: number; disabled?: boolean; testID?: string }>; value: T; onChange: (value: T) => void; scrollable?: boolean; testID?: string }` (`>= 48 dp` height).
   - `StatusPill`: `{ label: string; tone?: UiStatusTone; prefixSymbol?: string; iconName?: AppIconName; testID?: string }`.
7. **`CodeBadge`, `EmployeeRow`, `KeyValueRow`, `SettingsRow` (`RED-003.7`):**
   - `CodeBadge`: `{ code: string; inactive?: boolean; testID?: string }` with `tabular-nums`.
   - `EmployeeRow`: `{ employeeCode: string; fullName: string; subtitle?: string; metadataLine?: string; statusLabel: string; statusTone?: UiStatusTone; inactive?: boolean; onPress: () => void; testID?: string }` — **strictly text-only layout (`CodeBadge` + name + subtitle + `StatusPill`; no photos, avatars, initials circles, or avatar placeholders)**.
   - `KeyValueRow`: `{ label: string; value?: string; valueTone?: 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'muted'; rightSlot?: ReactNode; showDivider?: boolean; boldValue?: boolean; testID?: string }`.
   - `SettingsRow`: `{ icon: AppIconName; title: string; subtitle?: string; badgeText?: string; badgeTone?: UiStatusTone; danger?: boolean; rightSlot?: ReactNode; onPress?: () => void; disabled?: boolean; testID?: string }` (`>= 48 dp`).
8. **`StateBanner` (`RED-003.9`):**
   - Props: `{ kind: 'offline' | 'readonly' | 'archived' | 'error' | 'success' | 'info' | 'disabled'; title: string; description?: string; actionLabel?: string; onAction?: () => void; testID?: string }`.
9. **`BottomTabBar` (`RED-003.10` -> Wired in `RED-004`):**
   - Props: `{ activeTab: MainTabKey; onSelectTab: (tab: MainTabKey) => void; includeBottomSafeArea?: boolean; testID?: string }`.
   - Renders `CANONICAL_BOTTOM_TABS` (`Home`, `Money`, `Team`, `Reports`, `More`) strictly preserving navigation contracts (`src/navigation/types.ts`), with `48 dp+` touch targets, `AppIcon`, and active `primarySoft` highlight. Wired into [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx) during `RED-004`.
