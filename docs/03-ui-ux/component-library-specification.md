# RUVILO Component Library Specification

- **Document Version:** `3.0.0` (`2026-12-06`; verified & synchronized under `RED-015`)
- **Phase / Gate:** `RED-003`–`RED-014` (`OWNER_APPROVED`) -> `RED-015` Documentation Sync
- **Target Directory:** `src/shared/components/` (`36` exported runtime components & constants)
- **Compliance:** Strict TypeScript (`strict: true`, zero `any`), `0` hardcoded hex/rgba color literals in `src/shared/components/`, [design-system.md](design-system.md) (`VioletLightTokens` default + `DarkLedgerTokens`), `>= 48×48 dp` touch targets (`NFR-ACCESSIBILITY-001`), ESLint 5-layer isolation, and **strictly text-only employee rows (no photographs, avatars, initials circles, or avatar placeholders)**.

---

## 1. Shared Component Inventory (`36` Exports in [index.ts](../../src/shared/components/index.ts))

### Core Primitives (`19`)

| # | Component | Category | Primary Role | Status & Source File |
|---|---|---|---|---|
| 1 | `AppButton` | Action | Primary, secondary, tertiary, outline, destructive & ghost CTAs (`>= 48 dp`) | Implemented ([AppButton.tsx](../../src/shared/components/AppButton.tsx)) |
| 2 | `AppInput` | Form | Validated text/numeric input with adornments, focus border & error hint | Implemented ([AppInput.tsx](../../src/shared/components/AppInput.tsx)) |
| 3 | `CurrencyInput` | Form | Minor-unit integer (`MoneyPaise`) currency input with live formatting | Implemented ([CurrencyInput.tsx](../../src/shared/components/CurrencyInput.tsx)) |
| 4 | `DatePickerField` | Form | `YYYY-MM-DD` local business date & `YYYY-MM` month picker modal | Implemented ([DatePickerField.tsx](../../src/shared/components/DatePickerField.tsx)) |
| 5 | `SelectDropdown` | Form | Searchable bottom-sheet selector (`Categories`, `Currency`, `Employees`) | Implemented ([SelectDropdown.tsx](../../src/shared/components/SelectDropdown.tsx)) |
| 6 | `MetricCard` | Display | Hero cash/profit/KPI card with tints, `AppIcon`, `tabular-nums` & info trigger | Implemented ([MetricCard.tsx](../../src/shared/components/MetricCard.tsx)) |
| 7 | `ListCard` | Display | Elevated/bordered card container (`default`, `tinted`, `outlined`) | Implemented ([ListCard.tsx](../../src/shared/components/ListCard.tsx)) |
| 8 | `EmptyState` | Feedback | Centered action-driven empty placeholder with lavender SVG icon badge | Implemented ([EmptyState.tsx](../../src/shared/components/EmptyState.tsx)) |
| 9 | `LoadingSkeleton` | Feedback | Contrast pulse placeholder (`metric`, `listRow`, `detail`; reduce-motion safe) | Implemented ([LoadingSkeleton.tsx](../../src/shared/components/LoadingSkeleton.tsx)) |
| 10 | `ToastBanner` | Feedback | Non-blocking success / warning / error / info / offline alert banner | Implemented ([ToastBanner.tsx](../../src/shared/components/ToastBanner.tsx)) |
| 11 | `ConfirmationModal` | Guardrail | High-impact guardrail dialog (Finalize Payroll, Archive, Unlock, Reset) | Implemented ([ConfirmationModal.tsx](../../src/shared/components/ConfirmationModal.tsx)) |
| 12 | `BottomSheetModal` | Overlay | Portal-hosted, LIFO BackHandler-safe Android bottom sheet (+ `BottomSheetPortalProvider`) | Implemented ([BottomSheetModal.tsx](../../src/shared/components/BottomSheetModal.tsx)) |
| 13 | `ContextHeader` | Context | Purple gradient top header with Owner/Business switchers & `Offline · Encrypted` pill | Implemented ([ContextHeader.tsx](../../src/shared/components/ContextHeader.tsx)) |
| 14 | `BusinessSwitcherModal` | Context | Active-owner `ACTIVE` business switcher (`OD-001` archive aware + search) | Implemented ([BusinessSwitcherModal.tsx](../../src/shared/components/BusinessSwitcherModal.tsx)) |
| 15 | `OwnerSwitcherModal` | Context | Multi-owner switcher gating PIN/biometric verification & search | Implemented ([OwnerSwitcherModal.tsx](../../src/shared/components/OwnerSwitcherModal.tsx)) |
| 16 | `AttendanceRow` | Domain UI | 5-state pill row (`P/A/H/L/Hol`) + Paid Leave toggle + OT chip + `CodeBadge` | Implemented ([AttendanceRow.tsx](../../src/shared/components/AttendanceRow.tsx)) |
| 17 | `TransactionRow` | Domain UI | Unified Income/Expense/Advance/Payment row with channel dot & `tabular-nums` | Implemented ([TransactionRow.tsx](../../src/shared/components/TransactionRow.tsx)) |
| 18 | `ReportChartCard` | Visualization | Offline View/SVG bar breakdown (`horizontalBar`, `comparisonPair`) | Implemented ([ReportChartCard.tsx](../../src/shared/components/ReportChartCard.tsx)) |
| 19 | `AppSwitch` | Form | Accessible `>= 56 dp` labeled toggle switch (`OD-009`, `FLAG_SECURE`, etc.) | Implemented ([AppSwitch.tsx](../../src/shared/components/AppSwitch.tsx)) |

### Foundation, Redesign & Infrastructure Exports (`17`)

| # | Export | Group | Primary Role | Status & Source File |
|---|---|---|---|---|
| 20 | `GradientSurface` | `RED-002` | `expo-linear-gradient` container (`header`, `accent`, `subtleSurface`) | Implemented ([GradientSurface.tsx](../../src/shared/components/GradientSurface.tsx)) |
| 21 | `AppIcon` | `RED-002` | `react-native-svg` line icon (`34` typed `AppIconName` glyphs) | Implemented ([AppIcon.tsx](../../src/shared/components/AppIcon.tsx)) |
| 22 | `GradientHeader` | `RED-003.1` | Purple gradient top header with optional `48×48 dp` back control & right slot | Implemented ([GradientHeader.tsx](../../src/shared/components/GradientHeader.tsx)) |
| 23 | `PageSurface` | `RED-003.2` | Curved sheet/canvas wrapper with scroll, keyboard avoidance & sticky footer | Implemented ([PageSurface.tsx](../../src/shared/components/PageSurface.tsx)) |
| 24 | `SectionHeader` | `RED-003.3` | Section title, subtitle, optional info button (`>= 48 dp`) & action link | Implemented ([SectionHeader.tsx](../../src/shared/components/SectionHeader.tsx)) |
| 25 | `IconButton` | `RED-003.4` | Standalone icon action (`header`, `headerTranslucent`, `surface`, `tinted`, `ghost`) | Implemented ([IconButton.tsx](../../src/shared/components/IconButton.tsx)) |
| 26 | `SegmentedControl` | `RED-003.6` | Pill toggle (`tablist` / `tab` roles, `>= 48 dp` target) | Implemented ([SegmentedControl.tsx](../../src/shared/components/SegmentedControl.tsx)) |
| 27 | `FilterChipGroup` | `RED-003.6` | Horizontally scrollable or wrapped pill filter strip with optional counts | Implemented ([FilterChipGroup.tsx](../../src/shared/components/FilterChipGroup.tsx)) |
| 28 | `StatusPill` | `RED-003.6` | Human-readable semantic status badge (hue + icon/symbol + label) | Implemented ([StatusPill.tsx](../../src/shared/components/StatusPill.tsx)) |
| 29 | `CodeBadge` | `RED-003.7` | Text-only monospace/tabular employee or version code pill (`EMP001`, `v1`) | Implemented ([CodeBadge.tsx](../../src/shared/components/CodeBadge.tsx)) |
| 30 | `EmployeeRow` | `RED-003.7` | **Text-only** employee directory row (`CodeBadge` + name + role + `StatusPill`) | Implemented ([EmployeeRow.tsx](../../src/shared/components/EmployeeRow.tsx)) |
| 31 | `KeyValueRow` | `RED-003.7` | Structured financial/detail key-value row with `tabular-nums` & divider | Implemented ([KeyValueRow.tsx](../../src/shared/components/KeyValueRow.tsx)) |
| 32 | `SettingsRow` | `RED-003.7` | Icon-prefixed settings row (`>= 48 dp`, badge, danger tone, right slot) | Implemented ([SettingsRow.tsx](../../src/shared/components/SettingsRow.tsx)) |
| 33 | `StateBanner` | `RED-003.9` | Persistent state banner (`offline`, `readonly`, `archived`, `error`, `success`, `info`, `disabled`) | Implemented ([StateBanner.tsx](../../src/shared/components/StateBanner.tsx)) |
| 34 | `BottomTabBar` (+ `CANONICAL_BOTTOM_TABS`) | `RED-003.10` / `RED-004` | Canonical 5-tab bar (`Home`, `Money`, `Team`, `Reports`, `More`) wired in `WorkspaceShellScreen` | Implemented ([BottomTabBar.tsx](../../src/shared/components/BottomTabBar.tsx)) |
| 35 | `ErrorBoundary` | Infrastructure | Fallback crash boundary UI | Implemented ([ErrorBoundary.tsx](../../src/shared/components/ErrorBoundary.tsx)) |
| 36 | `LoadingScreen` | Infrastructure | Startup & SQLCipher migration loader | Implemented ([LoadingScreen.tsx](../../src/shared/components/LoadingScreen.tsx)) |

*(Note: Verified against `src/shared/components/index.ts` and `tests/unit/shared/componentLibraryAndTheme.test.ts`.)*

---

## 2. Verified Source Prop Signatures & Contracts

### 2.1 `AppButton`
- **Props:** `{ title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'tertiary' | 'outline' | 'destructive' | 'ghost'; size?: 'md' | 'lg'; loading?: boolean; disabled?: boolean; leftGlyph?: string; leftIcon?: AppIconName; rightIcon?: AppIconName; fullWidth?: boolean; testID?: string; accessibilityHint?: string }`
- **Accessibility & States:** `accessibilityRole="button"`, `accessibilityState={{ disabled: disabled || loading, busy: loading }}`, `minHeight >= 48 dp`, `minWidth >= 48 dp`.

### 2.2 `AppInput`
- **Props:** `{ label: string; value: string; onChangeText: (text: string) => void; placeholder?: string; error?: string; helperText?: string; required?: boolean; multiline?: boolean; maxLength?: number; keyboardType?: KeyboardTypeOptions; secureTextEntry?: boolean; editable?: boolean; leftAdornment?: ReactNode; rightAdornment?: ReactNode; testID?: string }`
- **Accessibility & States:** Focus ring (`tokens.colors.borderFocus`), inline validation error, persistent top label + required indicator.

### 2.3 `CurrencyInput`
- **Props:** `{ label: string; amountPaise: MoneyPaise | null; onChangePaise: (paise: MoneyPaise | null) => void; currencyCode?: string; minorUnitsDecimals?: number; allowZero?: boolean; required?: boolean; error?: string; helperText?: string; editable?: boolean; testID?: string }`
- **Behavior:** Integer minor-unit parsing (`MoneyPaise`) avoiding floating-point drift, `tabular-nums`, decimal keyboard.

### 2.4 `DatePickerField`
- **Props:** `{ label: string; valueIsoDate: string; onChangeIsoDate: (isoDate: string) => void; mode?: 'date' | 'month'; minDate?: string; maxDate?: string; error?: string; disabled?: boolean; required?: boolean; testID?: string }`
- **Accessibility:** `minHeight >= 48 dp`, formatted ISO/human-readable label (`06 Dec 2026`).

### 2.5 `SelectDropdown`
- **Props:** `<T extends string = string>({ label: string; value: T | null; options: Array<SelectOption<T>>; onSelect: (val: T) => void; searchable?: boolean; placeholder?: string; error?: string; disabled?: boolean; required?: boolean; testID?: string })` where `SelectOption<T> = { label: string; value: T; subtitle?: string; badge?: string }`.

### 2.6 `MetricCard`
- **Props:** `{ title: string; formattedAmount: string; subtitle?: string; badgeText?: string; badgeTone?: UiStatusTone; accentColor?: string; tint?: 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'; iconName?: AppIconName; onInfoPress?: () => void; onPress?: () => void; compact?: boolean; loading?: boolean; testID?: string }`
- **Financial Separation:** Renders `tabular-nums`; supports `?` explainer triggers preserving `FIN-REC-001`.

### 2.7 `ListCard` & `SectionHeader`
- **`ListCard`:** `{ children: ReactNode; onPress?: () => void; onLongPress?: () => void; selected?: boolean; disabled?: boolean; padding?: 'sm' | 'md'; variant?: 'default' | 'tinted' | 'outlined'; accessibilityLabel?: string; testID?: string }`.
- **`SectionHeader`:** `{ title: string; subtitle?: string; actionLabel?: string; onAction?: () => void; onInfoPress?: () => void; infoAccessibilityLabel?: string; rightSlot?: ReactNode; testID?: string }`.

### 2.8 `EmptyState`, `LoadingSkeleton` & `StateBanner`
- **`EmptyState`:** `{ title: string; description: string; icon?: AppIconName; iconGlyph?: string; actionLabel?: string; onAction?: () => void; secondaryActionLabel?: string; onSecondaryAction?: () => void; testID?: string }`.
- **`LoadingSkeleton`:** `{ variant: 'metric' | 'listRow' | 'detail'; count?: number }`.
- **`StateBanner`:** `{ kind: 'offline' | 'readonly' | 'archived' | 'error' | 'success' | 'info' | 'disabled'; title: string; description?: string; actionLabel?: string; onAction?: () => void; testID?: string }`.

### 2.9 `ToastBanner`, `ConfirmationModal` & `BottomSheetModal`
- **`ToastBanner`:** `{ visible: boolean; tone: 'success' | 'warning' | 'error' | 'info' | 'offline'; title: string; message?: string; actionLabel?: string; onAction?: () => void; onDismiss?: () => void; durationMs?: number; testID?: string }`.
- **`ConfirmationModal`:** `{ visible: boolean; tone: 'warning' | 'danger' | 'info'; title: string; description: string; bulletWarnings?: string[]; requireCheckboxText?: string; confirmLabel: string; cancelLabel?: string; loading?: boolean; onConfirm: () => void; onCancel: () => void; testID?: string }`.
- **`BottomSheetModal`:** `{ visible: boolean; title: string; subtitle?: string; onClose: () => void; children: ReactNode; maxHeightRatio?: number; testID?: string }` (rendered through `BottomSheetPortalProvider` with `onCloseRef`-stabilized Android hardware `BackHandler` LIFO stacking & keyboard avoidance).

### 2.10 `ContextHeader`, `BusinessSwitcherModal` & `OwnerSwitcherModal`
- **`ContextHeader`:** `{ onPressOwnerSwitcher?: () => void; onPressBusinessSwitcher?: () => void; showOfflineBadge?: boolean; includeTopSafeArea?: boolean; overlapBottom?: boolean; testID?: string }`.
- **`BusinessSwitcherModal`:** `{ visible: boolean; onClose: () => void; onCreateBusiness: () => void; businesses?: BusinessSwitcherItem[]; onSelectBusiness?: (business: BusinessSwitcherItem) => void; testID?: string }`.
- **`OwnerSwitcherModal`:** `{ visible: boolean; onClose: () => void; onCreateOwner: () => void; onRequirePinChallenge: (ownerId: string) => void; owners?: OwnerSwitcherItem[]; onSelectOwner?: (owner: OwnerSwitcherItem) => void; testID?: string }`.

### 2.11 `AttendanceRow`, `TransactionRow`, `EmployeeRow`, `CodeBadge`, `KeyValueRow` & `SettingsRow`
- **`AttendanceRow`:** `{ employeeName: string; employeeCode: string; roleTitle?: string | null; correctionCount?: number; status: AttendanceStatusValue | null; isPaid: boolean; overtimeMinutes: number; isLockedPeriod?: boolean; onSelectStatus: (status: AttendanceStatusValue) => void; onTogglePaidLeave: (paid: boolean) => void; onEditOvertime: () => void; testID?: string }`.
- **`TransactionRow`:** `{ title: string; categoryName: string; dateIso: string; amountPaise: number; currencyCode: string; direction: 'INFLOW' | 'OUTFLOW'; paymentMethod: 'CASH' | 'UPI' | 'BANK' | 'CARD'; statusBadge?: TransactionStatusBadgeKind; iconName?: AppIconName; onPress: () => void; testID?: string }`.
- **`EmployeeRow`:** `{ employeeCode: string; fullName: string; subtitle?: string; metadataLine?: string; statusLabel: string; statusTone?: UiStatusTone; inactive?: boolean; onPress: () => void; testID?: string }` *(text-only identity; no avatars/initials)*.
- **`CodeBadge`:** `{ code: string; inactive?: boolean; testID?: string }`.
- **`KeyValueRow`:** `{ label: string; value?: string; valueTone?: UiStatusTone; rightSlot?: ReactNode; showDivider?: boolean; boldValue?: boolean; testID?: string }`.
- **`SettingsRow`:** `{ icon: AppIconName; title: string; subtitle?: string; badgeText?: string; badgeTone?: UiStatusTone; danger?: boolean; rightSlot?: ReactNode; onPress?: () => void; disabled?: boolean; testID?: string }`.

### 2.12 `ReportChartCard`, `AppSwitch`, `GradientSurface`, `AppIcon`, `GradientHeader`, `PageSurface`, `IconButton`, `SegmentedControl`, `FilterChipGroup`, `StatusPill` & `BottomTabBar`
- **`ReportChartCard`:** `{ title: string; subtitle?: string; currencyCode: string; series: ChartSeriesItem[]; chartType: 'horizontalBar' | 'comparisonPair'; emptyMessage: string; testID?: string }` where `ChartSeriesItem = { label: string; valuePaise: number; color?: string }`.
- **`AppSwitch`:** `{ label: string; description?: string; value: boolean; onValueChange: (next: boolean) => void; disabled?: boolean; testID?: string }`.
- **`GradientSurface`:** `{ preset?: 'header' | 'accent' | 'subtleSurface'; colors?; start?; end?; style?; children?; testID? }`.
- **`AppIcon`:** `{ name: AppIconName; size?: number; color?: string; strokeWidth?: number; accessibilityLabel?: string; testID?: string }` (`34` glyphs).
- **`GradientHeader`:** `{ title: string; subtitle?: string; showBrandMark?: boolean; onBack?: () => void; backAccessibilityLabel?: string; rightSlot?: ReactNode; children?: ReactNode; includeTopSafeArea?: boolean; overlapBottom?: boolean; testID?: string }`.
- **`PageSurface`:** `{ children: ReactNode; scrollable?: boolean; keyboardAware?: boolean; overlapHeader?: boolean; surfaceTone?: 'surface' | 'background'; stickyFooter?: ReactNode; safeBottom?: boolean; contentContainerStyle?; style?; testID? }`.
- **`IconButton`:** `{ icon: AppIconName; accessibilityLabel: string; accessibilityHint?: string; onPress: () => void; variant?: 'header' | 'headerTranslucent' | 'surface' | 'tinted' | 'ghost'; size?: 'md' | 'lg'; iconSize?: number; iconColor?: string; disabled?: boolean; loading?: boolean; testID?: string }`.
- **`SegmentedControl<T>`:** `{ options: ReadonlyArray<SegmentedControlOption<T>>; value: T; onChange: (value: T) => void; disabled?: boolean; testID?: string }`.
- **`FilterChipGroup<T>`:** `{ options: ReadonlyArray<FilterChipOption<T>>; value: T; onChange: (value: T) => void; scrollable?: boolean; testID?: string }`.
- **`StatusPill`:** `{ label: string; tone?: UiStatusTone; prefixSymbol?: string; iconName?: AppIconName; testID?: string }`.
- **`BottomTabBar`:** `{ activeTab: MainTabKey; onSelectTab: (tab: MainTabKey) => void; includeBottomSafeArea?: boolean; testID?: string }`.

---

## 3. Feature-Scoped Modular UI Components

To avoid duplication across feature workflows while respecting feature boundaries, feature modules compose the shared primitives above inside modular helpers/sheets:
- **Salary:** [CompensationFieldsSection.tsx](../../src/features/salary/components/CompensationFieldsSection.tsx) *(shared across `SalaryStructureScreen` & `SalaryTemplateFormScreen`)*.
- **Advances (`RED-009`):** [AdvanceUiHelpers.tsx](../../src/features/advances/components/AdvanceUiHelpers.tsx), [IssueAdvanceSheet.tsx](../../src/features/advances/components/IssueAdvanceSheet.tsx), [AdvanceDetailSheet.tsx](../../src/features/advances/components/AdvanceDetailSheet.tsx), [RepaymentSheet.tsx](../../src/features/advances/components/RepaymentSheet.tsx), [AdvanceAuditSheet.tsx](../../src/features/advances/components/AdvanceAuditSheet.tsx).
- **Payroll (`RED-010`):** [PayrollUiHelpers.tsx](../../src/features/payroll/components/PayrollUiHelpers.tsx), [PayrollDraftAdjustSheet.tsx](../../src/features/payroll/components/PayrollDraftAdjustSheet.tsx), [PayrollPayoutAndReversalSheets.tsx](../../src/features/payroll/components/PayrollPayoutAndReversalSheets.tsx).
- **Income (`RED-011`):** [IncomeUiHelpers.tsx](../../src/features/income/components/IncomeUiHelpers.tsx), [IncomeFormModal.tsx](../../src/features/income/components/IncomeFormModal.tsx).
- **Expenses (`RED-012`):** [ExpenseUiHelpers.tsx](../../src/features/expenses/components/ExpenseUiHelpers.tsx), [ExpenseFormModal.tsx](../../src/features/expenses/components/ExpenseFormModal.tsx).
