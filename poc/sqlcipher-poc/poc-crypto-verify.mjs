import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

// Isolated PoC-007 & PoC-008 Cryptographic Envelope Verification
// Validates ADR-011: PBKDF2-HMAC-SHA256 (600,000 iterations) + AES-256-GCM + SHA-256 manifest
// + dual key slots (Recovery Passphrase + Optional Portable Recovery Key) + negative tamper checks.

const KDF_ITERATIONS = 600_000;
const KEY_LEN = 32;

function deriveKek(credentialBytes, salt) {
  return crypto.pbkdf2Sync(credentialBytes, salt, KDF_ITERATIONS, KEY_LEN, 'sha256');
}

function wrapDek(dek, kek) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', kek, iv);
  const ciphertext = Buffer.concat([cipher.update(dek), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    ciphertext: ciphertext.toString('hex'),
    tag: tag.toString('hex'),
  };
}

function unwrapDek(slot, kek) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', kek, Buffer.from(slot.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(slot.tag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(slot.ciphertext, 'hex')),
    decipher.final(),
  ]);
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

console.log('Running PoC-007 & PoC-008 cryptographic envelope verification...');

// Simulate Device A snapshot payload + manifest
const fakeSnapshotDb = Buffer.from('SQLite-Snapshot-Payload-DeviceA-V2', 'utf8');
const fakeAttachment = Buffer.from('Receipt-JPEG-Bytes-12345', 'utf8');
const manifest = {
  format_version: 1,
  schema_version: 2,
  created_at_utc: '2026-12-02T14:00:00.000Z',
  db_sha256: sha256Hex(fakeSnapshotDb),
  attachments_sha256: { 'att-1.jpg': sha256Hex(fakeAttachment) },
};
const bundleJson = Buffer.from(
  JSON.stringify({
    manifest,
    dbBase64: fakeSnapshotDb.toString('base64'),
    attachments: { 'att-1.jpg': fakeAttachment.toString('base64') },
  }),
  'utf8'
);
const compressedBundle = zlib.gzipSync(bundleJson);

// Device A encrypts with random DEK, wrapped by portable passphrase + optional recovery key
const dek = crypto.randomBytes(KEY_LEN);
const passphrase = 'Ruvilo-Owner-Strong-Passphrase!';
const recoveryKey = crypto.randomBytes(KEY_LEN);
const saltPass = crypto.randomBytes(16);
const saltRec = crypto.randomBytes(16);

const header = {
  format: 'RVBAK_V1',
  kdf_alg: 'pbkdf2-sha256',
  iterations: KDF_ITERATIONS,
  key_slots: [
    { type: 'passphrase', salt: saltPass.toString('hex'), ...wrapDek(dek, deriveKek(Buffer.from(passphrase, 'utf8'), saltPass)) },
    { type: 'recovery_key', salt: saltRec.toString('hex'), ...wrapDek(dek, deriveKek(recoveryKey, saltRec)) },
  ],
};

const payloadIv = crypto.randomBytes(12);
const aad = Buffer.from(JSON.stringify(header), 'utf8');
const enc = crypto.createCipheriv('aes-256-gcm', dek, payloadIv);
enc.setAAD(aad);
const encryptedPayload = Buffer.concat([enc.update(compressedBundle), enc.final()]);
const payloadTag = enc.getAuthTag();

console.log(`PoC-007 PASS: Encrypted payload (${encryptedPayload.length} bytes) with PBKDF2 ${KDF_ITERATIONS} iterations + AES-256-GCM.`);

// Simulate Device B (no Device A Keystore/Keychain) decrypting via passphrase AND via recovery key
for (const mode of ['passphrase', 'recovery_key']) {
  const slot = header.key_slots.find((s) => s.type === mode);
  const cred = mode === 'passphrase' ? Buffer.from(passphrase, 'utf8') : recoveryKey;
  const kekB = deriveKek(cred, Buffer.from(slot.salt, 'hex'));
  const dekB = unwrapDek(slot, kekB);
  const dec = crypto.createDecipheriv('aes-256-gcm', dekB, payloadIv);
  dec.setAAD(aad);
  dec.setAuthTag(payloadTag);
  const decryptedCompressed = Buffer.concat([dec.update(encryptedPayload), dec.final()]);
  const unpacked = JSON.parse(zlib.gunzipSync(decryptedCompressed).toString('utf8'));
  const restoredDb = Buffer.from(unpacked.dbBase64, 'base64');
  const restoredAtt = Buffer.from(unpacked.attachments['att-1.jpg'], 'base64');
  assert.equal(sha256Hex(restoredDb), unpacked.manifest.db_sha256);
  assert.equal(sha256Hex(restoredAtt), unpacked.manifest.attachments_sha256['att-1.jpg']);
  console.log(`PoC-008 (${mode}) PASS: Device B unwrapped DEK, verified GCM + SHA-256 manifest, restored payload intact.`);
}

// Negative Test 1: Wrong passphrase
assert.throws(() => {
  const slot = header.key_slots[0];
  unwrapDek(slot, deriveKek(Buffer.from('Wrong-Passphrase', 'utf8'), Buffer.from(slot.salt, 'hex')));
});
console.log('PoC-008 Negative PASS: Wrong passphrase rejected by AES-GCM tag.');

// Negative Test 2: Tampered archive byte
const tampered = Buffer.from(encryptedPayload);
tampered[0] ^= 0xff;
assert.throws(() => {
  const dec = crypto.createDecipheriv('aes-256-gcm', dek, payloadIv);
  dec.setAAD(aad);
  dec.setAuthTag(payloadTag);
  Buffer.concat([dec.update(tampered), dec.final()]);
});
console.log('PoC-008 Negative PASS: Corrupted/tampered archive rejected by AES-GCM authentication tag.');
