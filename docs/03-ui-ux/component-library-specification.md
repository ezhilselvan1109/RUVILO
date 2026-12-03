# RUVILO Component Library Specification (`19` Reusable Components — Step 12)

**Document Version:** `1.0.0` (`2026-12-03`)  
**Phase / Step:** Phase 3 — Step 12 (`COMPLETED` pending Phase 3 Owner Gate)  
**Target Directory (`Phase 4 Step 24`):** `src/shared/components/`  
**Constraints:** Strict TypeScript (`strict: true`), [design-system.md](file:///d:/learning/RUVILO/docs/03-ui-ux/design-system.md) tokens, Android `>= 48×48 dp` touch target (`NFR-ACCESSIBILITY-001`), ESLint 5-layer isolation (UI components never import repositories directly).

---

## 1. Component Inventory (`19` Core Components)

| # | Component | Category | Primary Role | Already Seeded / Status |
|---|---|---|---|---|
| 1 | `AppButton` | Action | Primary, secondary, ghost, and destructive actions (`48 dp+`) | Phase 4 |
| 2 | `AppInput` | Form | Validated text/numeric input with error & hint | Phase 4 |
| 3 | `CurrencyInput` | Form | Minor-unit integer (`paise`) currency input with live grouping | Phase 4 |
| 4 | `DatePickerField` | Form | `YYYY-MM-DD` local business date & `YYYY-MM` picker | Phase 4 |
| 5 | `SelectDropdown` | Form | Searchable bottom-sheet single selector (`Categories`, `Currency`, `Type`) | Phase 4 |
| 6 | `MetricCard` | Display | Hero cash/profit/KPI card with `tabular-nums` & optional info tip | Phase 4 |
| 7 | `ListCard` | Display | Elevated bordered row container for entities & summaries | Phase 4 |
| 8 | `EmptyState` | Feedback | Centered action-driven empty placeholder | Seeded ([EmptyState.tsx](file:///d:/learning/RUVILO/src/shared/components/EmptyState.tsx)) |
| 9 | `LoadingSkeleton` | Feedback | Smooth placeholder bars matching row/card height | Phase 4 |
| 10 | `ToastBanner` | Feedback | Non-blocking success / warning / offline / error notification banner | Phase 4 |
| 11 | `ConfirmationModal` | Guardrail | High-impact guardrail dialog (Finalize Payroll, Delete, Overwrite Restore) | Phase 4 |
| 12 | `BottomSheetModal` | Overlay | Drag/back-dismissible Android sheet for forms & pickers | Phase 4 |
| 13 | `ContextHeader` | Context | Persistent top bar displaying active Owner, Business, Currency & Offline state | Seeded ([ContextHeader.tsx](file:///d:/learning/RUVILO/src/shared/components/ContextHeader.tsx)) |
| 14 | `BusinessSwitcherModal` | Context | Fast `ACTIVE` business switcher (`OD-001` archive aware) | Phase 4 |
| 15 | `OwnerSwitcherModal` | Context | Multi-owner switcher gating PIN/biometrics before switching | Phase 4 |
| 16 | `AttendanceRow` | Domain UI | 5-state pill selector (`P/A/H/L/Hol`) + paid toggle + OT chip | Phase 4 |
| 17 | `TransactionRow` | Domain UI | Unified Income/Expense/Advance/Payment row with channel badge & amount | Phase 4 |
| 18 | `ReportChartCard` | Visualization | Lightweight SVG bar/donut breakdown card (`react-native-svg` or View bars) | Phase 4 |
| 19 | `AppSwitch` | Form | Accessible `48×48 dp` labeled toggle switch (`OD-009`, `FLAG_SECURE`, `Paid Leave`) | Phase 4 |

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
