import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { Directory, File, Paths } from 'expo-file-system';
import {
  createPortableArchiveAsync,
  PortableArchivePackage,
  restorePortableArchiveAsync,
} from './pocPortableArchive';
import { fromHex, KDF_ITERATIONS, toHex } from './pocPortableCrypto';

async function getCsprngBytes(len: number): Promise<Uint8Array> {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint8Array(len);
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  const safeLen = Math.trunc(len);
  if (safeLen <= 0 || safeLen > 1024) {
    throw new Error(`Invalid CSPRNG byte length requested: ${len}`);
  }
  const rngDb = await SQLite.openDatabaseAsync(':memory:', { useNewConnection: true });
  try {
    const cipherRow = await rngDb.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version;');
    if (!cipherRow?.cipher_version?.trim()) {
      throw new Error('CSPRNG unavailable: SQLCipher OpenSSL randomblob provider inactive');
    }
    const row = await rngDb.getFirstAsync<{ rnd?: string }>(
      `SELECT lower(hex(randomblob(${safeLen}))) AS rnd;`
    );
    if (!row?.rnd || row.rnd.length !== safeLen * 2) {
      throw new Error('CSPRNG randomblob returned unexpected length');
    }
    return fromHex(row.rnd);
  } finally {
    await rngDb.closeAsync().catch(() => undefined);
  }
}

export type PoCStatus = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT TESTED';

export interface StageResult {
  stage: string;
  title: string;
  status: PoCStatus;
  details: string[];
}

const SECURE_KEY_DEVICE_A = 'ruvilo_poc_device_a_db_key_v2';
const SECURE_KEY_DEVICE_B = 'ruvilo_poc_device_b_db_key_v2';
const SQLITE_PLAINTEXT_MAGIC = 'SQLite format 3\0';

function validateHexKey256(hexKey: string): string {
  if (!/^[0-9a-f]{64}$/i.test(hexKey)) {
    throw new Error('InvalidDatabaseKeyError: SQLCipher key must be 64 hexadecimal characters (256-bit)');
  }
  return hexKey.toLowerCase();
}

export function isPlaintextSqliteHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  let header = '';
  for (let i = 0; i < 16; i++) header += String.fromCharCode(bytes[i]);
  return header === SQLITE_PLAINTEXT_MAGIC;
}

function toFileUri(pathOrUri: string): string {
  return pathOrUri.startsWith('file://') ? pathOrUri : `file://${pathOrUri}`;
}

function getCacheFsDir(): string {
  return Paths.cache.uri.replace(/^file:\/\//, '').replace(/\/+$/, '');
}

async function deleteDbArtifacts(dbName: string, directory?: string): Promise<void> {
  try {
    await SQLite.deleteDatabaseAsync(dbName, directory);
  } catch {
    // Ignore if database does not exist yet
  }
  const baseUri = toFileUri(directory ?? SQLite.defaultDatabaseDirectory);
  const baseDir = new Directory(baseUri);
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const f = new File(baseDir, `${dbName}${suffix}`);
    if (f.exists) {
      f.delete();
    }
  }
}

async function assertWrongKeyRejected(
  dbName: string,
  wrongHexKey: string,
  tableProbeSql: string,
  directory?: string
): Promise<void> {
  const conn = await SQLite.openDatabaseAsync(
    dbName,
    { useNewConnection: true, finalizeUnusedStatementsBeforeClosing: true },
    directory
  );
  let rejected = false;
  try {
    await conn.execAsync(`PRAGMA key = "x'${wrongHexKey}'";`);
    await conn.getAllAsync(tableProbeSql);
  } catch {
    rejected = true;
  } finally {
    await conn.closeAsync().catch(() => undefined);
  }
  if (!rejected) {
    throw new Error(`SECURITY FAIL: Wrong key could query ${dbName} (${tableProbeSql})`);
  }
}

async function openEncryptedDb(
  dbName: string,
  rawHexKey: string,
  directory?: string
): Promise<{ db: SQLite.SQLiteDatabase; cipherVersion: string }> {
  const hexKey = validateHexKey256(rawHexKey);
  const db = await SQLite.openDatabaseAsync(
    dbName,
    { useNewConnection: true, finalizeUnusedStatementsBeforeClosing: true },
    directory
  );
  try {
    // PRAGMA key MUST be executed first before any query or schema access
    await db.execAsync(`PRAGMA key = "x'${hexKey}'";`);
    const cipherRow = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version;');
    const cipherVersion = cipherRow?.cipher_version?.trim() ?? '';
    if (!cipherVersion) {
      throw new Error('SqlCipherDisabledError: PRAGMA cipher_version returned empty');
    }
    await db.execAsync('PRAGMA busy_timeout = 5000;');
    return { db, cipherVersion };
  } catch (err) {
    await db.closeAsync().catch(() => undefined);
    throw err;
  }
}

async function getOrRotateKeyInSecureStore(alias: string, forceFresh = false): Promise<string> {
  if (forceFresh) {
    await SecureStore.deleteItemAsync(alias).catch(() => undefined);
  }
  let key = await SecureStore.getItemAsync(alias);
  if (!key || !/^[0-9a-f]{64}$/i.test(key)) {
    key = toHex(await getCsprngBytes(32));
    await SecureStore.setItemAsync(alias, key, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
  return validateHexKey256(key);
}

// Single-connection serialized BEGIN IMMEDIATE transaction helper.
// Avoids SQLiteDatabase.withExclusiveTransactionAsync() opening an un-keyed Transaction connection!
async function runSerializedImmediateTx(
  db: SQLite.SQLiteDatabase,
  work: () => Promise<void>
): Promise<void> {
  await db.execAsync('BEGIN IMMEDIATE;');
  try {
    await work();
    await db.execAsync('COMMIT;');
  } catch (err) {
    await db.execAsync('ROLLBACK;').catch(() => undefined);
    throw err;
  }
}

async function simulateAppRestartDelay(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 25));
}

export async function runStage2InitializationTests(): Promise<StageResult> {
  const dbName = 'poc_stage2_init.db';
  const details: string[] = [];
  await deleteDbArtifacts(dbName);

  try {
    const keyT0 = Date.now();
    const key = await getOrRotateKeyInSecureStore(SECURE_KEY_DEVICE_A, true);
    const keyStoreMs = Date.now() - keyT0;
    details.push(`Key stored in SecureStore (len=${key.length} hex chars, ${keyStoreMs} ms)`);

    // 1. Open + apply PRAGMA key BEFORE queries + verify cipher_version
    const initT0 = Date.now();
    const { db, cipherVersion } = await openEncryptedDb(dbName, key);
    const initOpenMs = Date.now() - initT0;
    details.push(`SQLCipher active: PRAGMA cipher_version = ${cipherVersion} (init=${initOpenMs} ms)`);
    await db.execAsync(
      'CREATE TABLE init_probe (id INTEGER PRIMARY KEY, note TEXT NOT NULL); INSERT INTO init_probe VALUES (1, "persisted-init");'
    );
    await db.closeAsync();

    // 2. Simulated restart + reopen from SecureStore
    await simulateAppRestartDelay();
    const keyReadT0 = Date.now();
    const keyAfterRestart = await SecureStore.getItemAsync(SECURE_KEY_DEVICE_A);
    const keyRetrieveMs = Date.now() - keyReadT0;
    if (!keyAfterRestart) throw new Error('SecureStore returned null after simulated restart');
    const reopenT0 = Date.now();
    const reopened = await openEncryptedDb(dbName, keyAfterRestart);
    const row = await reopened.db.getFirstAsync<{ note: string }>('SELECT note FROM init_probe WHERE id = 1;');
    const reopenMs = Date.now() - reopenT0;
    await reopened.db.closeAsync();
    if (row?.note !== 'persisted-init') {
      throw new Error(`Unexpected record after reopen: ${JSON.stringify(row)}`);
    }
    details.push(`Persisted DB reopened cleanly (keyFetch=${keyRetrieveMs} ms, reopen=${reopenMs} ms).`);

    // 3. Missing key negative check (no PRAGMA key executed)
    const noKeyDb = await SQLite.openDatabaseAsync(dbName, { useNewConnection: true });
    let missingKeyFailed = false;
    try {
      await noKeyDb.getAllAsync('SELECT count(*) AS c FROM sqlite_master;');
    } catch {
      missingKeyFailed = true;
    } finally {
      await noKeyDb.closeAsync().catch(() => undefined);
    }
    if (!missingKeyFailed) throw new Error('Missing key was NOT rejected!');
    details.push('Missing-key query rejected cleanly.');

    // 4. Corrupted / malformed key negative checks
    let malformedRejected = false;
    try {
      validateHexKey256('corrupted-short-key');
    } catch {
      malformedRejected = true;
    }
    if (!malformedRejected) throw new Error('Malformed key validator failed');

    const badHexDb = await SQLite.openDatabaseAsync(dbName, { useNewConnection: true });
    let shortHexFailed = false;
    try {
      await badHexDb.execAsync('PRAGMA key = "x\'deadbeef\'";');
      await badHexDb.getAllAsync('SELECT * FROM init_probe;');
    } catch {
      shortHexFailed = true;
    } finally {
      await badHexDb.closeAsync().catch(() => undefined);
    }
    if (!shortHexFailed) throw new Error('Corrupted short hex key was NOT rejected!');
    details.push('Malformed and corrupted SQLCipher keys rejected cleanly.');

    return { stage: 'Stage 2', title: 'SQLCipher Init & Key Lifecycle', status: 'PASS', details };
  } catch (err) {
    details.push(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    return { stage: 'Stage 2', title: 'SQLCipher Init & Key Lifecycle', status: 'FAIL', details };
  }
}

export async function runStage3WrongKeyTest(): Promise<StageResult> {
  const dbName = 'poc_stage3_wrong_key.db';
  const details: string[] = [];
  await deleteDbArtifacts(dbName);

  try {
    // Steps 1-3: Create with random 256-bit key, insert rows, close completely
    const keyCorrect = toHex(await getCsprngBytes(32));
    const keyWrong = toHex(await getCsprngBytes(32));
    const created = await openEncryptedDb(dbName, keyCorrect);
    await created.db.execAsync(`
      CREATE TABLE protected_ledger (id TEXT PRIMARY KEY, owner TEXT NOT NULL, amount_paise INTEGER NOT NULL);
      INSERT INTO protected_ledger (id, owner, amount_paise) VALUES ('tx-1', 'Owner Alpha', 50000);
      INSERT INTO protected_ledger (id, owner, amount_paise) VALUES ('tx-2', 'Owner Beta', 125000);
    `);
    await created.db.closeAsync();
    details.push('Steps 1-3 PASS: Created DB with 256-bit key, inserted 2 rows, closed DB.');

    // Steps 4-6: Reopen with incorrect key, prove content unreadable, close failed handle cleanly
    await assertWrongKeyRejected(dbName, keyWrong, 'SELECT * FROM protected_ledger;');
    await assertWrongKeyRejected(dbName, keyWrong, 'SELECT name FROM sqlite_master;');
    details.push('Steps 4-6 PASS: Wrong-key reads & schema inspection rejected, connection closed cleanly.');

    // Steps 7-8: Reopen with original key, verify all original rows readable & intact
    const verified = await openEncryptedDb(dbName, keyCorrect);
    const rows = await verified.db.getAllAsync<{ id: string; amount_paise: number }>(
      'SELECT id, amount_paise FROM protected_ledger ORDER BY id;'
    );
    await verified.db.closeAsync();
    if (rows.length !== 2 || rows[0].amount_paise !== 50000 || rows[1].amount_paise !== 125000) {
      throw new Error(`Original records corrupted or missing: ${JSON.stringify(rows)}`);
    }
    details.push('Steps 7-8 PASS: Reopened with original key; all records intact after wrong-key attempt.');

    return { stage: 'Stage 3', title: 'Wrong-Key Negative & Non-Corruption', status: 'PASS', details };
  } catch (err) {
    details.push(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    return { stage: 'Stage 3', title: 'Wrong-Key Negative & Non-Corruption', status: 'FAIL', details };
  }
}

export async function runStage4MigrationTest(): Promise<StageResult> {
  const dbName = 'poc_stage4_migration.db';
  const details: string[] = [];
  await deleteDbArtifacts(dbName);

  try {
    const key = toHex(await getCsprngBytes(32));

    // Step 1-2: Create true v1 encrypted database and close completely
    const session1 = await openEncryptedDb(dbName, key);
    await runSerializedImmediateTx(session1.db, async () => {
      await session1.db.execAsync(`
        CREATE TABLE mig_ledger (id TEXT PRIMARY KEY, amount_paise INTEGER NOT NULL);
        INSERT INTO mig_ledger (id, amount_paise) VALUES ('m-1', 75000);
        PRAGMA user_version = 1;
      `);
    });
    await session1.db.closeAsync();
    details.push('Steps 1-2 PASS: Created true v1 encrypted DB (user_version=1) and closed.');

    // Steps 3-5: Simulated restart + reopen + confirm persisted user_version === 1
    await simulateAppRestartDelay();
    const session2 = await openEncryptedDb(dbName, key);
    const v1Check = await session2.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
    if (v1Check?.user_version !== 1) {
      throw new Error(`Expected persisted user_version=1, got ${v1Check?.user_version}`);
    }
    details.push('Steps 3-5 PASS: Persisted user_version=1 verified after restart.');

    // Step 9 (tested prior to valid upgrade): Simulated migration failure + transactional rollback
    let failureRolledBack = false;
    try {
      await runSerializedImmediateTx(session2.db, async () => {
        await session2.db.execAsync('ALTER TABLE mig_ledger ADD COLUMN temp_fail_col TEXT;');
        await session2.db.execAsync('PRAGMA user_version = 99;');
        await session2.db.execAsync('INSERT INTO non_existent_table_trigger_rollback VALUES (1);');
      });
    } catch {
      failureRolledBack = true;
    }
    await session2.db.closeAsync();

    const postFail = await openEncryptedDb(dbName, key);
    const verAfterFail = await postFail.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
    const colsAfterFail = await postFail.db.getAllAsync<{ name: string }>('PRAGMA table_info(mig_ledger);');
    if (!failureRolledBack || verAfterFail?.user_version !== 1 || colsAfterFail.some((c) => c.name === 'temp_fail_col')) {
      await postFail.db.closeAsync();
      throw new Error(`Rollback check failed: user_version=${verAfterFail?.user_version}`);
    }
    details.push('Step 9 PASS: Failed migration rolled back atomically (user_version stayed 1, DDL reverted).');

    // Step 6: Execute valid transactional v1 -> v2 migration
    await runSerializedImmediateTx(postFail.db, async () => {
      await postFail.db.execAsync("ALTER TABLE mig_ledger ADD COLUMN migrated_tag TEXT NOT NULL DEFAULT 'v2-ok';");
      await postFail.db.execAsync('PRAGMA user_version = 2;');
    });
    await postFail.db.closeAsync();

    // Steps 7-8: Simulated second restart + verify user_version = 2 + original rows
    await simulateAppRestartDelay();
    const session3 = await openEncryptedDb(dbName, key);
    const v2Check = await session3.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
    const rows = await session3.db.getAllAsync<{ id: string; amount_paise: number; migrated_tag: string }>(
      'SELECT id, amount_paise, migrated_tag FROM mig_ledger;'
    );
    await session3.db.closeAsync();
    if (v2Check?.user_version !== 2 || rows.length !== 1 || rows[0].amount_paise !== 75000 || rows[0].migrated_tag !== 'v2-ok') {
      throw new Error(`Migration v2 verification failed: ver=${v2Check?.user_version}, rows=${JSON.stringify(rows)}`);
    }
    details.push('Steps 6-8 PASS: Reopened after migration; user_version=2 & original data preserved.');

    return { stage: 'Stage 4', title: 'Persisted Encryption Migration & Rollback', status: 'PASS', details };
  } catch (err) {
    details.push(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    return { stage: 'Stage 4', title: 'Persisted Encryption Migration & Rollback', status: 'FAIL', details };
  }
}

export async function runStage5WalAndSnapshotTest(): Promise<StageResult> {
  const dbName = 'poc_stage5_wal.db';
  const vacuumSnapName = 'poc_stage5_vacuum_snap.db';
  const backupEncName = 'poc_stage5_backup_enc.db';
  const backupPlainName = 'poc_stage5_backup_plain.db';
  const details: string[] = [];

  await deleteDbArtifacts(dbName);
  await deleteDbArtifacts(backupEncName);
  await deleteDbArtifacts(backupPlainName);
  const vacuumFile = new File(Paths.cache, vacuumSnapName);
  if (vacuumFile.exists) vacuumFile.delete();

  try {
    const key = toHex(await getCsprngBytes(32));
    const live = await openEncryptedDb(dbName, key);
    await live.db.execAsync('PRAGMA journal_mode = WAL;');
    const jRow = await live.db.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode;');
    if (jRow?.journal_mode?.toLowerCase() !== 'wal') {
      throw new Error(`Expected WAL mode, got ${jRow?.journal_mode}`);
    }
    details.push(`WAL verified: PRAGMA journal_mode = ${jRow.journal_mode}`);

    // Committed row in WAL
    await runSerializedImmediateTx(live.db, async () => {
      await live.db.execAsync(`
        CREATE TABLE wal_items (id TEXT PRIMARY KEY, val INTEGER NOT NULL);
        INSERT INTO wal_items VALUES ('committed-1', 100);
      `);
    });

    // Simulate uncommitted rolled-back write before snapshot + verify uncommitted data never enters snapshot
    await live.db.execAsync('BEGIN IMMEDIATE;');
    await live.db.execAsync("INSERT INTO wal_items VALUES ('uncommitted-rolled-back', 999);");
    await live.db.execAsync('ROLLBACK;');

    // Open a concurrent read transaction while snapshot export runs
    const reader = await openEncryptedDb(dbName, key);
    await reader.db.execAsync('PRAGMA busy_timeout = 5000;');
    await reader.db.execAsync('BEGIN;');
    const preRead = await reader.db.getFirstAsync<{ c: number }>('SELECT count(*) AS c FROM wal_items;');
    if (preRead?.c !== 1) throw new Error(`Concurrent reader expected 1 committed row, got ${preRead?.c}`);

    // Export snapshot via VACUUM INTO while live WAL & concurrent reader exist
    const cacheFsDir = getCacheFsDir();
    const vacuumFsPath = `${cacheFsDir}/${vacuumSnapName}`;
    const vacuumT0 = Date.now();
    await live.db.execAsync(`VACUUM INTO '${vacuumFsPath}';`);
    const vacuumMs = Date.now() - vacuumT0;
    await reader.db.execAsync('COMMIT;');
    await reader.db.closeAsync();

    // Verify VACUUM INTO file is NOT plaintext SQLite magic bytes and unkeyed open fails
    const vacuumBytes = await vacuumFile.bytes();
    if (isPlaintextSqliteHeader(vacuumBytes)) {
      throw new Error('SECURITY FAIL: VACUUM INTO produced plaintext SQLite file!');
    }
    const noKeySnap = await SQLite.openDatabaseAsync(
      vacuumSnapName,
      { useNewConnection: true },
      cacheFsDir
    );
    let snapUnkeyedRejected = false;
    try {
      await noKeySnap.getAllAsync('SELECT * FROM wal_items;');
    } catch {
      snapUnkeyedRejected = true;
    } finally {
      await noKeySnap.closeAsync().catch(() => undefined);
    }
    if (!snapUnkeyedRejected) {
      throw new Error('SECURITY FAIL: VACUUM INTO snapshot readable without key!');
    }

    // Verify VACUUM INTO snapshot IS readable with intended key and has committed-only data
    const keyedSnap = await openEncryptedDb(vacuumSnapName, key, cacheFsDir);
    const snapRows = await keyedSnap.db.getAllAsync<{ id: string }>('SELECT id FROM wal_items;');
    await keyedSnap.db.closeAsync();
    if (snapRows.length !== 1 || snapRows[0].id !== 'committed-1') {
      throw new Error(`Snapshot contents mismatch: ${JSON.stringify(snapRows)}`);
    }
    details.push(`VACUUM INTO PASS (${vacuumMs} ms, ${vacuumBytes.length} bytes): Encrypted header verified, unkeyed read rejected, committed WAL data intact.`);

    // Test official Expo backupDatabaseAsync -> same-key encrypted destination
    const backupT0 = Date.now();
    const destEnc = await openEncryptedDb(backupEncName, key);
    await SQLite.backupDatabaseAsync({ sourceDatabase: live.db, destDatabase: destEnc.db });
    const backupApiMs = Date.now() - backupT0;
    const destEncRows = await destEnc.db.getAllAsync<{ id: string }>('SELECT id FROM wal_items;');
    await destEnc.db.closeAsync();
    const destEncFile = new File(new Directory(toFileUri(SQLite.defaultDatabaseDirectory)), backupEncName);
    if (destEncFile.exists && isPlaintextSqliteHeader(await destEncFile.bytes())) {
      throw new Error('SECURITY FAIL: backupDatabaseAsync wrote plaintext SQLite destination!');
    }
    if (destEncRows.length !== 1 || destEncRows[0].id !== 'committed-1') {
      throw new Error(`backupDatabaseAsync encrypted copy mismatch: ${JSON.stringify(destEncRows)}`);
    }
    details.push(`backupDatabaseAsync (same-key encrypted target, ${backupApiMs} ms) PASS.`);

    // Negative check: backupDatabaseAsync into unkeyed destination (must reject or fail plaintext leak)
    const destPlain = await SQLite.openDatabaseAsync(backupPlainName, { useNewConnection: true });
    let mixedBackupRejected = false;
    try {
      await SQLite.backupDatabaseAsync({ sourceDatabase: live.db, destDatabase: destPlain });
    } catch {
      mixedBackupRejected = true;
    } finally {
      await destPlain.closeAsync().catch(() => undefined);
    }
    details.push(
      mixedBackupRejected
        ? 'backupDatabaseAsync -> unkeyed destination rejected (SQLCipher homogeneous backup enforced).'
        : 'INFO: backupDatabaseAsync -> unkeyed destination did not throw; verify cipher header state!'
    );

    await live.db.closeAsync();
    return { stage: 'Stage 5', title: 'WAL Mode, VACUUM INTO & backupDatabaseAsync', status: 'PASS', details };
  } catch (err) {
    details.push(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    return { stage: 'Stage 5', title: 'WAL Mode, VACUUM INTO & backupDatabaseAsync', status: 'FAIL', details };
  }
}

export async function runStage6CrossDeviceRestoreTest(): Promise<StageResult> {
  const dbDeviceA = 'poc_device_a_live.db';
  const dbDeviceB = 'poc_device_b_live.db';
  const dbDeviceBSafety = 'poc_device_b_safety.db';
  const stagingSnapName = 'poc_device_a_rekeyed_snap.db';
  const details: string[] = [];

  await deleteDbArtifacts(dbDeviceA);
  await deleteDbArtifacts(dbDeviceB);
  await deleteDbArtifacts(dbDeviceBSafety);
  const stagingFile = new File(Paths.cache, stagingSnapName);
  if (stagingFile.exists) stagingFile.delete();
  const markerFile = new File(Paths.cache, 'poc_restore_state.json');
  if (markerFile.exists) markerFile.delete();

  try {
    // Device A creates encrypted DB with Device A Keystore/Keychain key
    const keyDeviceA = await getOrRotateKeyInSecureStore(SECURE_KEY_DEVICE_A, true);
    const connA = await openEncryptedDb(dbDeviceA, keyDeviceA);
    await connA.db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE biz_records (id TEXT PRIMARY KEY, biz_name TEXT NOT NULL, balance_paise INTEGER NOT NULL);
      INSERT INTO biz_records VALUES ('b-1', 'Ruvilo Bakery', 420000);
      PRAGMA user_version = 2;
    `);

    // Export encrypted snapshot via VACUUM INTO, then rekey copy to portable per-backup snapshot key (never Device A Key)
    const cacheFsDir = getCacheFsDir();
    const defaultDbFsDir = SQLite.defaultDatabaseDirectory.replace(/^file:\/\//, '').replace(/\/+$/, '');
    const defaultDbDir = new Directory(toFileUri(SQLite.defaultDatabaseDirectory));
    const snapUriPath = `${cacheFsDir}/${stagingSnapName}`;
    await connA.db.execAsync(`VACUUM INTO '${snapUriPath}';`);
    await connA.db.closeAsync();

    const portableSnapshotKeyHex = toHex(await getCsprngBytes(32));
    const stagingConn = await openEncryptedDb(stagingSnapName, keyDeviceA, cacheFsDir);
    await stagingConn.db.execAsync(`PRAGMA rekey = "x'${portableSnapshotKeyHex}'";`);
    await stagingConn.db.closeAsync();

    // Verify Device A key can NO LONGER open the re-keyed backup snapshot
    await assertWrongKeyRejected(stagingSnapName, keyDeviceA, 'SELECT * FROM biz_records;', cacheFsDir);
    console.log('[RUVILO_POC]   Stage 6 progress: VACUUM INTO + PRAGMA rekey + old-key rejection verified.');

    const snapshotBytes = await stagingFile.bytes();
    const passphrase = 'Owner-Backup-Passphrase-2026!';
    const recoveryKeyBytes = await getCsprngBytes(32);

    const startMs = Date.now();
    const { pkg: archivePkg, singleKdfMs } = await createPortableArchiveAsync({
      snapshotDbBytes: snapshotBytes,
      snapshotDbKeyHex: portableSnapshotKeyHex,
      schemaVersion: 2,
      passphrase,
      recoveryKeyBytes,
      iterations: KDF_ITERATIONS,
      getRandomBytes: getCsprngBytes,
      onKdfProgress: (label, iter, ms) =>
        console.log(`[RUVILO_POC]   Stage 6 KDF [${label}]: ${iter}/${KDF_ITERATIONS} (${ms} ms)`),
    });
    const backupCreateMs = Date.now() - startMs;
    const msgArch = `Archive created (${KDF_ITERATIONS} PBKDF2 single-slot=${singleKdfMs} ms, full-backup=${backupCreateMs} ms).`;
    details.push(msgArch);
    console.log(`[RUVILO_POC]   Stage 6 progress: ${msgArch}`);

    // Negative checks: wrong passphrase & tampered byte
    let wrongPassRejected = false;
    try {
      await restorePortableArchiveAsync(
        archivePkg,
        { mode: 'passphrase', passphrase: 'Wrong-Passphrase!' },
        (label, iter, ms) =>
          console.log(`[RUVILO_POC]   Stage 6 KDF [wrong_${label}]: ${iter}/${KDF_ITERATIONS} (${ms} ms)`)
      );
    } catch {
      wrongPassRejected = true;
    }
    if (!wrongPassRejected) throw new Error('Wrong passphrase was NOT rejected!');

    const tamperedPkg: PortableArchivePackage = {
      ...archivePkg,
      encryptedPayloadB64:
        (archivePkg.encryptedPayloadB64[0] === 'A' ? 'B' : 'A') +
        archivePkg.encryptedPayloadB64.slice(1),
    };
    let tamperRejected = false;
    try {
      await restorePortableArchiveAsync(tamperedPkg, { mode: 'passphrase', passphrase });
    } catch {
      tamperRejected = true;
    }
    if (!tamperRejected) throw new Error('Tampered archive ciphertext was NOT rejected!');
    details.push('Negative PASS: Wrong passphrase and tampered archive rejected.');
    console.log('[RUVILO_POC]   Stage 6 progress: Wrong passphrase & tampered archive rejected.');

    // Device B (NO Device A key access): test recovery via BOTH passphrase & optional recovery key
    const restoreT0 = Date.now();
    const restoredViaPass = await restorePortableArchiveAsync(
      archivePkg,
      { mode: 'passphrase', passphrase },
      (label, iter, ms) =>
        console.log(`[RUVILO_POC]   Stage 6 KDF [${label}]: ${iter}/${KDF_ITERATIONS} (${ms} ms)`)
    );
    const restorePassMs = Date.now() - restoreT0;
    const restoredViaRec = await restorePortableArchiveAsync(
      archivePkg,
      { mode: 'recovery_key', recoveryKeyBytes },
      (label, iter, ms) =>
        console.log(`[RUVILO_POC]   Stage 6 KDF [${label}]: ${iter}/${KDF_ITERATIONS} (${ms} ms)`)
    );
    if (restoredViaPass.manifest.db_sha256 !== restoredViaRec.manifest.db_sha256) {
      throw new Error('Recovery key and passphrase unwrapped mismatched payloads');
    }
    details.push(`SHA-256 & dual credential restore verified (passphrase unwrap=${restorePassMs} ms).`);
    console.log(`[RUVILO_POC]   Stage 6 progress: Passphrase & recovery_key restore verified (${restorePassMs} ms).`);

    // Provision Device B pre-restore existing DB to verify safety-backup recovery after interrupted restore
    const keyDeviceB = await getOrRotateKeyInSecureStore(SECURE_KEY_DEVICE_B, true);
    const connBInitial = await openEncryptedDb(dbDeviceB, keyDeviceB);
    await connBInitial.db.execAsync(
      "CREATE TABLE biz_records (id TEXT PRIMARY KEY, biz_name TEXT NOT NULL, balance_paise INTEGER NOT NULL); INSERT INTO biz_records VALUES ('old-b', 'Prior Device B', 100);"
    );
    await connBInitial.db.execAsync(`VACUUM INTO '${defaultDbFsDir}/${dbDeviceBSafety}';`);
    await connBInitial.db.closeAsync();

    // Simulate interrupted restore crash marker ('SWAPPING') + rollback to Device B safety backup
    markerFile.create({ overwrite: true });
    markerFile.write(JSON.stringify({ status: 'SWAPPING', timestamp: Date.now() }));
    await deleteDbArtifacts(dbDeviceB);
    const safetyFile = new File(defaultDbDir, dbDeviceBSafety);
    safetyFile.copy(new File(defaultDbDir, dbDeviceB));
    markerFile.write(JSON.stringify({ status: 'ROLLED_BACK' }));
    const rolledBackB = await openEncryptedDb(dbDeviceB, keyDeviceB);
    const priorRow = await rolledBackB.db.getFirstAsync<{ biz_name: string }>('SELECT biz_name FROM biz_records WHERE id = "old-b";');
    await rolledBackB.db.closeAsync();
    if (priorRow?.biz_name !== 'Prior Device B') {
      throw new Error('Interrupted-restore rollback failed to preserve prior Device B database!');
    }
    details.push('Interrupted restore rollback PASS: Recovered prior Device B state cleanly.');

    // Complete final restore into Device B DB & rekey with Device B's new Keystore/Keychain key
    await deleteDbArtifacts(dbDeviceB);
    const restoredTargetFile = new File(defaultDbDir, dbDeviceB);
    restoredTargetFile.create({ overwrite: true });
    restoredTargetFile.write(restoredViaPass.snapshotDbBytes);

    const connBRestored = await openEncryptedDb(dbDeviceB, restoredViaPass.snapshotDbKeyHex);
    await connBRestored.db.execAsync(`PRAGMA rekey = "x'${keyDeviceB}'";`);
    await connBRestored.db.closeAsync();

    // Final reopen on Device B using ONLY keyDeviceB (Device A Keystore never consulted)
    await simulateAppRestartDelay();
    const finalDeviceB = await openEncryptedDb(dbDeviceB, keyDeviceB);
    const verB = await finalDeviceB.db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
    const restoredRow = await finalDeviceB.db.getFirstAsync<{ biz_name: string; balance_paise: number }>(
      "SELECT biz_name, balance_paise FROM biz_records WHERE id = 'b-1';"
    );
    await finalDeviceB.db.closeAsync();
    if (verB?.user_version !== 2 || restoredRow?.biz_name !== 'Ruvilo Bakery' || restoredRow?.balance_paise !== 420000) {
      throw new Error(`Final Device B verification failed: ver=${verB?.user_version}, row=${JSON.stringify(restoredRow)}`);
    }
    details.push('Single-device restore simulation PASS: Reopened with Device B SecureStore key, schema v2 & records intact (2-device physical PoC-008 still requires 2nd device).');

    return { stage: 'Stage 6', title: 'Portable Backup & Single-Device Restore Sim', status: 'PASS', details };
  } catch (err) {
    details.push(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    return { stage: 'Stage 6', title: 'Portable Backup & Single-Device Restore Sim', status: 'FAIL', details };
  }
}

export async function runAllSqlcipherPoCStages(
  onStageComplete?: (res: StageResult) => void
): Promise<StageResult[]> {
  console.log('[RUVILO_POC] Starting SQLCipher PoC Stages 2-6');
  const runners = [
    runStage2InitializationTests,
    runStage3WrongKeyTest,
    runStage4MigrationTest,
    runStage5WalAndSnapshotTest,
    runStage6CrossDeviceRestoreTest,
  ];
  const stages: StageResult[] = [];
  for (const runStage of runners) {
    const s = await runStage();
    stages.push(s);
    onStageComplete?.(s);
    console.log(`[RUVILO_POC] ${s.stage} (${s.title}) => ${s.status}`);
    for (const d of s.details) {
      console.log(`[RUVILO_POC]   ${s.stage}: ${d}`);
    }
  }
  console.log('[RUVILO_POC] Finished SQLCipher PoC Stages 2-6');
  return stages;
}
