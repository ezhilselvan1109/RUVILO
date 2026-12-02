# Security Architecture — RUVILO

**Document Status:** `APPROVED` (`2026-12-02` — `ADR-003` SQLCipher Subject to Mandatory 8-Point PoC; `OD-009` Optional Lock; `ADR-010`/`ADR-011`/`OD-013` Ratified)  
**Related Requirements:** `SEC-001`–`SEC-005`, `NFR-SECURITY-001`, `NFR-SECURITY-002`, `NFR-PRIVACY-001`

---

## 1. Explicit Separation of Security Mechanisms (`ADR-003` & `ADR-011`)

RUVILO strictly separates four independent security layers—none may be conflated or substituted for another:

| Mechanism | Scope | Storage / Key Custody | Status |
|---|---|---|---|
| **1. Local DB Encryption at Rest** | Protects live on-device SQLite pages (`expo-sqlite` + **SQLCipher** AES-256). | Random 256-bit DB key generated on device & stored in device Keystore/Keychain. | **Conditionally Approved** (`ADR-003` — unverified until 8-point SQLCipher PoC passes; never silently replace with unencrypted SQLite). |
| **2. Device-Specific Secure-Storage Keys** | Protects device-local SQLCipher DB key, salted PIN hash, OAuth tokens, and Device A auto-backup vault wrap cache. | Android Keystore / iOS Keychain (`ThisDeviceOnly`). | **Approved** (`SEC-003`, `ADR-003`). Cannot be transferred to a replacement device. |
| **3. Portable Backup Archive Encryption** | Protects `.rvbak` snapshot archives uploaded to Google Drive `appDataFolder`. | AES-256-GCM with fresh random 256-bit DEK per archive + SHA-256 `manifest.json`. | **Approved** (`ADR-011`, `SEC-004`). |
| **4. Portable Recovery Credentials** | Allows decrypting `.rvbak` backups on any replacement device without Device A. | User-held **Recovery Passphrase** (`PBKDF2-HMAC-SHA256`, 600,000 iterations) + optional **256-bit Recovery Key**. | **Approved** (`OD-013` Option C, `ADR-011`). Zero central key escrow. |

---

## 2. Local Database Protection (`ADR-003`)

- **Target Production State:** Live SQLite database encrypted via **SQLCipher** (`expo-sqlite`), subject to passing the mandatory 8-point Proof-of-Concept in [ADR-003.md](file:///d:/learning/RUVILO/docs/02-architecture/architecture-decision-records/ADR-003.md).
- **App Sandbox & OS Backup Exclusion:** Database and attachment files reside inside app-private internal storage with `android:allowBackup="false"` and iOS `NSURLIsExcludedFromBackupKey` so unencrypted OS backups do not bypass RUVILO's encrypted Drive pipeline.
- **SQL Injection Prevention:** Zero string-interpolated SQL; parameterized `?` bindings and Zod domain validation (`SEC-002`).

---

## 3. Application Lock, PIN & Biometrics (`OD-009` Option A)

- **Optional App Lock:** User chooses whether to enable App Lock PIN (and optional OS biometric convenience unlock) in Security Settings (`FR-SETTINGS-001`).
- **PIN Storage & Brute-Force Protection:** Salted PBKDF2-HMAC-SHA256 / Argon2id PIN hash stored in Android Keystore / iOS Keychain (never plaintext in SQLite), with exponential lockout throttling after failed attempts.
- **Biometrics:** Convenience unlock backed by `expo-local-authentication`, always falling back to local PIN.

---

## 4. Google OAuth Token Protection (`ADR-010`)

- **PKCE Mobile OAuth:** Zero `client_secret` committed to source control or bundled in APK/IPA (`SEC-005`).
- **Least-Privilege Scope:** Requests strictly `https://www.googleapis.com/auth/drive.appdata` (`appDataFolder` private backup container).
- **Secure Storage:** Refresh & access tokens stored in OS Keychain (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`) / Android Keystore (`EncryptedSharedPreferences`).
- **Disconnect:** Clearing tokens locally leaves all offline local business records intact.

---

## 5. Backup Encryption & Recovery Credential Handling (`ADR-011`, `OD-013`)

- **AES-256-GCM + PBKDF2-HMAC-SHA256 (`600,000` iterations, 128-bit CSPRNG salt)** + optional 256-bit Recovery Key wrapping dual `.rvbak` header `key_slots`.
- **Unrecoverable Loss Warning:** UI mandates explicit user acknowledgment that losing both the device and portable recovery credentials renders encrypted Drive backups permanently unrecoverable.
- **Staging Hygiene:** Temporary unencrypted snapshot/zip staging files inside app-private temp storage are immediately wiped on backup completion, cancellation, or error.

---

## 6. Sensitive Data Exposure, Files & Logging

- **Screenshot & App-Switcher Privacy (Recommended UX Safeguard):** Blur/privacy overlay on iOS `AppState` background transitions and configurable `FLAG_SECURE` on Android sensitive screens (Lock, Salary Slips, Recovery Key display).
- **Attachment Isolation:** Receipt images/documents stored in app-private storage (`attachments/<uuid>.<ext>`), excluded from public photo galleries.
- **Logging Restrictions:** Strict redaction filter prohibiting OAuth tokens, PINs, SQLCipher keys, passphrases, recovery keys, or unredacted financial payloads in logs or `backup_history.error_summary`.

---

## 7. Data Deletion, Device Loss & Replacement

- **In-App Data Reset:** Multi-step confirmed local wipe deletes SQLite files (`.db`, `-wal`, `-shm`), attachments, restore safety copies/markers, Secure Storage tokens/PINs/DB keys, and resets Zustand session state.
- **Device Loss Mitigation:** OS lock + optional RUVILO App Lock (`OD-009`) + remote Google Account OAuth revocation + replacement-device recovery via `appDataFolder` + portable recovery credentials (`OD-013`).
