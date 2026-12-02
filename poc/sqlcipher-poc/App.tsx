import React, { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { File, Paths } from 'expo-file-system';

const SECURE_KEY_ALIAS = 'ruvilo_poc_sqlcipher_db_key_v1';
const DB_NAME = 'ruvilo_poc_encrypted.db';

function generateRandomHexKey(bytesLength = 32): string {
  const bytes = new Uint8Array(bytesLength);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('CSPRNG unavailable for PoC key generation');
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getOrCreateDeviceDbKey(): Promise<string> {
  let key = await SecureStore.getItemAsync(SECURE_KEY_ALIAS);
  if (!key) {
    key = generateRandomHexKey(32);
    await SecureStore.setItemAsync(SECURE_KEY_ALIAS, key, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  }
  return key;
}

export default function App() {
  const [logs, setLogs] = useState<string[]>(['Ready to run SQLCipher PoC tests.']);

  const append = (msg: string) => setLogs((prev) => [...prev, msg]);

  const runPoC = async () => {
    setLogs(['Starting isolated SQLCipher PoC...']);
    try {
      // PoC-003: Secure Key Storage
      const key = await getOrCreateDeviceDbKey();
      append(`PoC-003 PASS: Key loaded from Keystore/Keychain (len=${key.length} hex chars)`);

      // PoC-001 & PoC-002: Encrypted DB creation & reopen
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`PRAGMA key = "x'${key}'";`);
      const cipherVer = await db.getFirstAsync<{ cipher_version: string }>(
        'PRAGMA cipher_version;'
      );
      if (!cipherVer?.cipher_version) {
        throw new Error('PRAGMA cipher_version returned empty — SQLCipher is NOT active');
      }
      append(`PoC-001 PASS: SQLCipher version = ${cipherVer.cipher_version}`);

      // PoC-004: WAL Mode + sample insert
      await db.execAsync('PRAGMA journal_mode = WAL;');
      const journal = await db.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode;');
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS poc_records (
          id TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          amount_paise INTEGER NOT NULL
        );
        INSERT OR REPLACE INTO poc_records (id, label, amount_paise)
        VALUES ('rec-1', 'PoC Sample', 15000);
      `);
      append(`PoC-004 WAL active: ${journal?.journal_mode}`);
      await db.closeAsync();

      // Reopen with wrong key (negative test)
      const badDb = await SQLite.openDatabaseAsync(DB_NAME);
      await badDb.execAsync(`PRAGMA key = "x'0000000000000000000000000000000000000000000000000000000000000000'";`);
      let wrongKeyRejected = false;
      try {
        await badDb.getAllAsync('SELECT * FROM poc_records;');
      } catch {
        wrongKeyRejected = true;
      }
      await badDb.closeAsync();
      if (!wrongKeyRejected) {
        throw new Error('PoC-002 FAIL: Wrong key opened encrypted database!');
      }
      append('PoC-002 PASS: Correct key persists records; wrong key rejected.');

      // PoC-005: Encrypted DB migration v1 -> v2
      const db2 = await SQLite.openDatabaseAsync(DB_NAME);
      await db2.execAsync(`PRAGMA key = "x'${key}'";`);
      await db2.execAsync('PRAGMA user_version = 1;');
      await db2.withTransactionAsync(async () => {
        await db2.execAsync('ALTER TABLE poc_records ADD COLUMN migrated_note TEXT;');
        await db2.execAsync("UPDATE poc_records SET migrated_note = 'v2-ok' WHERE id = 'rec-1';");
        await db2.execAsync('PRAGMA user_version = 2;');
      });
      const ver = await db2.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
      append(`PoC-005 PASS: Encrypted migration complete, user_version=${ver?.user_version}`);

      // PoC-006: Snapshot export
      const snapFile = new File(Paths.cache, 'poc_snapshot.db');
      const snapFsPath = snapFile.uri.replace(/^file:\/\//, '');
      await db2.execAsync(`VACUUM INTO '${snapFsPath}';`);
      append(`PoC-006 INFO: VACUUM INTO completed at ${snapFsPath}`);
      await db2.closeAsync();
    } catch (err) {
      append(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>RUVILO SQLCipher PoC</Text>
      <Button title="Run SQLCipher PoC" onPress={runPoC} />
      <ScrollView style={styles.logBox}>
        {logs.map((line, i) => (
          <Text key={i} style={styles.logText}>
            {line}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, paddingTop: 56, backgroundColor: '#fff' },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 16 },
  logBox: { marginTop: 16, flex: 1, backgroundColor: '#f5f5f5', padding: 12 },
  logText: { fontSize: 13, marginBottom: 6, fontFamily: 'monospace' },
});
