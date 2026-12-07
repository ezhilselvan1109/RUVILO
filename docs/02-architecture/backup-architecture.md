# Google Drive Backup and Restore Architecture — RUVILO

**Document Status:** `IMPLEMENTED` (`2026-12-07` — `W4-F12` (`F12-T01`–`F12-T10`), SQLCipher Snapshot PoC Verified, `ADR-010`, `ADR-011`, `OD-008`, `OD-013`, `ARCH-FIX-001` §G–H)
**Related Requirements:** `FR-BACKUP-001`–`004`, `FR-RESTORE-001`–`003`, `BRR-001`–`006`, `NFR-BACKUP-001`, `NFR-RESTORE-001`, `NFR-SECURITY-002`

---

## 1. Architectural Principles & Hard Boundaries

1. **Cold Snapshot Storage Only:** SQLite remains the sole live database. Google Drive stores encrypted snapshot archives only—never live queries, cloud DB storage, backend APIs, or bidirectional sync.
2. **OAuth Purpose Restriction (`ADR-010`):** Google OAuth 2.0 authorizes Drive `appDataFolder` access strictly for backup/restore (`FR-BACKUP-001`)—never for authenticating local RUVILO owner profiles.
3. **Device-Independent Recovery (`OD-013`, `ADR-011`):** Backup encryption uses portable recovery credentials (passphrase + optional recovery key) so any replacement device can decrypt without Device A's Keystore or Keychain.
4. **Best-Effort Background Execution:** Android (`WorkManager`) and iOS (`BGTaskScheduler`) control background execution timing; automatic backups are strictly **best-effort** with honest status reporting and foreground catch-up.

---

## 2. Google OAuth & `appDataFolder` Storage (`ADR-010`)

- **OAuth Scope & Android Native Authorization:** Uses **Google Play Services `Identity.getAuthorizationClient`** requesting strictly `https://www.googleapis.com/auth/drive.appdata` for `com.ruvilo.app` without embedding any `client_secret`, browser redirects, or `openid`/`profile`/`email` scopes (`SEC-005`). Short-lived access tokens (`refreshToken: null`) reside exclusively in Android Keystore via `ExpoSecureStorageService` and renew silently via Play Services when expired.
- **Private App-Managed Storage (`appDataFolder`):**
  - **Upload & Download:** Resumable uploads (`uploadType=resumable`, `parents: ['appDataFolder']`) and authenticated media downloads to app-private staging.
  - **Listing & Version Handling:** `files.list` with `spaces=appDataFolder` reads Drive `appProperties` (`schema_version`, `created_at_utc`, `last_local_mutation_utc`, `sha256_hex`) to display sorted snapshot versions inside RUVILO's Backup & Restore UI.
  - **Replacement-Device Discovery:** Signing into the same Google account on Device B with RUVILO automatically exposes all `appDataFolder` snapshots.
  - **User-Visible Limitation:** Snapshots inside `appDataFolder` are hidden from Google Drive's normal file list (users only see total app quota under *Google Drive → Settings → Manage Apps*), preventing accidental user deletion/renaming while making RUVILO's in-app Backup History UI the primary inspection view.
  - **Revoked OAuth & Offline Handling:** Revoked/expired OAuth (`401`/`403`) marks Drive connection `NEEDS_REAUTH`; offline attempts fail safely without altering local SQLite data and log `FAILED` in `backup_history`.

---

## 3. WAL-Compatible SQLite Snapshot & SQLCipher Rules (`ARCH-FIX-001` §H)

- **WAL Mode & Active Transactions:** Live SQLite runs in `PRAGMA journal_mode = WAL`. Simply copying `.db` misses uncommitted/uncheckpointed `-wal` frames. Therefore, the Backup Engine executes SQLite's snapshot export (`VACUUM INTO '<staging>/ruvilo_snapshot.db'` or native backup API) inside a consistent read boundary, consolidating committed WAL frames into a standalone database file.
- **SQLCipher Mandatory Gate (`ADR-003`):**
  - If SQLCipher encrypts the live DB using Device A's Keystore/Keychain key, a raw SQLCipher-encrypted copy would be unreadable on Device B!
  - Therefore, during backup staging inside app-private temp storage, `ruvilo_snapshot.db` must be exported into a portable snapshot form immediately wrapped inside the AES-256-GCM `.rvbak` archive (or re-keyed to the backup DEK), and staging files must be wiped immediately after encryption/cancellation.
  - **Validation Requirement:** Do **not** assume a backup is valid merely because an archive file was created—post-staging verification must confirm archive readability, manifest SHA-256 hashes, and AEAD tag integrity; live SQLCipher snapshot export + Device B restore **must** pass the mandatory 8-point SQLCipher PoC (`ADR-003`) before implementation.

---

## 4. Archive Format, Integrity Manifest & Portable Encryption (`ADR-011`, `OD-013`)

```text
staging_bundle.zip
├── manifest.json            # App/schema version, timestamps, record counts, SHA-256 per file
├── ruvilo_snapshot.db       # Consistent standalone SQLite snapshot
└── attachments/             # Receipt attachments matching `attachments` table
    └── <attachment_id>.<ext>
```

- **Authenticated Encryption:** **AES-256-GCM** (96-bit CSPRNG nonce, 128-bit authentication tag, AAD bound to `.rvbak` header metadata) encrypting `staging_bundle.zip` using a fresh 256-bit random **DEK**.
- **Exact KDF Specification:** **PBKDF2-HMAC-SHA256 with `600,000` iterations** and a 128-bit CSPRNG salt (`kdf_alg: "pbkdf2-sha256"`, `iterations: 600000` recorded in `.rvbak` header) deriving the 256-bit **KEK** from the user's **Recovery Passphrase**.
- **Optional Portable Recovery Key (`OD-013` Option C):** When enabled, a CSPRNG 256-bit Recovery Key wraps a second independent `key_slot` for the DEK in the `.rvbak` header (`key_slots: [passphrase_slot, recovery_key_slot?]`).
- **Device A Automatic Backup vs. Device B Restore:** Device A caches a local wrapping copy of the active backup vault key in OS Secure Storage so unattended best-effort background backups can encrypt `.rvbak` files—while **always** embedding the portable recovery-credential `key_slots` in the `.rvbak` header so Device B decrypts cleanly without Device A.
- **Credential Change & Key Rotation:** Changing the recovery passphrase generates a new vault `DEK_new` and `KEK_new` for future backups; older `.rvbak` files remain self-contained with their prior `key_slots` (prompting for the prior passphrase if restoring an older archive).
- **Unrecoverable Loss Warning:** Setup UI explicitly warns that **losing both the device and portable recovery credentials renders encrypted Drive backups permanently unrecoverable**.

---

## 5. Pre-Restore Safety Backup & Interrupted Restore Crash Recovery (`OD-008`, `ARCH-FIX-001` §G)

1. **Verified Local Safety Backup (`OD-008` Option B):** Before replacing existing local data (especially when restoring an older snapshot over newer `last_local_mutation_utc`), RUVILO creates a full local safety copy (`ruvilo_restore_safety/`) of the current SQLite DB + attachments and **verifies its integrity checksum** before beginning the swap.
2. **Persistent Restore-in-Progress Marker (`ARCH-FIX-001` §G):**
   - **Creation:** Written atomically (`app_private/restore_state.json` containing `{ state: "IN_PROGRESS", safety_dir, started_at_utc, target_archive }`) immediately **before** closing active DB connections and modifying live DB/attachment paths.
   - **Removal:** Deleted **only after** the restored SQLite DB and attachments are in place, `MigrationRunner` forward migrations complete cleanly, `PRAGMA foreign_key_check` passes, and a test read query succeeds—followed by cleanup of `ruvilo_restore_safety/`.
   - **Crash Detection & Recovery (`AppBootstrap`):** On every app launch, before opening repositories, `AppBootstrap` inspects `restore_state.json`. If present (`IN_PROGRESS` or `ROLLBACK_PENDING`), `AppBootstrap` treats the live DB as potentially half-swapped, **automatically restores the verified `ruvilo_restore_safety/` copy** back into live paths, verifies DB open, and deletes the marker only once recovery succeeds.
   - **Recovery Failure Safety:** If automatic rollback encounters an I/O error (e.g., full storage), RUVILO **never** deletes `ruvilo_restore_safety/`; it keeps the safety copy intact, surfaces a dedicated Recovery Diagnostic screen explaining the error, and offers retry or Drive restore after freeing space.

---

## 6. Sequence Diagrams

### 6.1 Manual Backup Sequence

```mermaid
sequenceDiagram
    actor Owner
    participant UI as "Backup Screen"
    participant UC as "RunManualBackupUseCase"
    participant DB as "SQLite (WAL / VACUUM INTO)"
    participant Crypto as "Zip + AES-256-GCM + SHA-256"
    participant OAuth as "SecureStore / PKCE OAuth"
    participant Drive as "Google Drive appDataFolder"

    Owner->>UI: Tap "Back Up Now"
    UI->>UC: execute()
    UC->>UC: Log backup_history (IN_PROGRESS)
    UC->>DB: Export consistent WAL snapshot to staging
    DB-->>UC: ruvilo_snapshot.db
    UC->>Crypto: Bundle attachments + manifest SHA-256 + ZIP + verify
    Crypto->>Crypto: AES-256-GCM encrypt (DEK wrapped by PBKDF2 600k + key_slots)
    UC->>OAuth: Get / refresh drive.appdata access token
    OAuth-->>UC: Valid Access Token
    UC->>Drive: Resumable upload (.rvbak + appProperties to appDataFolder)
    Drive-->>UC: 200 OK (drive_file_id)
    UC->>UC: Update backup_history (SUCCEEDED) & wipe staging
    UC-->>UI: Display Backup Succeeded + Timestamp
```

### 6.2 Best-Effort Automatic Backup Sequence

```mermaid
sequenceDiagram
    participant OS as "Android WorkManager / iOS BGTask"
    participant Worker as "BackgroundBackupWorker"
    participant Settings as "application_settings"
    participant UC as "RunBackupPipeline"
    participant Drive as "Google Drive appDataFolder"

    OS->>Worker: Wake up (best-effort OS window)
    Worker->>Settings: Check auto_backup_enabled & dirty timestamp
    alt No changes since last backup OR Wi-Fi constraint unmet
        Worker-->>OS: Finish (No-op / Reschedule)
    else Changes pending & constraints met
        Worker->>UC: Snapshot + ZIP + AES-256-GCM (cached local wrap + portable key_slots) + Upload
        alt Upload succeeds within OS budget
            UC->>Drive: Upload snapshot to appDataFolder
            Drive-->>UC: 200 OK
            UC-->>Worker: Log SUCCEEDED in backup_history
            Worker-->>OS: TaskResult.Success
        else Network drop / OS timeout / Token revoked
            UC-->>Worker: Wipe staging; preserve live SQLite; log FAILED
            Worker-->>OS: TaskResult.Retry / Failed
        end
    end
```

### 6.3 Restore to a New (Replacement) Device Sequence

```mermaid
sequenceDiagram
    actor Owner
    participant UI as "Restore Screen (Device B)"
    participant Auth as "Android AuthorizationClient + Keystore"
    participant Drive as "Google Drive appDataFolder"
    participant Restore as "ExecuteAtomicRestoreUseCase"
    participant FS as "Local SQLite, Attachments & Marker"

    Owner->>UI: Connect Google Account on Device B
    UI->>Auth: Play Services Authorize (drive.appdata)
    Auth-->>UI: Access token stored in Device B Keystore
    UI->>Drive: List appDataFolder snapshots (metadata)
    Drive-->>UI: Sorted snapshot list
    Owner->>UI: Select snapshot & enter Passphrase / Recovery Key (OD-013)
    UI->>Restore: downloadAndVerify(fileId, credential)
    Restore->>Drive: Download .rvbak to staging
    Restore->>Restore: PBKDF2 (600k) -> Unwrap DEK -> AES-256-GCM Decrypt -> Verify SHA-256 manifest
    alt Local DB exists
        Restore->>FS: Create & verify local safety backup (OD-008)
        alt Local data is newer than backup
            Restore-->>UI: Warn newer local data + confirm (safety copy verified)
            Owner->>UI: Confirm restore
        end
    end
    Restore->>FS: Write persistent restore_state.json marker (IN_PROGRESS)
    Restore->>FS: Swap DB (re-key to Device B SQLCipher key if PoC active) & attachments + forward migrations
    alt Migration & validation query succeed
        Restore->>FS: Remove restore_state.json marker & safety copy; log SUCCEEDED
        Restore-->>UI: Reload SessionStore & launch app
    else Any swap/migration error or restart crash
        Restore->>FS: Recover verified safety copy (never delete safety copy on error)
        Restore-->>UI: Abort cleanly with diagnostic message
    end
```

### 6.4 Failed Backup Recovery Sequence

```mermaid
sequenceDiagram
    actor Owner
    participant UC as "RunBackupUseCase"
    participant FS as "Staging Filesystem"
    participant DB as "Local SQLite (Live)"
    participant Hist as "backup_history"
    participant UI as "Backup Status UI"

    UC->>FS: Stage snapshot & encrypted archive
    UC-xDrive: Upload fails (Offline / 401 Revoked / 403 Quota / Timeout)
    UC->>FS: Wipe incomplete staging files
    UC->>Hist: Record FAILED + sanitized error_code & user message
    Note over DB: Live SQLite & attachments remain 100% untouched
    UC-->>UI: Show failure reason & actionable action (Retry / Reconnect Drive)
    Owner->>UI: Resolve cause & tap Retry
    UI->>UC: Re-run fresh snapshot backup
```
