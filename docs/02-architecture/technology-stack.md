# Technology Stack Evaluation — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — Subject to `ADR-003` SQLCipher Proof-of-Concept & Expo/RN OS Compatibility Matrix Verification)  
**Scope:** Evaluates and recommends libraries and build tooling for React Native + TypeScript (Android & iOS) offline-first architecture. No packages are installed in this phase.

---

## 1. Build Toolchain Evaluation: Expo Development Builds vs. React Native CLI

> **Key Fact:** Standard **Expo Go** is **NOT viable** for RUVILO production/testing of native requirements such as custom Google OAuth redirect schemes / native Credential Manager (`@react-native-google-signin/google-signin`), reliable background backup tasks (`WorkManager` / `BGTaskScheduler`), and optional native SQLCipher or custom filesystem encryption modules. The decision is strictly between **Expo Development Builds (CNG / Prebuild)** and **Bare React Native Community CLI**.

| Criterion | Expo Development Builds (`expo prebuild` / `expo run:*`) | React Native Community CLI (`@react-native-community/cli`) |
|---|---|---|
| **Native Module Support** | Full native access (`/android`, `/ios` generated or edited) + Expo Config Plugins automate Podfile/Gradle edits. | Full native access; manual Gradle/CocoaPods/AppDelegate edits per native dependency. |
| **New Architecture (0.76+)** | Enabled and preconfigured out of the box (Fabric + TurboModules + JSI). | Enabled by default on 0.76+; developer maintains native build configs manually. |
| **Core Native APIs Needed** | First-party maintained `expo-sqlite`, `expo-secure-store`, `expo-file-system`, `expo-local-authentication`, `expo-background-task`, plus `@react-native-google-signin/google-signin` via config plugin. | Assemble separate community libraries (`op-sqlite`, `react-native-keychain`, `react-native-fs` / `nitro-fs`, `react-native-biometrics`, `react-native-background-fetch`, `@react-native-google-signin/google-signin`). |
| **Offline Suitability** | 100% offline capable in compiled Development/Release builds (no Expo cloud servers needed at runtime). | 100% offline capable. |
| **CI/CD & Local Build** | Can build completely locally (`npx expo run:android`, `npx expo run:ios`, Xcode/Gradle) without mandatory EAS cloud dependency. | Standard local Gradle / Xcode builds. |
| **Maintenance Risk** | Upgrades follow synchronized Expo SDK releases (strong compatibility testing across core native packages). | Must independently align React Native core upgrades with 6–8 separate third-party native modules. |

**Ratified Decision (`ADR-002`, `ACCEPTED 2026-12-02`):** **Expo Development Builds (Prebuild / Continuous Native Generation)** targeting React Native 0.76+ New Architecture. **Expo Go is explicitly excluded as a production development environment.** Step 7 PoC inspection (`2026-12-02`) confirmed **Expo SDK `55`** (`expo@55.0.32`, `react-native@0.83.10`, `expo-sqlite@55.0.20`, requiring `node >= 20.19.4`) retains Android `API 24+` (`NFR-COMPAT-001` targets `26+`) and iOS `15.1+` (`NFR-COMPAT-002`), whereas Expo SDK `58` raises iOS deployment baselines; full compatibility matrix is documented in [expo-compatibility-matrix.md](file:///d:/learning/RUVILO/docs/02-architecture/expo-compatibility-matrix.md) (on-device runtime verification remains `NOT TESTED`).

---

## 2. Stack Evaluation by Area

### 2.1 Mobile Framework & Language
- **Selection:** **React Native (0.76+ New Architecture)** + **TypeScript (`strict: true`)** *(Mandated by `AGENTS.md`)*
- **Purpose:** Cross-platform Android and iOS UI + type-safe application and domain logic.
- **Advantages:** Single TypeScript codebase, JSI/TurboModule synchronous/high-throughput native bridge, strict compile-time safety for financial & isolation invariants.
- **Disadvantages:** Native upgrade testing required across Android/iOS toolchains.
- **Offline Suitability:** Native mobile runtime; 100% offline.

### 2.2 Navigation
- **Recommended:** **React Navigation (`@react-navigation/native` + `@react-navigation/native-stack` + `@react-navigation/bottom-tabs`)**
- **Alternatives Considered:** `react-native-navigation` (Wix native navigation), `expo-router` (file-based wrapper over React Navigation).
- **Comparison:**
  - *React Navigation:* Mature, pure JS/TS over `react-native-screens` (native fragments/UIViewController), explicit typed param lists (`RootStackParamList`), decoupled from file-system conventions—ideal for guarding Owner/Business context switches and App Lock gates cleanly.
  - *Expo Router:* Great for universal web/deep-link apps, but file-based URL routing adds unnecessary coupling for an offline multi-owner/multi-business app with imperative context resets.
  - *Wix `react-native-navigation`:* Heavy native setup, smaller ecosystem compatibility with New Architecture.
- **Native Dependencies:** `react-native-screens`, `react-native-safe-area-context` (both New Architecture compatible).
- **Offline Suitability:** 100% offline.

### 2.3 Local Database & Database Access
- **Approved Library (`ADR-003`):** **`expo-sqlite` with SQLCipher enabled** *(conditionally approved subject to the mandatory 8-point SQLCipher Proof-of-Concept in [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md); never silently substitute unencrypted SQLite if PoC fails)*. Avoid `react-native-sqlite-storage` (legacy old-bridge architecture).
- **Recommended Access Pattern:** **Custom Type-Safe Repository + Query/Transaction Layer** (optionally paired with **Drizzle ORM** for typed schema/queries, or explicit parameterized SQL repositories for complex financial aggregations and SQLite `VACUUM INTO` hot backups).
- **Comparison:**
  - *`expo-sqlite` (modern JSI):* Full New Architecture support, synchronous & async APIs, first-class SQLCipher support if enabled, built-in `backupDatabaseAsync` / SQLite native integration, actively maintained by Expo.
  - *`@op-engineering/op-sqlite`:* Fastest JSI C++ bindings, SQLCipher support, zero Expo dependency—best if using bare RN CLI.
  - *`react-native-nitro-sqlite`:* Fast Nitro-module alternative, smaller adoption footprint than `op-sqlite`/`expo-sqlite`.
  - *`WatermelonDB` / `Realm`:* WatermelonDB adds sync-oriented lazy abstractions unnecessary without live sync; Realm has heavier binary footprint and historical Atlas/sync shift/deprecation uncertainty. Plain SQLite preserves full SQL control (`CHECK`, composite FKs, atomic transactions, `VACUUM INTO`).
  - *Repository Pattern vs Heavy ActiveRecord ORM:* Explicit Repositories wrapping parameterized SQL (or Drizzle query builder) enforce `owner_id` / `business_id` scoping at every data-access boundary and prevent accidental cross-tenant joins.
- **Offline Suitability:** 100% offline local storage.
- **Maintenance Considerations:** Requires explicit SQL migration runner (`PRAGMA user_version` / migration table) documented in [database-migration-strategy.md](file:///d:/learning/RUVILO/docs/02-architecture/database-migration-strategy.md).

### 2.4 State Management
- **Recommended:** **Zustand** (for lightweight UI/session context: active `ownerId`, active `businessId`, lock state, backup status) + **local React / repository query hooks** (SQLite remains the single source of truth for domain data).
- **Alternatives Considered:** Redux Toolkit, Jotai, React Context API.
- **Comparison:**
  - *Zustand:* Minimal boilerplate, clean TypeScript support, easy imperative `resetSessionState()` when switching owners/businesses (preventing stale data bleed!), no Provider nesting overhead.
  - *Redux Toolkit:* Overkill boilerplate when SQLite—not an in-memory normalized store—is the primary source of truth.
  - *React Context:* Causes unnecessary tree re-renders on frequent state updates and harder imperative store resets outside React components.
- **Native Dependencies:** None (pure JS/TS).
- **Offline Suitability:** 100% offline.

### 2.5 Forms & Validation
- **Recommended:** **React Hook Form** + **Zod** (`@hookform/resolvers/zod`)
- **Alternatives Considered:** Formik + Yup.
- **Comparison:**
  - *React Hook Form:* Uncontrolled/minimal re-renders (crucial for mobile performance on long forms like employee/salary setup and bulk editing), TypeScript-first.
  - *Zod:* Single validation schema reusable across **both** Presentation forms and Application/Domain use cases (`SEC-002`), strong TypeScript type inference (`z.infer`), zero runtime network dependency.
  - *Formik + Yup:* Slower maintenance cadence and heavier re-render profile than React Hook Form + Zod.
- **Native Dependencies:** None.
- **Offline Suitability:** 100% offline.

### 2.6 Secure Storage & Biometrics
- **Recommended:** **`expo-secure-store`** + **`expo-local-authentication`** (on Expo Dev Build) OR **`react-native-keychain`** + **`react-native-biometrics`** (on RN CLI).
- **Purpose:** Store Google OAuth refresh/access tokens, local PIN salted hash/key material, and device app-lock state inside **iOS Keychain** and **Android Keystore (EncryptedSharedPreferences / Keystore)**.
- **Advantages:** Hardware-backed OS encryption for device-local secrets; prevents plaintext token storage (`SEC-003`).
- **Disadvantages:** Keys bound to device hardware keystore **cannot** be transferred to a replacement device—hence backup encryption **must** use a separate portable recovery credential (`OD-013`, `NFR-SECURITY-002`).
- **Offline Suitability:** 100% offline.

### 2.7 Google OAuth & Google Drive Integration
- **Recommended:** **`@react-native-google-signin/google-signin`** (native Google Sign-In / Credential Manager on Android + Google Sign-In SDK on iOS, requesting Drive scope) + **direct Google Drive REST API v3 over `fetch`** (multipart/resumable upload & download).
- **Alternatives Considered:** `expo-auth-session` (browser PKCE OAuth), `react-native-app-auth`.
- **Comparison:**
  - *`@react-native-google-signin/google-signin`:* Native OS account picker UX, reliable offline-access refresh token acquisition (or server auth / token refresh flow; note: verify offline token refresh rules on Android/iOS without exposing client secrets in binary—see `backup-architecture.md` & `security-architecture.md`!), New Architecture & Expo Config Plugin support.
  - *`expo-auth-session` / `react-native-app-auth`:* Pure OAuth PKCE via system browser (`ASWebAuthenticationSession` / Chrome Custom Tabs) which avoids needing a backend client secret for refresh tokens via PKCE! **Important Security Note:** Mobile PKCE (`expo-auth-session` or `react-native-app-auth`) allows acquiring and refreshing OAuth tokens directly on-device *without* embedding a Google OAuth `client_secret` in the mobile app (`SEC-005`). If `@react-native-google-signin/google-signin` requires a Web Client Secret to exchange `serverAuthCode` for a refresh token, that secret cannot safely live in the mobile app! Therefore, `ADR-010` / `security-architecture.md` highlights **PKCE-based native OAuth (`react-native-app-auth` or `expo-auth-session`) vs native Google Sign-In token lifecycle** so zero secrets are ever embedded in source control (`SEC-005`).
- **Drive API Client:** Avoid bloated Node-only `googleapis` npm package (incompatible/heavy in RN); use lightweight typed TypeScript wrappers over Google Drive REST v3 (`https://www.googleapis.com/drive/v3/files`, `https://www.googleapis.com/upload/drive/v3/files`).
- **Offline Suitability:** OAuth/Drive requires internet only during backup/restore; all core app features remain 100% offline.

### 2.8 Local Filesystem, Compression & Cryptography (Attachments & Backup)
- **Recommended Filesystem:** **`expo-file-system`** (Expo Dev Build) or **`react-native-fs` / `react-native-blob-util`** (RN CLI) + **`expo-image-picker` / `expo-document-picker`** (or `react-native-image-picker` / `react-native-document-picker`).
- **Recommended Compression & Crypto:** Native/JSI zlib/zip (**`react-native-zip-archive`** or streaming zip) + JSI/native AES-256-GCM + SHA-256 + PBKDF2-HMAC-SHA256 (`600,000` iterations per `ADR-011`) (**`react-native-quick-crypto`** or native WebCrypto/JSI crypto module; avoid slow pure-JS encryption for large attachment archives).
- **Considerations:** Native streaming/file-level compression & encryption prevent JavaScript OOM crashes when backing up hundreds of receipt images.

### 2.9 Background Scheduling (Automatic Backup)
- **Recommended:** **`expo-background-task`** (wrapping Android `WorkManager` and iOS `BGTaskScheduler`, replacing deprecated `expo-background-fetch`) OR **`react-native-background-fetch`** (on RN CLI).
- **Critical Constraint:** Neither Android `WorkManager` (Doze/App Standby, ≥15 min minimum interval) nor iOS `BGTaskScheduler` (OS-discretionary timing, ~30s execution limits) guarantees exact-time execution. Automatic backups are strictly **best-effort**, supplemented by foreground catch-up checks.

### 2.10 Testing Stack
| Test Layer | Recommended Tool | Purpose & Notes |
|---|---|---|
| **Unit & Domain Integration Tests** | **Jest** (`jest` / `jest-expo`) + **in-memory / Node SQLite test adapter** | Fast offline tests for payroll formulas, advance dedup, cash vs profit math, tenant isolation, and SQL migrations. |
| **Component & Screen Tests** | **React Native Testing Library (`@testing-library/react-native`)** | Tests UI forms, Zod validation feedback, owner/business switcher rendering, and accessibility props. |
| **End-to-End (E2E) Mobile Tests** | **Maestro** (alternative: Detox) | Maestro uses declarative YAML flows, handles system dialogs/offline mode toggles cleanly, and requires far less fragile native harness maintenance than Detox across Android/iOS. |

---

## 3. Summary Stack Table (`APPROVED 2026-12-02`)

| Layer / Concern | Approved Choice | Notes / Conditions |
|---|---|---|
| Build Workflow | Expo Development Builds (`expo prebuild` / CNG) | Expo Go excluded for production (`ADR-002`) |
| Framework & Language | React Native (`0.83.10` / Expo SDK `55`, `node >= 20.19.4`) + TypeScript (`strict`) | Android `API 26+` (`NFR-COMPAT-001`), iOS `15.1+` (`NFR-COMPAT-002`); see [expo-compatibility-matrix.md](file:///d:/learning/RUVILO/docs/02-architecture/expo-compatibility-matrix.md) |
| Navigation | React Navigation (Native Stack + Bottom Tabs) | Typed params (`ADR-001`) |
| Local Database | `expo-sqlite` with SQLCipher | Conditionally approved pending 8-point SQLCipher PoC (`ADR-003`) |
| Data Access | Typed SQLite Repositories + `TransactionManager` | Parameterized SQL + composite tenant FKs (`ADR-004`, `ADR-007`) |
| App State | Zustand (UI/session context only) | SQLite remains single source of truth (`ADR-005`) |
| Forms & Validation | React Hook Form + Zod | Shared UI/Domain schemas |
| Secure Storage | `expo-secure-store` + `expo-local-authentication` | Hardware Keychain/Keystore (`OD-009` optional PIN/biometric) |
| Google OAuth & Drive | PKCE OAuth (`expo-auth-session` / `react-native-app-auth`) + Drive REST v3 | Private `appDataFolder` via `drive.appdata` scope (`ADR-010`) |
| Filesystem & Attachments | `expo-file-system` + `expo-image-picker` / `expo-document-picker` | App-private storage packaged in `.rvbak` |
| Backup Crypto & Zip | Native/JSI AES-256-GCM + SHA-256 + PBKDF2 (`600k`) + Zip | Portable recovery passphrase + optional key (`ADR-011`, `OD-013`) |
| Background Backup | `expo-background-task` (WorkManager / BGTaskScheduler) | Best-effort OS execution |
| Testing | Jest + React Native Testing Library + Maestro | Unit, integration, component & E2E |
