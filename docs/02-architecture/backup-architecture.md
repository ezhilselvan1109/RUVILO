# Google Drive Backup and Restore Architecture — RUVILO

**Document Status:** Proposed for Architecture Review  
**Related Requirements:** `FR-BACKUP-001`–`004`, `FR-RESTORE-001`–`003`, `BRR-001`–`006`, `NFR-BACKUP-001`, `NFR-RESTORE-001`, `NFR-SECURITY-002`  
**Open Decision Dependencies:** `OD-008`, `OD-013`

---

## 1. Architectural Principles & Hard Boundaries

1. **Cold Snapshot Storage Only:** SQLite remains the sole live database. Google Drive stores self-contained encrypted snapshot archives only—never live queries or bidirectional sync.
2. **OAuth Purpose Restriction:** Google OAuth 2.0 authorizes Drive backup/restore access only (`FR-BACKUP-001`); it never authenticates local RUVILO owner profiles.
3. **Device-Independent Recovery:** Encryption keys protecting Drive backups must be derivable from a user-held recovery credential (`OD-013`), never bound exclusively to Device A's hardware Keystore/Keychain.
4. **Best-Effort Background Execution:** Android (`WorkManager`) and iOS (`BGTaskScheduler`) strictly control when background jobs run; automatic backups are always **best-effort** with transparent status reporting and foreground catch-up.

---

## 2. Google OAuth & Drive Storage Evaluation

### 2.1 OAuth Integration Strategy
- **Flow:** OAuth 2.0 Authorization Code Flow with **PKCE** (or native Google Sign-In SDK configured without embedding any `client_secret` in mobile source/binaries, satisfying `SEC-005`).
- **Tokens:** Refresh + Access tokens stored exclusively in **iOS Keychain / Android Keystore** (`expo-secure-store` / `react-native-keychain`). Access tokens expire (~1 hour) and are silently refreshed using the refresh token prior to Drive REST v3 API calls.

### 2.2 Storage Location Evaluation: `appDataFolder` vs. User-Visible Drive Folder (`ADR-010`)

| Dimension | `appDataFolder` (`drive.appdata` scope) | User-Visible Folder e.g. `RUVILO Backups/` (`drive.file` scope) |
|---|---|---|
| **Google OAuth Verification Scope** | Restricted-use app-hidden space; minimal visibility clutter. | `drive.file` (per-file access created by RUVILO only—lowest-friction Google OAuth verification). |
| **User Visibility in Drive UI** | Hidden from normal Google Drive files list (user only sees total app storage usage under Drive Settings → Manage Apps). | Visible inside user's Google Drive (`My Drive/RUVILO Backups/`). |
| **Accidental Deletion / Tampering Risk** | **Very low** — users cannot accidentally move, rename, or delete individual backup files in Drive UI. | **Moderate** — users might manually delete/rename `.ruvilo` files, though `drive.file` protects all other unrelated Drive files. |
| **User Confidence & Portability** | Some users worry when they cannot "see" a backup file in Drive. | High transparency; user can visually confirm backup file timestamps/sizes or copy the encrypted archive elsewhere. |
| **Multi-Device Discovery** | Accessible by any RUVILO install authorized with the same Google account + client ID. | Accessible by any RUVILO install using `drive.file` (for files created by RUVILO). |

**Proposed Recommendation (`ADR-010`, `PROPOSED`):** **`appDataFolder` (`drive.appdata`)** as primary recommendation to prevent accidental user deletion/corruption of encrypted archives—or **`RUVILO Backups/` via `drive.file`** if stakeholder prefers user-visible files in Drive UI. Both scopes isolate RUVILO from reading unrelated user Drive documents (`NFR-PRIVACY-001`).

---

## 3. Backup Archive Format, Snapshot Consistency & Encryption

### 3.1 Consistent SQLite Snapshot
Copying a live WAL-mode SQLite file directly risks torn pages or missing `-wal` frames. Therefore, the Backup Engine uses SQLite's native snapshot mechanism:
- Execute `VACUUM INTO '<staging_dir>/ruvilo_snapshot.db'` (or SQLite Online Backup API) inside a read-consistent boundary.
- Result: A single, defragmented, standalone SQLite database file with all committed transactions consolidated and zero `-wal`/`-shm` sidecars required.

### 3.2 Archive Contents & Compression
Staging builds an uncompressed bundle, computes integrity hashes, compresses via ZIP, and then encrypts:
```text
staging_bundle.zip
├── manifest.json            # Metadata + SHA-256 hashes of every entry
├── ruvilo_snapshot.db       # Consistent SQLite snapshot (vN)
└── attachments/             # Copied receipt images/documents matching `attachments` table
    └── <attachment_id>.<ext>
```

### 3.3 Integrity Manifest (`manifest.json`)
```json
{
  "format_version": 1,
  "app_version": "0.1.0",
  "schema_version": 1,
  "created_at_utc": "2026-12-02T13:30:00.000Z",
  "last_local_mutation_utc": "2026-12-02T13:28:11.000Z",
  "device_platform": "android",
  "counts": { "owners": 2, "businesses": 3, "employees": 18, "attachments": 42 },
  "db_sha256": "<hex>",
  "attachments_sha256": { "attachments/<id>.jpg": "<hex>" }
}
```
Plus an outer archive integrity tag (AEAD GCM authentication tag + header SHA-256) verified prior to unpacking.

### 3.4 Portable Envelope Encryption (`OD-013`, `ADR-011`)
1. Generate a random 256-bit **Data Encryption Key (DEK)** per backup (or per backup vault).
2. Encrypt `staging_bundle.zip` using **AES-256-GCM** with unique 96-bit IV/nonce and AAD bound to format/header metadata.
3. Wrap the DEK using a **Key Encryption Key (KEK)** derived via **Argon2id (or PBKDF2-HMAC-SHA256 with ≥ 310,000 iterations + random 128-bit salt)** from the user's **Recovery Passphrase** and/or **256-bit Recovery Key** (`OD-013`).
4. Store the wrapped DEK, KDF parameters, salt, and nonce inside the backup file header (`ruvilo_<UTC_TIMESTAMP>_v<SCHEMA>.rvbak`).
5. **Result:** A brand-new replacement device with zero prior local keys can derive the KEK from the user's passphrase/recovery key, unwrap the DEK, verify AEAD tag + SHA-256 manifest, and decrypt cleanly.

---

## 4. Upload, Versioning, Retention & Automatic Scheduling

- **Upload Process:** Uses Google Drive REST v3 **resumable upload** (`uploadType=resumable`) for reliability over mobile networks on archives containing attachments.
- **Versioning & Naming:** Every backup uploads as a distinct timestamped snapshot (`ruvilo_20261202T133000Z_v1.rvbak`) with Drive `appProperties` metadata (`schema_version`, `created_at_utc`, `last_local_mutation_utc`, `sha256_hex`) so `ListBackups` does not have to download full encrypted files just to show timestamps/sizes!
- **Proposed Retention Policy (`PROPOSED`):** Keep the latest **10** snapshots (or latest **7 daily + 4 weekly** snapshots) on Google Drive; prune oldest snapshots only *after* a newer snapshot has uploaded and verified successfully.
- **Automatic Backup Scheduling (Best-Effort):**
  - Android: `WorkManager` periodic task (`NetworkType.CONNECTED` or `UNMETERED` when Wi-Fi-only enabled, battery-not-low).
  - iOS: `BGProcessingTask` / `BGAppRefreshTask` (subject to iOS discretionary execution and ~30s execution budget).
  - Both skip upload cleanly when `last_local_mutation_utc <= last_successful_backup_mutation_utc`, and record accurate `SUCCEEDED` / `FAILED` rows in `backup_history`.
- **Retry Handling:** Transient network/5xx errors use exponential backoff on manual retry or next OS schedule window; `401/403` revoked OAuth marks Drive connection `NEEDS_REAUTH` without deleting local data.

---

## 5. Sequence Diagrams

### 5.1 Manual Backup Sequence

```mermaid
sequenceDiagram
    actor Owner
    participant UI as "Backup Screen"
    participant UC as "RunManualBackupUseCase"
    participant DB as "SQLite (VACUUM INTO)"
    participant Crypto as "Zip + AES-GCM + SHA-256"
    participant OAuth as "SecureStore / OAuth"
    participant Drive as "Google Drive API v3"

    Owner->>UI: Tap "Back Up Now"
    UI->>UC: execute()
    UC->>UC: Log backup_history (IN_PROGRESS)
    UC->>DB: Create consistent snapshot in staging
    DB-->>UC: ruvilo_snapshot.db
    UC->>Crypto: Collect attachments + manifest + SHA-256 + ZIP
    Crypto->>Crypto: Encrypt with DEK wrapped by Recovery Credential
    UC->>OAuth: Get / refresh access token
    OAuth-->>UC: Valid Access Token
    UC->>Drive: Resumable upload (.rvbak + appProperties)
    Drive-->>UC: 200 OK (drive_file_id)
    UC->>UC: Update backup_history (SUCCEEDED) & prune staging
    UC-->>UI: Display Backup Succeeded + Timestamp
```

### 5.2 Best-Effort Automatic Backup Sequence

```mermaid
sequenceDiagram
    participant OS as "Android WorkManager / iOS BGTask"
    participant Worker as "BackgroundBackupWorker"
    participant Settings as "application_settings"
    participant UC as "RunBackupPipeline"
    participant Drive as "Google Drive API v3"

    OS->>Worker: Wake up (best-effort OS window)
    Worker->>Settings: Check auto_backup_enabled & dirty timestamp
    alt No changes since last backup OR Wi-Fi required & absent
        Worker-->>OS: Finish (No-op / Reschedule)
    else Changes pending & constraints met
        Worker->>UC: Execute snapshot + compress + encrypt + upload
        alt Upload succeeds within OS budget
            UC->>Drive: Upload snapshot
            Drive-->>UC: 200 OK
            UC-->>Worker: Log SUCCEEDED in backup_history
            Worker-->>OS: TaskResult.Success
        else Network drop / OS timeout / Token revoked
            UC-->>Worker: Cleanup staging; preserve local SQLite; log FAILED
            Worker-->>OS: TaskResult.Retry / Failed
        end
    end
```

### 5.3 Restore to a New (Replacement) Device Sequence

```mermaid
sequenceDiagram
    actor Owner
    participant UI as "Restore Screen (Device B)"
    participant Auth as "Google OAuth + Keychain/Keystore"
    participant Drive as "Google Drive API v3"
    participant Restore as "ExecuteAtomicRestoreUseCase"
    participant FS as "Local SQLite & Attachments"

    Owner->>UI: Connect Google Account on Device B
    UI->>Auth: OAuth PKCE Consent (Drive scope)
    Auth-->>UI: Tokens stored in Device B Secure Storage
    UI->>Drive: List RUVILO snapshots (metadata)
    Drive-->>UI: Sorted snapshot list
    Owner->>UI: Select snapshot & enter Recovery Credential (OD-013)
    UI->>Restore: downloadAndVerify(fileId, credential)
    Restore->>Drive: Download .rvbak to staging
    Restore->>Restore: Derive KEK -> Unwrap DEK -> AES-GCM Decrypt -> Unzip
    Restore->>Restore: Verify SHA-256 manifest & schema compatibility
    alt Local DB exists and is newer (OD-008)
        Restore-->>UI: Request explicit confirmation (newer local data warning)
        Owner->>UI: Confirm overwrite
    end
    Restore->>FS: Move current DB/attachments to temp safety copy
    Restore->>FS: Place restored SQLite + attachments & run forward migrations
    alt Migration & DB open succeed
        Restore->>FS: Delete temp safety copy; log RESTORE SUCCEEDED
        Restore-->>UI: Reload SessionStore & launch unlocked app
    else Any swap/migration error
        Restore->>FS: Rollback from temp safety copy
        Restore-->>UI: Abort cleanly with error (original local data intact)
    end
```

### 5.4 Failed Backup Recovery Sequence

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
    UC->>FS: Delete incomplete staging files
    UC->>Hist: Record FAILED + sanitized error_code & user message
    Note over DB: Live SQLite & attachments remain 100% untouched
    UC-->>UI: Show failure reason & actionable action (Retry / Reconnect Drive)
    Owner->>UI: Resolve cause & tap Retry
    UI->>UC: Re-run fresh snapshot backup
```
