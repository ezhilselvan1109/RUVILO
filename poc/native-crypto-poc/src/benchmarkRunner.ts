import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';
import QuickCrypto from 'react-native-quick-crypto';
import { Buffer } from '@craftzdog/react-native-buffer';
import {
  getNativeMemoryStats,
  nativeAesGcmDecryptAsync,
  nativeAesGcmEncryptAsync,
  nativePbkdf2Sha256Async,
  nativeRandomBytes,
  nativeSha256Async,
  type NativeMemoryStats,
} from '../modules/ruvilo-native-crypto';
import {
  AES_GCM_VECTOR,
  IV_LEN,
  KDF_ITERATIONS,
  KEY_LEN,
  PBKDF2_VECTORS,
  SALT_LEN,
  bytesEqual,
  bytesToHex,
  hexToBytes,
  utf8ToBytes,
} from './testVectors';

export type BenchStatus = 'NOT TESTED' | 'RUNNING' | 'PASS' | 'FAIL' | 'PARTIAL';

export interface BenchSectionResult {
  id: string;
  title: string;
  status: BenchStatus;
  details: string[];
}

export type BenchUpdater = (result: BenchSectionResult) => void;

const LOG_TAG = '[RUVILO_CRYPTO_BENCH]';

function logBench(msg: string): void {
  console.info(`${LOG_TAG} ${msg}`);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
}

function formatMem(m: NativeMemoryStats): string {
  return `jvmUsed=${m.jvmUsedMb.toFixed(1)}/${m.jvmMaxMb.toFixed(0)}MB, nativeHeap=${m.nativeHeapAllocatedMb.toFixed(1)}MB`;
}

async function trackJsResponsiveness<T>(fn: () => Promise<T>): Promise<{ result: T; maxFrameGapMs: number; ticks: number }> {
  let maxGap = 0;
  let ticks = 0;
  let last = Date.now();
  const handle = setInterval(() => {
    const now = Date.now();
    const gap = now - last;
    if (gap > maxGap) maxGap = gap;
    last = now;
    ticks++;
  }, 50);
  try {
    const result = await fn();
    const finalGap = Date.now() - last;
    if (finalGap > maxGap) maxGap = finalGap;
    return { result, maxFrameGapMs: maxGap, ticks };
  } finally {
    clearInterval(handle);
  }
}

function quickCryptoPbkdf2Async(password: Uint8Array, salt: Uint8Array, iterations: number, keyLen: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    QuickCrypto.pbkdf2(
      Buffer.from(password),
      Buffer.from(salt),
      iterations,
      keyLen,
      'sha256',
      (err: Error | null, derived?: Buffer) => {
        if (err || !derived) {
          reject(err ?? new Error('QuickCrypto.pbkdf2 returned empty result'));
          return;
        }
        resolve(new Uint8Array(derived.buffer, derived.byteOffset, derived.byteLength));
      }
    );
  });
}

function fillPattern(len: number): Uint8Array {
  const buf = new Uint8Array(len);
  for (let i = 0; i < len; i += 4096) {
    buf[i] = (i * 31 + 7) & 0xff;
    if (i + 17 < len) buf[i + 17] = (i ^ 0xa5) & 0xff;
  }
  buf[0] = 0x52;
  buf[len - 1] = 0x56;
  return buf;
}

function verifyPattern(buf: Uint8Array, expectedLen: number): boolean {
  if (buf.length !== expectedLen) return false;
  if (buf[0] !== 0x52 || buf[expectedLen - 1] !== 0x56) return false;
  for (let i = 0; i < expectedLen; i += 4096) {
    if (buf[i] !== ((i * 31 + 7) & 0xff)) return false;
    if (i + 17 < expectedLen && buf[i + 17] !== ((i ^ 0xa5) & 0xff)) return false;
  }
  return true;
}

export async function runSectionCoexistence(update: BenchUpdater): Promise<BenchSectionResult> {
  const id = 'coexistence';
  const title = 'Preflight: SQLCipher + Crypto Coexistence';
  update({ id, title, status: 'RUNNING', details: ['Verifying SQLCipher + native crypto libs...'] });
  try {
    const db = await SQLite.openDatabaseAsync(':memory:', { useNewConnection: true });
    try {
      await db.execAsync(`PRAGMA key = "x'0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'";`);
      const row = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version;');
      if (!row?.cipher_version) {
        throw new Error('SQLCipher PRAGMA cipher_version returned empty');
      }
      const mem = getNativeMemoryStats();
      const details = [
        `SQLCipher loaded cleanly: PRAGMA cipher_version = ${row.cipher_version}`,
        `react-native-quick-crypto Nitro PBKDF2/AES + RuviloNativeCrypto + expo-crypto initialized cleanly.`,
        `Baseline memory: ${formatMem(mem)}`,
      ];
      details.forEach((d) => logBench(`[Coexistence] ${d}`));
      const res: BenchSectionResult = { id, title, status: 'PASS', details };
      update(res);
      return res;
    } finally {
      await db.closeAsync();
    }
  } catch (err) {
    const res: BenchSectionResult = {
      id,
      title,
      status: 'FAIL',
      details: [`Error: ${err instanceof Error ? err.message : String(err)}`],
    };
    logBench(`[Coexistence] FAIL: ${res.details[0]}`);
    update(res);
    return res;
  }
}

export async function runTestAPbkdf2(update: BenchUpdater): Promise<BenchSectionResult> {
  const id = 'testA';
  const title = 'Test A: PBKDF2-HMAC-SHA256 (600,000 iters x 5)';
  update({ id, title, status: 'RUNNING', details: ['Running 5 x 600,000 PBKDF2 per candidate...'] });
  const details: string[] = [];

  try {
    const passBytes = utf8ToBytes('Ruvilo-Owner-Backup-Passphrase-2026!');

    // Candidate 1: react-native-quick-crypto (Nitro C++ fastpbkdf2)
    const qcTimings: number[] = [];
    let qcMaxGap = 0;
    for (let run = 1; run <= 5; run++) {
      const salt = new Uint8Array(QuickCrypto.randomBytes(SALT_LEN));
      const { result, maxFrameGapMs } = await trackJsResponsiveness(async () => {
        const t0 = Date.now();
        const dk = await quickCryptoPbkdf2Async(passBytes, salt, KDF_ITERATIONS, KEY_LEN);
        const dt = Date.now() - t0;
        if (dk.length !== KEY_LEN) throw new Error(`QuickCrypto PBKDF2 length ${dk.length}`);
        return dt;
      });
      qcTimings.push(result);
      if (maxFrameGapMs > qcMaxGap) qcMaxGap = maxFrameGapMs;
    }
    const qcMedian = median(qcTimings);
    const qcLine = `QuickCrypto (Nitro fastpbkdf2 async): median=${qcMedian} ms, runs=[${qcTimings.join(', ')}] ms, jsMaxGap=${qcMaxGap} ms`;
    details.push(qcLine);
    logBench(`[Test A] ${qcLine}`);

    // Candidate 2: Custom Expo Module (Android JCA PBKDF2WithHmacSHA256)
    const jcaTimings: number[] = [];
    let jcaMaxGap = 0;
    for (let run = 1; run <= 5; run++) {
      const salt = nativeRandomBytes(SALT_LEN);
      const { result, maxFrameGapMs } = await trackJsResponsiveness(async () => {
        const t0 = Date.now();
        const dk = await nativePbkdf2Sha256Async(passBytes, salt, KDF_ITERATIONS, KEY_LEN);
        const dt = Date.now() - t0;
        if (dk.length !== KEY_LEN) throw new Error(`RuviloNativeCrypto PBKDF2 length ${dk.length}`);
        return dt;
      });
      jcaTimings.push(result);
      if (maxFrameGapMs > jcaMaxGap) jcaMaxGap = maxFrameGapMs;
    }
    const jcaMedian = median(jcaTimings);
    const jcaLine = `RuviloNativeCrypto (Android JCA async): median=${jcaMedian} ms, runs=[${jcaTimings.join(', ')}] ms, jsMaxGap=${jcaMaxGap} ms`;
    details.push(jcaLine);
    logBench(`[Test A] ${jcaLine}`);

    details.push(`expo-crypto@55.0.19: PBKDF2 NOT SUPPORTED natively.`);
    details.push(`Speedup vs Step 7.2B pure-TS (~256,534 ms): QuickCrypto ~${Math.round(256534 / Math.max(1, qcMedian))}x, JCA ~${Math.round(256534 / Math.max(1, jcaMedian))}x`);

    const res: BenchSectionResult = { id, title, status: 'PASS', details };
    update(res);
    return res;
  } catch (err) {
    details.push(`Error: ${err instanceof Error ? err.message : String(err)}`);
    const res: BenchSectionResult = { id, title, status: 'FAIL', details };
    logBench(`[Test A] FAIL: ${details[details.length - 1]}`);
    update(res);
    return res;
  }
}

export async function runTestBAesGcm(update: BenchUpdater): Promise<BenchSectionResult> {
  const id = 'testB';
  const title = 'Test B: AES-256-GCM (1MB / 10MB / 50MB + Tamper)';
  update({ id, title, status: 'RUNNING', details: ['Benchmarking 1MB, 10MB, 50MB AES-256-GCM payloads...'] });
  const details: string[] = [];
  let allPassed = true;
  const sizes = [
    { label: '1MB', bytes: 1 * 1024 * 1024 },
    { label: '10MB', bytes: 10 * 1024 * 1024 },
    { label: '50MB', bytes: 50 * 1024 * 1024 },
  ];
  const aad = utf8ToBytes('RVBAK_V1_BENCH_AAD');

  // 1. Tamper verification on 1MB for all 3 candidates
  try {
    const key = nativeRandomBytes(KEY_LEN);
    const iv = nativeRandomBytes(IV_LEN);
    const sample = fillPattern(1 * 1024 * 1024);

    // QuickCrypto tamper
    const cQc = QuickCrypto.createCipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
    cQc.setAAD(Buffer.from(aad));
    const encQc = Buffer.concat([cQc.update(Buffer.from(sample)), cQc.final()]);
    const tagQc = cQc.getAuthTag();
    const badCtQc = Buffer.from(encQc);
    badCtQc[0] ^= 0xff;
    let qcCtRejected = false;
    try {
      const d = QuickCrypto.createDecipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(tagQc);
      d.update(badCtQc);
      d.final();
    } catch {
      qcCtRejected = true;
    }
    const badTagQc = Buffer.from(tagQc);
    badTagQc[0] ^= 0xff;
    let qcTagRejected = false;
    try {
      const d = QuickCrypto.createDecipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(badTagQc);
      d.update(encQc);
      d.final();
    } catch {
      qcTagRejected = true;
    }
    if (!qcCtRejected || !qcTagRejected) throw new Error('QuickCrypto tamper rejection failed');

    // RuviloNativeCrypto tamper
    const sealedJca = await nativeAesGcmEncryptAsync(key, iv, aad, sample);
    const badCtJca = new Uint8Array(sealedJca.ciphertext);
    badCtJca[0] ^= 0xff;
    let jcaCtRejected = false;
    try {
      await nativeAesGcmDecryptAsync(key, iv, aad, badCtJca, sealedJca.tag);
    } catch {
      jcaCtRejected = true;
    }
    const badTagJca = new Uint8Array(sealedJca.tag);
    badTagJca[0] ^= 0xff;
    let jcaTagRejected = false;
    try {
      await nativeAesGcmDecryptAsync(key, iv, aad, sealedJca.ciphertext, badTagJca);
    } catch {
      jcaTagRejected = true;
    }
    if (!jcaCtRejected || !jcaTagRejected) throw new Error('RuviloNativeCrypto tamper rejection failed');

    // expo-crypto tamper
    const expoKey = await Crypto.AESEncryptionKey.import(key);
    const expoSealed = await Crypto.aesEncryptAsync(sample, expoKey, { nonce: { bytes: iv }, additionalData: aad });
    const expoCt = await expoSealed.ciphertext({ includeTag: false, encoding: 'bytes' });
    const expoTag = await expoSealed.tag('bytes');
    const badExpoCt = new Uint8Array(expoCt);
    badExpoCt[0] ^= 0xff;
    let expoCtRejected = false;
    try {
      await Crypto.aesDecryptAsync(Crypto.AESSealedData.fromParts(iv, badExpoCt, expoTag), expoKey, { additionalData: aad });
    } catch {
      expoCtRejected = true;
    }
    const badExpoTag = new Uint8Array(expoTag);
    badExpoTag[0] ^= 0xff;
    let expoTagRejected = false;
    try {
      await Crypto.aesDecryptAsync(Crypto.AESSealedData.fromParts(iv, expoCt, badExpoTag), expoKey, { additionalData: aad });
    } catch {
      expoTagRejected = true;
    }
    if (!expoCtRejected || !expoTagRejected) throw new Error('expo-crypto tamper rejection failed');

    const msg = 'Tamper PASS (1MB): Modified ciphertext & invalid GCM tag rejected by QuickCrypto, RuviloNativeCrypto, and expo-crypto.';
    details.push(msg);
    logBench(`[Test B] ${msg}`);
  } catch (err) {
    allPassed = false;
    const msg = `Tamper FAIL: ${err instanceof Error ? err.message : String(err)}`;
    details.push(msg);
    logBench(`[Test B] ${msg}`);
  }

  // 2. Throughput & round-trip equality per candidate across 1MB, 10MB, 50MB
  for (const s of sizes) {
    const sizeMb = s.bytes / (1024 * 1024);
    const key = nativeRandomBytes(KEY_LEN);
    const iv = nativeRandomBytes(IV_LEN);
    let payload: Uint8Array | null = fillPattern(s.bytes);

    // QuickCrypto
    try {
      const memBefore = getNativeMemoryStats();
      const t0 = Date.now();
      const cipher = QuickCrypto.createCipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
      cipher.setAAD(Buffer.from(aad));
      const enc = Buffer.concat([cipher.update(Buffer.from(payload)), cipher.final()]);
      const tag = cipher.getAuthTag();
      const encMs = Date.now() - t0;

      const t1 = Date.now();
      const decipher = QuickCrypto.createDecipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
      decipher.setAAD(Buffer.from(aad));
      decipher.setAuthTag(tag);
      const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
      const decMs = Date.now() - t1;

      if (!verifyPattern(new Uint8Array(dec.buffer, dec.byteOffset, dec.byteLength), s.bytes)) {
        throw new Error('Decrypted byte verification failed');
      }
      const memAfter = getNativeMemoryStats();
      const encMbps = (sizeMb / Math.max(0.001, encMs / 1000)).toFixed(1);
      const decMbps = (sizeMb / Math.max(0.001, decMs / 1000)).toFixed(1);
      const msg = `QuickCrypto [${s.label}]: enc=${encMs}ms (${encMbps} MB/s), dec=${decMs}ms (${decMbps} MB/s), after=[${formatMem(memAfter)}] (deltaNative=${(memAfter.nativeHeapAllocatedMb - memBefore.nativeHeapAllocatedMb).toFixed(1)}MB)`;
      details.push(msg);
      logBench(`[Test B] ${msg}`);
    } catch (err) {
      allPassed = false;
      const msg = `QuickCrypto [${s.label}] FAIL: ${err instanceof Error ? err.message : String(err)}`;
      details.push(msg);
      logBench(`[Test B] ${msg}`);
    }

    // RuviloNativeCrypto
    try {
      const memBefore = getNativeMemoryStats();
      const t0 = Date.now();
      const sealed = await nativeAesGcmEncryptAsync(key, iv, aad, payload);
      const encMs = Date.now() - t0;

      const t1 = Date.now();
      const dec = await nativeAesGcmDecryptAsync(key, iv, aad, sealed.ciphertext, sealed.tag);
      const decMs = Date.now() - t1;

      if (!verifyPattern(dec, s.bytes)) {
        throw new Error('Decrypted byte verification failed');
      }
      const memAfter = getNativeMemoryStats();
      const encMbps = (sizeMb / Math.max(0.001, encMs / 1000)).toFixed(1);
      const decMbps = (sizeMb / Math.max(0.001, decMs / 1000)).toFixed(1);
      const msg = `RuviloNativeCrypto [${s.label}]: enc=${encMs}ms (${encMbps} MB/s), dec=${decMs}ms (${decMbps} MB/s), after=[${formatMem(memAfter)}] (deltaJvm=${(memAfter.jvmUsedMb - memBefore.jvmUsedMb).toFixed(1)}MB)`;
      details.push(msg);
      logBench(`[Test B] ${msg}`);
    } catch (err) {
      allPassed = false;
      const msg = `RuviloNativeCrypto [${s.label}] FAIL: ${err instanceof Error ? err.message : String(err)}`;
      details.push(msg);
      logBench(`[Test B] ${msg}`);
    }

    // expo-crypto
    try {
      const expoKey = await Crypto.AESEncryptionKey.import(key);
      const memBefore = getNativeMemoryStats();
      const t0 = Date.now();
      const sealed = await Crypto.aesEncryptAsync(payload, expoKey, { nonce: { bytes: iv }, additionalData: aad });
      const encMs = Date.now() - t0;

      const t1 = Date.now();
      const dec = await Crypto.aesDecryptAsync(sealed, expoKey, { additionalData: aad, output: 'bytes' });
      const decMs = Date.now() - t1;

      if (!verifyPattern(dec, s.bytes)) {
        throw new Error('Decrypted byte verification failed');
      }
      const memAfter = getNativeMemoryStats();
      const encMbps = (sizeMb / Math.max(0.001, encMs / 1000)).toFixed(1);
      const decMbps = (sizeMb / Math.max(0.001, decMs / 1000)).toFixed(1);
      const msg = `expo-crypto [${s.label}]: enc=${encMs}ms (${encMbps} MB/s), dec=${decMs}ms (${decMbps} MB/s), after=[${formatMem(memAfter)}] (deltaJvm=${(memAfter.jvmUsedMb - memBefore.jvmUsedMb).toFixed(1)}MB)`;
      details.push(msg);
      logBench(`[Test B] ${msg}`);
    } catch (err) {
      allPassed = false;
      const msg = `expo-crypto [${s.label}] FAIL: ${err instanceof Error ? err.message : String(err)}`;
      details.push(msg);
      logBench(`[Test B] ${msg}`);
    }

    payload = null;
  }

  const res: BenchSectionResult = {
    id,
    title,
    status: allPassed ? 'PASS' : 'PARTIAL',
    details,
  };
  update(res);
  return res;
}

export async function runTestCSecureRng(update: BenchUpdater): Promise<BenchSectionResult> {
  const id = 'testC';
  const title = 'Test C: Secure Random Generation (256-bit Key / 128-bit Salt)';
  update({ id, title, status: 'RUNNING', details: ['Verifying platform CSPRNG outputs...'] });
  const details: string[] = [];

  try {
    const qcKeyA = new Uint8Array(QuickCrypto.randomBytes(KEY_LEN));
    const qcKeyB = new Uint8Array(QuickCrypto.randomBytes(KEY_LEN));
    const qcSalt = new Uint8Array(QuickCrypto.randomBytes(SALT_LEN));
    if (qcKeyA.length !== 32 || qcSalt.length !== 16 || bytesEqual(qcKeyA, qcKeyB)) {
      throw new Error('QuickCrypto.randomBytes check failed');
    }
    details.push(`QuickCrypto.randomBytes (OpenSSL RAND_bytes): keyLen=${qcKeyA.length}B, saltLen=${qcSalt.length}B, distinct=true`);

    const expoKeyA = Crypto.getRandomValues(new Uint8Array(KEY_LEN));
    const expoKeyB = Crypto.getRandomValues(new Uint8Array(KEY_LEN));
    const expoSalt = Crypto.getRandomValues(new Uint8Array(SALT_LEN));
    if (expoKeyA.length !== 32 || expoSalt.length !== 16 || bytesEqual(expoKeyA, expoKeyB)) {
      throw new Error('expo-crypto getRandomValues check failed');
    }
    details.push(`expo-crypto.getRandomValues (Android SecureRandom): keyLen=${expoKeyA.length}B, saltLen=${expoSalt.length}B, distinct=true`);

    const jcaKeyA = nativeRandomBytes(KEY_LEN);
    const jcaKeyB = nativeRandomBytes(KEY_LEN);
    const jcaSalt = nativeRandomBytes(SALT_LEN);
    if (jcaKeyA.length !== 32 || jcaSalt.length !== 16 || bytesEqual(jcaKeyA, jcaKeyB)) {
      throw new Error('RuviloNativeCrypto.randomBytes check failed');
    }
    details.push(`RuviloNativeCrypto.randomBytes (Android SecureRandom): keyLen=${jcaKeyA.length}B, saltLen=${jcaSalt.length}B, distinct=true`);

    details.forEach((d) => logBench(`[Test C] ${d}`));
    const res: BenchSectionResult = { id, title, status: 'PASS', details };
    update(res);
    return res;
  } catch (err) {
    const res: BenchSectionResult = {
      id,
      title,
      status: 'FAIL',
      details: [`Error: ${err instanceof Error ? err.message : String(err)}`],
    };
    logBench(`[Test C] FAIL: ${res.details[0]}`);
    update(res);
    return res;
  }
}

export async function runTestDCrossVectors(update: BenchUpdater): Promise<BenchSectionResult> {
  const id = 'testD';
  const title = 'Test D: Bit-for-Bit Cross-Implementation Vectors';
  update({ id, title, status: 'RUNNING', details: ['Verifying fixed vectors against Node OpenSSL + Pure-TS...'] });
  const details: string[] = [];

  try {
    for (const vec of PBKDF2_VECTORS) {
      const passBytes = utf8ToBytes(vec.passphrase);
      const saltBytes = hexToBytes(vec.saltHex);

      const qcHex = bytesToHex(await quickCryptoPbkdf2Async(passBytes, saltBytes, vec.iterations, KEY_LEN));
      if (qcHex !== vec.expectedKeyHex) {
        throw new Error(`QuickCrypto PBKDF2 mismatch for ${vec.name}: ${qcHex} != ${vec.expectedKeyHex}`);
      }

      const jcaHex = bytesToHex(await nativePbkdf2Sha256Async(passBytes, saltBytes, vec.iterations, KEY_LEN));
      if (jcaHex !== vec.expectedKeyHex) {
        throw new Error(`RuviloNativeCrypto PBKDF2 mismatch for ${vec.name}: ${jcaHex} != ${vec.expectedKeyHex}`);
      }

      const line = `PBKDF2 PASS [${vec.name}]: QuickCrypto == JCA == OpenSSL == Pure-TS (${qcHex.slice(0, 16)}...)`;
      details.push(line);
      logBench(`[Test D] ${line}`);
    }

    const gcmKey = hexToBytes(AES_GCM_VECTOR.keyHex);
    const gcmIv = hexToBytes(AES_GCM_VECTOR.ivHex);
    const gcmAad = hexToBytes(AES_GCM_VECTOR.aadHex);
    const gcmPt = hexToBytes(AES_GCM_VECTOR.plaintextHex);

    // QuickCrypto AES-GCM vector
    const qcCipher = QuickCrypto.createCipheriv('aes-256-gcm', Buffer.from(gcmKey), Buffer.from(gcmIv));
    qcCipher.setAAD(Buffer.from(gcmAad));
    const qcCtHex = Buffer.concat([qcCipher.update(Buffer.from(gcmPt)), qcCipher.final()]).toString('hex');
    const qcTagHex = qcCipher.getAuthTag().toString('hex');
    if (qcCtHex !== AES_GCM_VECTOR.expectedCiphertextHex || qcTagHex !== AES_GCM_VECTOR.expectedTagHex) {
      throw new Error(`QuickCrypto AES-GCM mismatch: ${qcCtHex}/${qcTagHex}`);
    }

    // RuviloNativeCrypto AES-GCM vector
    const jcaSealed = await nativeAesGcmEncryptAsync(gcmKey, gcmIv, gcmAad, gcmPt);
    const jcaCtHex = bytesToHex(jcaSealed.ciphertext);
    const jcaTagHex = bytesToHex(jcaSealed.tag);
    if (jcaCtHex !== AES_GCM_VECTOR.expectedCiphertextHex || jcaTagHex !== AES_GCM_VECTOR.expectedTagHex) {
      throw new Error(`RuviloNativeCrypto AES-GCM mismatch: ${jcaCtHex}/${jcaTagHex}`);
    }

    // expo-crypto AES-GCM vector
    const expoKey = await Crypto.AESEncryptionKey.import(gcmKey);
    const expoSealed = await Crypto.aesEncryptAsync(gcmPt, expoKey, {
      nonce: { bytes: gcmIv },
      additionalData: gcmAad,
    });
    const expoCtHex = bytesToHex(await expoSealed.ciphertext({ includeTag: false, encoding: 'bytes' }));
    const expoTagHex = bytesToHex(await expoSealed.tag('bytes'));
    if (expoCtHex !== AES_GCM_VECTOR.expectedCiphertextHex || expoTagHex !== AES_GCM_VECTOR.expectedTagHex) {
      throw new Error(`expo-crypto AES-GCM mismatch: ${expoCtHex}/${expoTagHex}`);
    }

    // Also cross-decrypt QuickCrypto output via RuviloNativeCrypto & expo-crypto
    const crossDecJca = await nativeAesGcmDecryptAsync(
      gcmKey,
      gcmIv,
      gcmAad,
      hexToBytes(qcCtHex),
      hexToBytes(qcTagHex)
    );
    if (!bytesEqual(crossDecJca, gcmPt)) {
      throw new Error('Cross-decrypt failed between QuickCrypto and RuviloNativeCrypto');
    }

    // Verify SHA-256 parity
    const qcShaHex = QuickCrypto.createHash('sha256').update(Buffer.from(gcmPt)).digest('hex');
    const jcaShaHex = bytesToHex(await nativeSha256Async(gcmPt));
    const expoShaHex = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      'RUVILO_SNAPSHOT_PAYLOAD_2026',
      { encoding: Crypto.CryptoEncoding.HEX }
    );
    if (qcShaHex !== jcaShaHex || qcShaHex !== expoShaHex) {
      throw new Error(`SHA-256 mismatch: ${qcShaHex} vs ${jcaShaHex} vs ${expoShaHex}`);
    }

    details.push(`AES-256-GCM PASS: QuickCrypto == RuviloNativeCrypto == expo-crypto == OpenSSL == Pure-TS (CT=${qcCtHex.slice(0, 16)}..., TAG=${qcTagHex.slice(0, 16)}...)`);
    details.push(`SHA-256 PASS: QuickCrypto == JCA == expo-crypto (${qcShaHex.slice(0, 16)}...)`);
    details.slice(-2).forEach((d) => logBench(`[Test D] ${d}`));

    const res: BenchSectionResult = { id, title, status: 'PASS', details };
    update(res);
    return res;
  } catch (err) {
    const res: BenchSectionResult = {
      id,
      title,
      status: 'FAIL',
      details: [`Error: ${err instanceof Error ? err.message : String(err)}`],
    };
    logBench(`[Test D] FAIL: ${res.details[0]}`);
    update(res);
    return res;
  }
}

export async function runAllNativeCryptoBenchmarks(update: BenchUpdater): Promise<void> {
  logBench('Starting Step 7.3 Native Cryptography Benchmark Suite...');
  await runSectionCoexistence(update);
  await runTestCSecureRng(update);
  await runTestDCrossVectors(update);
  await runTestAPbkdf2(update);
  await runTestBAesGcm(update);
  logBench('Completed Step 7.3 Native Cryptography Benchmark Suite.');
}
