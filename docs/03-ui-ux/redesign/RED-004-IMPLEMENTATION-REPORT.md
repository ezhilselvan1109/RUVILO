# RUVILO — `RED-004` Implementation Report: App Shell & Navigation Presentation

**Task:** `RED-004 — App Shell & Navigation Presentation`  
**Branch:** `ui-redesign`  
**Authorization & Governance:** [REDESIGN-APPROVAL-RECORD.md](file:///d:/learning/RUVILO/docs/03-ui-ux/redesign/REDESIGN-APPROVAL-RECORD.md) (`D1`–`D5`) & `RED-004` Owner Authorization (`2026-12-05`)  
**Status:** `COMPLETED / OWNER_APPROVED` *(Project owner accepted the submitted implementation report on `2026-12-05`; OPPO A16 physical-device QA remains `NOT VERIFIED`.)*

---

## 1. Summary & Scope Compliance

- **App Shell Presentation (`RED-004 §A`):** Migrated [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx) to the Violet Light curved-sheet workspace layout: a continuous purple gradient header (`ContextHeader` with `includeTopSafeArea` and `overlapBottom`) paired with a focus-scoped light `StatusBar` over `#4C1D95`, flowing into a rounded-top (`tokens.radius.modal`) content sheet container (`tokens.colors.background`) and compatible with both **Violet Light** (`default`) and **Dark Ledger**.
- **Owner & Business Context (`RED-004 §B`):**
  - Updated [ContextHeader.tsx](file:///d:/learning/RUVILO/src/shared/components/ContextHeader.tsx) with compact `RUVILO` workspace branding, `Offline · Encrypted` pill, and full-width `>= 48 dp` Owner + Business (`NAME (CCY)` / `"Select Business"` warning) switcher pills.
  - Enhanced [OwnerSwitcherModal.tsx](file:///d:/learning/RUVILO/src/shared/components/OwnerSwitcherModal.tsx) and [BusinessSwitcherModal.tsx](file:///d:/learning/RUVILO/src/shared/components/BusinessSwitcherModal.tsx) with radio selection indicators, SVG icons (`leftIcon="plus"`, `lock`, `check`, `search`), read-only archived business labels (`OD-001`), and client-side search filters (`owners > 3`, `businesses > 4`) without altering owner/business isolation logic.
- **Canonical 5-Tab Bottom Navigation (`RED-004 §C`):** Replaced the legacy inline Unicode tab bar in [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx) with the `RED-003` [BottomTabBar.tsx](file:///d:/learning/RUVILO/src/shared/components/BottomTabBar.tsx) (`Home`, `Money`, `Team`, `Reports`, `More`), enforcing `>= 48 dp` tab targets, Android bottom safe-area insets, and support for `route.params.initialTab` (`RootStackParamList`), while keeping existing Wave 4 boundaries intact on the `Reports` placeholder (`PageSurface`, `StateBanner`, `EmptyState`).
- **Global App Lock Deduplication (`RED-004 §D` / `D4`):**
  - [RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx) remains the sole owner of the global `<AppLockScreen visible={isLocked} />` overlay and disables `<BottomSheetPortalProvider disabled={isLocked}>` underneath the lock gate, coordinating `<StatusBar>` contrast cleanly.
  - [WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx) now mounts `AppLockScreen` (`testID="owner-switch-lock-challenge"`) **exclusively** for non-global pending owner-switch PIN challenges (`!isLocked && pendingSwitchOwnerId !== null`), preventing duplicate global lock mounts and duplicate hardware `BackHandler` hooks.
  - Updated [AppLockScreen.tsx](file:///d:/learning/RUVILO/src/features/settings/screens/AppLockScreen.tsx) to invoke `Keyboard.dismiss()` on lock activation and support optional `onCancel` / `subtitleOverride` for owner-switch challenges (calling `verifyPin(pin, { unlockSession: false })` and cancelling cleanly on Back without `BackHandler.exitApp()`, while keeping global lock strictly non-dismissible with `{ unlockSession: true }` and `BackHandler.exitApp()`).
- **Modal Stacking & Keyboard Stability (`RED-004 §E`):** Stabilized nested `BottomSheetModal` Android hardware back dismissal in [BottomSheetModal.tsx](file:///d:/learning/RUVILO/src/shared/components/BottomSheetModal.tsx) via `onCloseRef` so parent re-renders never reorder LIFO `BackHandler` listeners beneath an inner sheet.
- **Boundary Preservation:** Zero changes to `schema v3`, migrations, repositories, domain models, use cases, financial math, route names/params, or deferred `RED-005`–`RED-013` screens.

---

## 2. Files Changed

### Source Files
- [src/navigation/WorkspaceShellScreen.tsx](file:///d:/learning/RUVILO/src/navigation/WorkspaceShellScreen.tsx)
- [src/navigation/RootNavigator.tsx](file:///d:/learning/RUVILO/src/navigation/RootNavigator.tsx)
- [src/shared/components/ContextHeader.tsx](file:///d:/learning/RUVILO/src/shared/components/ContextHeader.tsx)
- [src/shared/components/OwnerSwitcherModal.tsx](file:///d:/learning/RUVILO/src/shared/components/OwnerSwitcherModal.tsx)
- [src/shared/components/BusinessSwitcherModal.tsx](file:///d:/learning/RUVILO/src/shared/components/BusinessSwitcherModal.tsx)
- [src/shared/components/BottomSheetModal.tsx](file:///d:/learning/RUVILO/src/shared/components/BottomSheetModal.tsx)
- [src/features/settings/screens/AppLockScreen.tsx](file:///d:/learning/RUVILO/src/features/settings/screens/AppLockScreen.tsx)

### Tests & Documentation
- [tests/unit/navigation/appShellAndNavigation.test.tsx](file:///d:/learning/RUVILO/tests/unit/navigation/appShellAndNavigation.test.tsx) *(new `RED-004` shell, switcher, tab bar, `AppLockScreen` deduplication, keyboard dismissal, and modal LIFO stacking tests)*
- [docs/03-ui-ux/component-library-specification.md](file:///d:/learning/RUVILO/docs/03-ui-ux/component-library-specification.md)
- [TASKS.md](file:///d:/learning/RUVILO/TASKS.md)
- [CHANGELOG.md](file:///d:/learning/RUVILO/CHANGELOG.md)
- `docs/03-ui-ux/redesign/RED-004-IMPLEMENTATION-REPORT.md` *(this report)*

---

## 3. Verification Evidence

### Static & Automated Checks (Post-Final-Edit)
- `Select-String -Path 'src\navigation\*.ts*','src\shared\components\*.ts*' -Pattern '#[0-9a-fA-F]{3,8}|rgba?\('`: `HardcodedColorMatches=0`
- `npm run typecheck`: **PASS** (`exit 0`, `0` errors)
- `npm run lint`: **PASS** (`exit 0`, `0` errors)
- `npm test -- --maxWorkers=2`: **PASS** (`34/34` suites, `155/155` tests passed, including `4/4` in [appShellAndNavigation.test.tsx](file:///d:/learning/RUVILO/tests/unit/navigation/appShellAndNavigation.test.tsx), `12/12` in [dashboardScreenUi.test.tsx](file:///d:/learning/RUVILO/tests/unit/features/dashboardScreenUi.test.tsx), and `9/9` in [componentLibraryAndTheme.test.ts](file:///d:/learning/RUVILO/tests/unit/shared/componentLibraryAndTheme.test.ts))

### Android Release Build & Physical Device Status
- **Gradle Release Build (`ANDROID_HOME=R:\`):** `.\gradlew.bat assembleRelease --no-daemon "-PreactNativeArchitectures=arm64-v8a"` -> **BUILD SUCCESSFUL** (`2m 33s`, `531` tasks, `1,369` Metro JS modules bundled).
- **Release APK:** `android/app/build/outputs/apk/release/app-release.apk` (`47,239,162` bytes, SHA-256 `5B06CA8FD9AD6F251E5D435882DCA9694DE8C6A8756866252C5F39F6F8CA474F`).
- **Physical Device QA (`OPPO A16 CPH2269`, `LRDYR8SKTW6HFE4D`):** **`NOT VERIFIED`** — `adb install` returned `device 'LRDYR8SKTW6HFE4D' not found` (`adb devices` reported empty attached-device list during Step 5), so live device runtime inspection and `red004_*.png` screenshots were not captured.

---

## 4. Known Issues & Deferred Work

- **Physical Device Visual QA (`RED-004`):** Live OPPO A16 (`LRDYR8SKTW6HFE4D`) verification of the updated curved shell header, `BottomTabBar`, switcher modals, Dark Ledger shell parity, and owner-switch `AppLockScreen` remains `NOT VERIFIED` until the device is reconnected.
- **Deferred Feature Screen Redesigns (`RED-005`–`RED-013`):** Individual screen layouts (`OnboardingScreen`, `AppLockScreen` visual restyling in `RED-005`, `DashboardScreen` in `RED-006`, `EmployeeDirectoryScreen` avatar removal in `RED-007`, etc.) remain out of scope for `RED-004` and await Project Owner approval.


## 5. Owner Acceptance

- **Owner decision:** Explicitly accepted by the project owner on **2026-12-05** based on this submitted implementation report and its recorded automated checks and Android Release build evidence.
- **Acceptance status:** `OWNER_APPROVED`.
- **QA limitation retained:** OPPO A16 physical-device QA remains `NOT VERIFIED`; this acceptance does not claim live installation, runtime interaction checks, or screenshot capture.
- **Next-task gate:** `RED-005` remains `NOT_AUTHORIZED`. No subsequent redesign task may begin without separate explicit owner authorization.
