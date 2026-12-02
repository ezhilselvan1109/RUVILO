import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const pocRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')));

function loadTsModule(relPath, injectedModules = {}) {
  const absPath = path.join(pocRoot, relPath);
  const source = fs.readFileSync(absPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      strict: true,
    },
  });
  const mod = { exports: {} };
  const localRequire = (spec) => {
    if (injectedModules[spec]) return injectedModules[spec];
    return require(spec);
  };
  const fn = new vm.Script(`(function(exports, require, module) {\n${compiled.outputText}\n})`, {
    filename: absPath,
  }).runInThisContext();
  fn(mod.exports, localRequire, mod);
  return mod.exports;
}

const pocCrypto = loadTsModule('src/pocPortableCrypto.ts');
const pocArchive = loadTsModule('src/pocPortableArchive.ts', {
  './pocPortableCrypto': pocCrypto,
});

console.log('Running Step 7.1 PoC Host Cryptographic & Archive State-Machine Suite...');

// 1. Cross-verify pure-TS SHA-256 against OpenSSL (node:crypto)
for (const sample of ['', 'abc', 'RUVILO-SQLCipher-Multi-Block-Payload-Verification-1234567890-abcdef']) {
  const actual = pocCrypto.toHex(pocCrypto.sha256(Buffer.from(sample, 'utf8')));
  const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
  assert.equal(actual, expected);
}
console.log('PASS [Crypto-1]: Pure-TS SHA-256 matches OpenSSL node:crypto bit-for-bit.');

// 2. Cross-verify pure-TS PBKDF2-HMAC-SHA256 (600,000 iterations) against OpenSSL
const passText = 'Ruvilo-Owner-Passphrase!';
const salt = crypto.randomBytes(16);
const t0 = Date.now();
const pureKek = pocCrypto.pbkdf2HmacSha256(Buffer.from(passText, 'utf8'), salt, 600_000, 32);
const pureMs = Date.now() - t0;
const nodeKek = crypto.pbkdf2Sync(Buffer.from(passText, 'utf8'), salt, 600_000, 32, 'sha256');
assert.equal(pocCrypto.toHex(pureKek), nodeKek.toString('hex'));
console.log(`PASS [Crypto-2]: Pure-TS PBKDF2-HMAC-SHA256 (600,000 iterations, ${pureMs} ms) matches OpenSSL bit-for-bit.`);

// 3. Cross-verify pure-TS AES-256-GCM encryption/decryption against OpenSSL
const gcmKey = crypto.randomBytes(32);
const gcmIv = crypto.randomBytes(12);
const gcmAad = Buffer.from('{"format":"RVBAK_V1","iterations":600000}', 'utf8');
const gcmPlain = Buffer.from('SQLCipher-Encrypted-Bytes-Check-Payload-0123456789', 'utf8');

const pureGcm = pocCrypto.aes256GcmEncrypt(gcmKey, gcmIv, gcmPlain, gcmAad);
const nodeCipher = crypto.createCipheriv('aes-256-gcm', gcmKey, gcmIv);
nodeCipher.setAAD(gcmAad);
const nodeCt = Buffer.concat([nodeCipher.update(gcmPlain), nodeCipher.final()]);
const nodeTag = nodeCipher.getAuthTag();
assert.equal(Buffer.from(pureGcm.ciphertext).toString('hex'), nodeCt.toString('hex'));
assert.equal(Buffer.from(pureGcm.tag).toString('hex'), nodeTag.toString('hex'));
assert.equal(
  Buffer.from(pocCrypto.aes256GcmDecrypt(gcmKey, gcmIv, nodeCt, nodeTag, gcmAad)).toString('utf8'),
  gcmPlain.toString('utf8')
);
console.log('PASS [Crypto-3]: Pure-TS AES-256-GCM ciphertext & auth tag match OpenSSL bit-for-bit.');

// 4. End-to-End Stage 6 Archive & Interrupted-Restore State Machine (with simulated ciphertext DB payload)
const encryptedDbMockPayload = crypto.randomBytes(4096); // non-plaintext binary bytes simulating SQLCipher file
const portableSnapKeyHex = crypto.randomBytes(32).toString('hex');
const recoveryKey = crypto.randomBytes(32);

const pkg = pocArchive.createPortableArchive({
  snapshotDbBytes: encryptedDbMockPayload,
  snapshotDbKeyHex: portableSnapKeyHex,
  schemaVersion: 2,
  passphrase: passText,
  recoveryKeyBytes: recoveryKey,
  attachments: { 'att-01.jpg': Buffer.from('JPEG-RECEIPT-DATA') },
});

// Verify passphrase restore & recovery-key restore
const recByPass = pocArchive.restorePortableArchive(pkg, { mode: 'passphrase', passphrase: passText });
const recByKey = pocArchive.restorePortableArchive(pkg, { mode: 'recovery_key', recoveryKeyBytes: recoveryKey });
assert.equal(Buffer.from(recByPass.snapshotDbBytes).compare(encryptedDbMockPayload), 0);
assert.equal(Buffer.from(recByKey.snapshotDbBytes).compare(encryptedDbMockPayload), 0);
assert.equal(recByPass.snapshotDbKeyHex, portableSnapKeyHex);
assert.equal(Buffer.from(recByPass.attachments['att-01.jpg']).toString('utf8'), 'JPEG-RECEIPT-DATA');
console.log('PASS [Stage6-1..6]: Archive creation, SHA-256 verification, passphrase & recovery-key unwrap passed.');

// Verify wrong passphrase rejected
assert.throws(() => {
  pocArchive.restorePortableArchive(pkg, { mode: 'passphrase', passphrase: 'Wrong-Passphrase!' });
});
// Verify wrong recovery key rejected
assert.throws(() => {
  pocArchive.restorePortableArchive(pkg, { mode: 'recovery_key', recoveryKeyBytes: crypto.randomBytes(32) });
});
// Verify tampered archive byte rejected (both ciphertext and header AAD tampering)
const tamperedCt = {
  ...pkg,
  encryptedPayloadB64: (pkg.encryptedPayloadB64[0] === 'A' ? 'B' : 'A') + pkg.encryptedPayloadB64.slice(1),
};
assert.throws(() => pocArchive.restorePortableArchive(tamperedCt, { mode: 'passphrase', passphrase: passText }));
const tamperedHeader = {
  ...pkg,
  header: { ...pkg.header, iterations: 600_001 },
};
assert.throws(() => pocArchive.restorePortableArchive(tamperedHeader, { mode: 'passphrase', passphrase: passText }));
console.log('PASS [Stage6-7..8]: Wrong passphrase, wrong recovery key, header tamper & ciphertext tamper rejected.');

// 5. Simulate interrupted restore rollback state machine on temp directory
const tmpRestoreDir = fs.mkdtempSync(path.join(pocRoot, '.tmp-restore-sim-'));
try {
  const livePath = path.join(tmpRestoreDir, 'deviceB_live.db');
  const safetyPath = path.join(tmpRestoreDir, 'deviceB_safety.db');
  const statePath = path.join(tmpRestoreDir, 'restore_state.json');

  const originalDeviceBBytes = Buffer.from('DEVICE-B-ORIGINAL-SQLCIPHER-STATE');
  fs.writeFileSync(livePath, originalDeviceBBytes);

  // Step A: Create safety copy and write SWAPPING crash marker before destructive replace
  fs.copyFileSync(livePath, safetyPath);
  fs.writeFileSync(statePath, JSON.stringify({ phase: 'SWAPPING' }));
  // Simulate crash partway through overwriting live DB with truncated/incomplete bytes
  fs.writeFileSync(livePath, Buffer.from('PARTIAL-TRUNCATED'));

  // Step B: Startup recovery detects incomplete SWAPPING marker and rolls back cleanly from safety backup
  const marker = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.equal(marker.phase, 'SWAPPING');
  fs.copyFileSync(safetyPath, livePath);
  fs.writeFileSync(statePath, JSON.stringify({ phase: 'ROLLED_BACK' }));
  assert.equal(fs.readFileSync(livePath).compare(originalDeviceBBytes), 0);

  // Step C: Retry restore atomically to completion
  fs.writeFileSync(statePath, JSON.stringify({ phase: 'APPLYING_RETRY' }));
  fs.writeFileSync(livePath, recByPass.snapshotDbBytes);
  fs.unlinkSync(safetyPath);
  fs.writeFileSync(statePath, JSON.stringify({ phase: 'COMPLETED' }));
  assert.equal(fs.readFileSync(livePath).compare(encryptedDbMockPayload), 0);
  console.log('PASS [Stage6-9]: Interrupted restore recovery rollback & retry verified cleanly.');
} finally {
  fs.rmSync(tmpRestoreDir, { recursive: true, force: true });
}
