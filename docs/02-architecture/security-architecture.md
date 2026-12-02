# Security Architecture — RUVILO

**Document Status:** Proposed for Architecture Review  
**Related Requirements:** `SEC-001`–`SEC-005`, `NFR-SECURITY-001`, `NFR-SECURITY-002`, `NFR-PRIVACY-001`  
**Open Decision Dependencies:** `OD-009`, `OD-013`

> **Governance Clarity:** This document explicitly distinguishes **Confirmed Requirements** (mandated by existing project documents) from **Proposed Security Recommendations** (pending stakeholder approval). It does **not** claim SQLite data-at-rest encryption unless a concrete SQLCipher solution is selected and approved.

---

## 1. Confirmed vs. Proposed Security Controls

| Control Area | Classification | Status / Details |
|---|---|---|
| Local owner/business tenant isolation | **Confirmed Requirement** (`FR-OWNER-004`, `FR-BUSINESS-005`) | Enforced via SessionGuard + SQL composite tenant FKs. |
| Parameterized SQLite queries & input validation | **Confirmed Requirement** (`SEC-002`) | Zod validation + parameterized bindings only. |
| Google OAuth tokens stored in OS Keychain/Keystore | **Confirmed Requirement** (`SEC-003`) | Never stored in SQLite `application_settings` or plaintext files. |
| Zero secrets/keys/credentials in source control | **Confirmed Requirement** (`SEC-005`) | PKCE mobile OAuth flow; no hardcoded secrets. |
| Client-side encrypted Google Drive backups with portable recovery | **Confirmed Requirement** (`SEC-004`, `NFR-SECURITY-002`) | AES-256-GCM + KDF-derived KEK (`OD-013`); independent of Device A keystore. |
| App Lock PIN / Biometrics (Mandatory vs Optional) | **Pending Decision** (`OD-009`) | Architecture builds `AuthGate`; policy awaits stakeholder choice. |
| DB-level SQLCipher encryption at rest | **Proposed Recommendation** (`ADR-003`) | Standard SQLite relies on OS app-sandbox protection unless SQLCipher is approved. |
| App-switcher privacy screen / screenshot blocking | **Proposed Recommendation** | Recommended for financial/payroll screens on Android & iOS. |

---

## 2. Local Database Protection

- **Baseline (Unencrypted SQLite in OS Sandbox):** SQLite files reside strictly inside OS app-private internal storage (`/data/data/<pkg>/databases/` on Android with File-Based Encryption; `Application Support` / `Documents` protected by iOS Data Protection `NSFileProtectionCompleteUntilFirstUserAuthentication` or `Complete`).
  - *Honest Limitation:* Without SQLCipher, a rooted/jailbroken device or unlocked OS backup could inspect raw `.db` files if OS extraction occurs. **RUVILO does not claim database-file encryption under baseline SQLite.**
- **Proposed Enhancement (SQLCipher via `expo-sqlite` SQLCipher / `op-sqlite`):**
  - If approved in `ADR-003`, encrypt the live SQLite database using SQLCipher (AES-256-CBC + HMAC-SHA512) with a random 256-bit DB key stored in Android Keystore / iOS Keychain (and re-wrapped safely during backup export via the portable backup recovery credential).
  - *Trade-off:* Slightly larger native binary size and strict migration/VACUUM INTO SQLCipher key handling during backup & restore.
- **SQL Injection Prevention:** Zero string-interpolated SQL; every query uses prepared parameterized statements (`?` bindings).

---

## 3. Application Lock, PIN & Biometrics (`OD-009`)

- **Gate Placement:** `AppBootstrap` mounts `LockScreen` before hydrating any business UI state when lock is active, and re-locks on configurable background inactivity timeout.
- **PIN Handling:**
  - User PIN is never stored in plaintext.
  - Stored as a salted hash using PBKDF2-HMAC-SHA256 / Argon2id (random 128-bit salt stored alongside hash in Secure Storage).
  - Exponential backoff lockout after repeated failed attempts (e.g., 5 failures → 30s cooldown, escalating).
- **Biometrics (`expo-local-authentication` / `react-native-biometrics`):**
  - Acts solely as a convenience unlock trigger backed by OS biometric prompt, always falling back to local PIN.
- **Multi-Owner Profile Isolation:** If `OD-009` selects per-owner PINs, switching from Owner A to Owner B enforces verification before `SessionStore` loads Owner B's businesses.

---

## 4. Secure Credential & Google OAuth Token Protection

- **Storage Location:** All OAuth access/refresh tokens reside strictly in **Android Keystore (EncryptedSharedPreferences)** and **iOS Keychain** (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` so best-effort background backup tasks can refresh tokens without exposing them to device-to-device unencrypted cloud extraction).
- **No `client_secret` in Binary:** Use PKCE mobile OAuth flow (`EIR-001`) so no Google OAuth client secret is embedded in APK/IPA or repository (`SEC-005`).
- **Scope Minimization:** Request only `https://www.googleapis.com/auth/drive.appdata` (or `drive.file` per `ADR-010`)—never broad `drive` read-all-files, Gmail, or identity scopes beyond email display.
- **Revocation / Disconnect:** Disconnecting Google Drive revokes/deletes local OAuth tokens immediately without affecting offline local business records.

---

## 5. Backup Encryption & Recovery Credential Handling (`OD-013`)

- **Threat Addressed:** Google Drive account compromise or unauthorized Drive access must not expose business financials, employee salaries, or receipt attachments.
- **Cryptographic Design:**
  - Authenticated encryption: **AES-256-GCM** encrypting the compressed backup archive.
  - Envelope key management: Random 256-bit DEK wrapped by KEK derived from the user's **Recovery Passphrase** (and/or exported **256-bit Recovery Key** per `OD-013`) using Argon2id / PBKDF2-HMAC-SHA256.
  - **Device Independence:** Recovery credential is entered by the user on any replacement device—never locked to original device hardware keys.
  - **Zero Plaintext Persistence of Passphrase:** The user's recovery passphrase is never saved in SQLite or logged. (Optional convenience: caching only a local device-unlock token or prompting on restore, while allowing automatic backups to wrap using a securely cached KEK/wrapping key in OS Secure Storage if user enables auto-backup without typing passphrase every night.)

---

## 6. Sensitive Data Exposure, Files & Logging

- **Screenshot & App-Switcher Privacy (`PROPOSED`):**
  - Android: `FLAG_SECURE` (or toggleable privacy mode) on sensitive screens (Lock, Payroll, Salary Slips, Cash, Recovery Key display) to prevent OS recents thumbnails and screenshots.
  - iOS: Blur/privacy overlay view attached on `AppState` `inactive`/`background` transitions so OS app-switcher snapshots never leak financial totals.
- **Local Attachment Protection:**
  - Receipt attachments saved inside app-private storage (not public Camera Roll / Downloads gallery) with randomized UUID filenames (`attachments/<uuid>.<ext>`), excluded from unencrypted OS cloud photo auto-sync.
  - Android `android:allowBackup="false"` in `AndroidManifest.xml` (and iOS `NSURLIsExcludedFromBackupKey` on DB/attachments) recommended so unencrypted OS-level iCloud/AutoBackup does not silently copy local financial databases outside RUVILO's encrypted Drive backup pipeline!
- **Logging Restrictions:**
  - Production logger enforces a strict redaction filter: **never** log OAuth tokens, PINs, passphrases, recovery keys, employee salaries, or transaction amounts in `console.log`, crash logs, or `backup_history.error_summary`.

---

## 7. Data Deletion, Device Loss & Replacement

- **In-App Data Deletion / Reset:** Providing a "Reset Local App Data" action (with multi-step confirmation) must securely delete SQLite DB files (`.db`, `-wal`, `-shm`), wipe all local attachment files, clear Secure Storage tokens/PINs, and reset Zustand memory state.
- **Device Loss Mitigation:**
  - OS screen lock + optional/mandatory RUVILO App Lock (`OD-009`) blocks immediate physical access.
  - Revoking app access from Google Account Security invalidates stolen device OAuth refresh tokens remotely.
  - Business data is recovered on a replacement phone via Google Drive + user's portable recovery credential (`FR-RESTORE-001`–`003`).
