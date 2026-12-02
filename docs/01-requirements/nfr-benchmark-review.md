# NFR Benchmark Review — RUVILO

**Document Status:** `APPROVED` *(Accepted as Project Targets — All `7` Benchmarks Remain Unverified Until Tested)*  
**Approval Date:** `2026-12-02`  
**Source Document:** [non-functional-requirements.md](file:///d:/learning/RUVILO/docs/01-requirements/non-functional-requirements.md)  
**Approval Record:** [owner-approval-register.md](file:///d:/learning/RUVILO/docs/01-requirements/owner-approval-register.md)

> **Verification Honesty Notice:** These `7` NFR benchmarks are **owner-approved acceptance targets**, **not measured performance results**. No benchmark may be marked passed/verified until actual automated or device tests are executed and recorded after implementation. Additionally, the **React Native + Expo SDK compatibility matrix** must be verified against the approved OS minimums (`Android 8.0 / API 26+` and `iOS 15.1+`) prior to Step 5 project setup.

---

## 1. Summary Table

| NFR ID | Area | Approved Acceptance Target | Approval Status | Approval Date | Verification State |
|---|---|---|---|---|---|
| `NFR-PERF-001` | Local CRUD & navigation latency | Single-record CRUD & navigation `≤ 300 ms` p95; bulk attendance (up to 200 employees) `≤ 600 ms` | `APPROVED` | `2026-12-02` | **Unverified until tested** |
| `NFR-PERF-002` | Payroll & report aggregation | Monthly payroll (100 employees) & monthly reports `≤ 1.5 s`; five-year consolidated reports `≤ 3.0 s` | `APPROVED` | `2026-12-02` | **Unverified until tested** |
| `NFR-STARTUP-001` | Cold & warm app launch | Cold launch `≤ 2.5 s`; warm resume `≤ 500 ms` | `APPROVED` | `2026-12-02` | **Unverified until tested** |
| `NFR-ACCESSIBILITY-001` | Touch targets, labels, contrast | iOS `44×44 pt`; Android `48×48 dp`; contrast `≥ 4.5:1`; TalkBack & VoiceOver labels on core flows | `APPROVED` | `2026-12-02` | **Unverified until tested** |
| `NFR-SCALABILITY-001` | Local dataset capacity | `5` owners, `20` businesses/owner, `200` employees/business, `5` years attendance, `100,000` transactions per device | `APPROVED` | `2026-12-02` | **Unverified until tested** |
| `NFR-COMPAT-001` | Android OS support | Android `8.0` / API `26` and newer | `APPROVED` | `2026-12-02` | **Unverified until tested** |
| `NFR-COMPAT-002` | iOS OS support | iOS `15.1` and newer | `APPROVED` | `2026-12-02` | **Unverified until tested** |

---

## 2. Detailed Approved Benchmark Specifications

### `NFR-PERF-001` — Screen Navigation & Local CRUD Latency
- **Approved Target:** Single-record CRUD and screen transitions **≤ 300 ms (p95)**; bulk attendance for up to 200 employees **≤ 600 ms**.
- **Measurement Method:** Instrumented navigation timers and SQLite repository benchmarks across 100 iterations at target dataset scale (`NFR-SCALABILITY-001`).
- **Test Environment:** Release builds on representative mid-range Android & iOS devices in Airplane Mode.
- **Status:** `APPROVED` (`2026-12-02`) — **Unverified until tested**

### `NFR-PERF-002` — Report & Payroll Calculation Latency
- **Approved Target:** Monthly payroll for 100 employees and monthly/consolidated monthly reports **≤ 1.5 seconds**; five-year consolidated reports **≤ 3.0 seconds**.
- **Measurement Method:** Integration timing benchmarks on pre-seeded SQLite fixtures.
- **Test Environment:** Release builds on mid-range Android & iOS hardware at `NFR-SCALABILITY-001` volume.
- **Status:** `APPROVED` (`2026-12-02`) — **Unverified until tested**

### `NFR-STARTUP-001` — Cold & Warm Application Startup Time
- **Approved Target:** Cold launch **≤ 2.5 seconds**; warm resume **≤ 500 ms**.
- **Measurement Method:** Android `Displayed`/`TTID` and iOS `Instruments`/XCTest launch timing (Hermes release build, LockScreen or Dashboard ready).
- **Status:** `APPROVED` (`2026-12-02`) — **Unverified until tested**

### `NFR-ACCESSIBILITY-001` — Mobile Accessibility Baseline
- **Approved Target:** iOS touch targets **44×44 pt**; Android **48×48 dp**; body text contrast **≥ 4.5:1**; TalkBack & VoiceOver accessibility labels/roles on core flows.
- **Measurement Method:** RNTL accessibility assertions, design token contrast check, and manual TalkBack/VoiceOver walkthrough.
- **Status:** `APPROVED` (`2026-12-02`) — **Unverified until tested**

### `NFR-SCALABILITY-001` — Local Dataset Volume Target
- **Approved Target:** **5 owners**, **20 businesses per owner**, **200 employees per business**, **5 years of attendance**, **100,000 transactions** per device.
- **Measurement Method:** Seeded volume benchmark testing pagination, indexed queries, and snapshot backup creation/encryption at target ceiling.
- **Status:** `APPROVED` (`2026-12-02`) — **Unverified until tested**

### `NFR-COMPAT-001` — Android Platform Compatibility
- **Approved Target:** **Android 8.0 / API 26** and newer (targeting current Play Store `targetSdkVersion`).
- **Pre-Implementation Gate:** Confirm selected Expo SDK / React Native version supports `minSdkVersion = 26` cleanly.
- **Status:** `APPROVED` (`2026-12-02`) — **Unverified until tested**

### `NFR-COMPAT-002` — iOS Platform Compatibility
- **Approved Target:** **iOS 15.1** and newer.
- **Pre-Implementation Gate:** Confirm selected Expo SDK / React Native version and native plugins (`expo-sqlite` SQLCipher, Google OAuth, `expo-background-task`) align cleanly with iOS `15.1+`.
- **Status:** `APPROVED` (`2026-12-02`) — **Unverified until tested**
