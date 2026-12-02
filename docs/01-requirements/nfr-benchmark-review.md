# NFR Benchmark Review — RUVILO

**Document Status:** `AWAITING_OWNER_APPROVAL`  
**Source Document:** [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md)

> **Verification Honesty Notice:** No application code exists yet, and **zero performance, startup, scalability, accessibility, or device compatibility tests have been executed**. All targets below are **proposed benchmarks** awaiting owner sign-off—not measured results.

---

## 1. Summary Table

| NFR ID | Area | Existing Proposed Target | Recommended Target | Status |
|---|---|---|---|---|
| `NFR-PERF-001` | Local CRUD & navigation latency | `≤ 300 ms` (p95) | `≤ 300 ms` (p95) | `AWAITING_OWNER_APPROVAL` |
| `NFR-PERF-002` | Payroll & report aggregation | `≤ 1.5 s` | `≤ 1.5 s` | `AWAITING_OWNER_APPROVAL` |
| `NFR-STARTUP-001` | Cold & warm app launch | Cold `≤ 2.5 s`, Warm `≤ 500 ms` | Cold `≤ 2.5 s`, Warm `≤ 500 ms` | `AWAITING_OWNER_APPROVAL` |
| `NFR-ACCESSIBILITY-001` | Touch targets, labels, contrast | `44×44 pt / 48×48 dp`, `≥ 4.5:1`, screen readers | `44×44 pt / 48×48 dp`, `≥ 4.5:1`, core screen reader coverage | `AWAITING_OWNER_APPROVAL` |
| `NFR-SCALABILITY-001` | Local dataset capacity | 5 owners, 20 biz/owner, 200 emp/biz, 5 yrs attendance, 100k tx | Same (with pagination & indexed SQLite queries) | `AWAITING_OWNER_APPROVAL` |
| `NFR-COMPAT-001` | Android OS support | Android 8.0 (API 26)+ | Android 8.0 (API 26)+ (or API 24+ if required) | `AWAITING_OWNER_APPROVAL` |
| `NFR-COMPAT-002` | iOS OS support | iOS 14.0+ | iOS 15.0+ (or iOS 14.0+ per toolchain baseline) | `AWAITING_OWNER_APPROVAL` |

---

## 2. Detailed Benchmark Reviews

### `NFR-PERF-001` — Screen Navigation & Local CRUD Latency
- **Existing Proposal:** Standard local SQLite writes (attendance, income/expense, advance) and screen transitions complete in **≤ 300 ms (p95)** on mid-range devices.
- **Measurement Method:** Instrumented React Navigation transition timers and Jest/on-device repository write benchmarks (`Date.now()` / React Native Performance marks) executed across 100 iterations at target dataset scale (`NFR-SCALABILITY-001`). *(Not yet measured.)*
- **Test Environment:** Release-mode Android and iOS builds on representative mid-range physical/emulator hardware (e.g., Snapdragon 6xx/7xx Android device with 4 GB RAM; iPhone 11/SE 2nd-gen class iOS device) in Airplane Mode.
- **Recommended Target:** **≤ 300 ms (p95)** for single-record CRUD & screen transitions; **≤ 600 ms** for bulk attendance saves of up to 200 employees.
- **Reasoning:** JSI-based SQLite (`expo-sqlite` / `op-sqlite`) with indexed tables and React Navigation native-stack (`react-native-screens`) easily achieves sub-300 ms interactions without blocking the JS thread. Adding an explicit bulk-save sub-target prevents ambiguity for 200-employee batches.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

### `NFR-PERF-002` — Report & Payroll Calculation Latency
- **Existing Proposal:** Monthly payroll calculation for up to 100 employees and monthly/consolidated report aggregation complete in **≤ 1.5 seconds**.
- **Measurement Method:** Integration timing benchmark executing `GeneratePayrollPeriodUseCase` (100 employees × 31 days attendance + advances) and `ReportsUseCase` (12 months / 100k transactions) against a pre-seeded SQLite fixture. *(Not yet measured.)*
- **Test Environment:** Release-mode mid-range Android & iOS test devices with seeded SQLite dataset matching `NFR-SCALABILITY-001`.
- **Recommended Target:** **≤ 1.5 seconds** for 100-employee monthly payroll calculation and single-business/consolidated monthly reports; **≤ 3.0 seconds** for multi-year (5-year) consolidated cash-flow reports.
- **Reasoning:** Using SQL-level `SUM`/`GROUP BY` aggregations over indexed `(business_id, transaction_date)` and `payment_records` keeps monthly aggregations fast, while differentiating multi-year scans sets realistic expectations on older phones.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

### `NFR-STARTUP-001` — Cold & Warm Application Startup Time
- **Existing Proposal:** Cold launch to lock screen or active dashboard in **≤ 2.5 seconds**; warm resume in **≤ 500 ms**.
- **Measurement Method:** Native Android `Displayed` / `TTID` timing and iOS `Instruments` / XCTest launch metrics measured from app launch intent to first interactive frame (LockScreen or Dashboard). *(Not yet measured.)*
- **Test Environment:** Release build (Hermes bytecode enabled, dev tools disabled) on mid-range Android & iOS devices with populated local SQLite database (no pending heavy migration).
- **Recommended Target:** Cold launch **≤ 2.5 seconds** (Hermes enabled); Warm resume **≤ 500 ms** (including App Lock gate render).
- **Reasoning:** Hermes precompiled bytecode and deferring non-critical background backup scheduler checks until after first frame keep cold launch responsive on mid-range phones.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

### `NFR-ACCESSIBILITY-001` — Mobile Accessibility Baseline
- **Existing Proposal:** Accessibility labels/roles for TalkBack & VoiceOver, minimum touch targets **44×44 pt (iOS) / 48×48 dp (Android)**, and WCAG AA contrast (**≥ 4.5:1** body text).
- **Measurement Method:** Automated ESLint/RNTL accessibility prop assertions (`accessibilityLabel`, `accessibilityRole`), contrast ratio audit on design tokens, and manual TalkBack/VoiceOver walkthrough across all 15 MVP module critical paths. *(Not yet measured.)*
- **Test Environment:** React Native Testing Library in CI + physical Android (TalkBack) and iOS (VoiceOver) devices.
- **Recommended Target:** Enforce **44×44 pt / 48×48 dp** touch targets, **≥ 4.5:1** body text contrast, and complete screen-reader labels on all interactive buttons/inputs across core MVP screens.
- **Reasoning:** Essential for real-world usability in bright shop/café environments and standard platform accessibility compliance with minimal engineering overhead when built into shared UI components from Day 1.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

### `NFR-SCALABILITY-001` — Local Dataset Volume Target
- **Existing Proposal:** Responsive and stable up to **5 owner profiles**, **20 businesses per owner**, **200 employees per business**, **5 years of daily attendance**, and **100,000 income/expense transactions** per device.
- **Measurement Method:** Deterministic SQLite data-seeding benchmark script generating target row volumes (~365k attendance rows if 200 emp × 5 yrs + 100k transactions), verifying list scroll smoothness (VirtualizedList/FlashList pagination), indexed query latency (`NFR-PERF-001`/`002`), and `VACUUM INTO` + archive backup time/size. *(Not yet measured.)*
- **Test Environment:** Mid-range Android & iOS devices with ≥ 2 GB free storage; seeded test fixture DB.
- **Recommended Target:** Keep **5 owners / 20 businesses per owner / 200 employees per business / 5 years attendance / 100,000 transactions** as the verified benchmark ceiling, mandating cursor/offset pagination for transaction & history lists and explicit attachment image compression guidelines.
- **Reasoning:** 100k transactions + 5 yrs attendance is ~30–80 MB in SQLite—easily handled by SQLite WAL with proper indexes, provided UI lists paginate rather than loading all rows into React state and receipt attachments are reasonably sized.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

### `NFR-COMPAT-001` — Android Platform Compatibility
- **Existing Proposal:** Support **Android 8.0 (API 26)** and newer.
- **Measurement Method:** Android Gradle release build verification + Maestro E2E & backup/keystore/WorkManager tests on minimum API emulator/device and latest Android release. *(Not yet measured.)*
- **Test Environment:** Android Emulator / Physical devices at `minSdkVersion` (API 26) and current `targetSdkVersion` (e.g., API 34/35 per Google Play policy).
- **Recommended Target:** **Android 8.0 (API 26)+** (`minSdkVersion = 26`, targeting current Play Store required `targetSdkVersion` API 34/35).
- **Reasoning:** API 26+ covers >95% of active Android devices while cleanly supporting modern `WorkManager`, Android Keystore AES-GCM, Notification channels, and React Native 0.76+ New Architecture requirements.
- **Status:** `AWAITING_OWNER_APPROVAL`

---

### `NFR-COMPAT-002` — iOS Platform Compatibility
- **Existing Proposal:** Support **iOS 14.0** and newer.
- **Measurement Method:** Xcode release build verification + Maestro E2E & Keychain/BGTaskScheduler tests on minimum supported iOS simulator/device and latest iOS release. *(Not yet measured.)*
- **Test Environment:** iOS Simulator & physical iPhone at deployment target and latest iOS version using current Xcode SDK.
- **Recommended Target:** **iOS 15.0+** (or **iOS 14.0+** only if explicitly required by target users, after confirming exact React Native 0.76+ / Expo SDK minimum deployment target).
- **Reasoning:** React Native 0.76+ and recent Expo SDKs raised their minimum iOS deployment target to **iOS 15.1** (dropping iOS 13/14). Confirming **iOS 15.1+** (or verifying exact RN version compatibility if iOS 14 is mandatory) avoids immediate CocoaPods build incompatibility during Step 5 project setup!
- **Status:** `AWAITING_OWNER_APPROVAL`
