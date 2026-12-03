import {
  GCM_IV_LEN,
  KDF_ITERATIONS,
  KEY_LEN,
  SALT_LEN,
  aes256GcmDecrypt,
  aes256GcmEncrypt,
  fromHex,
  pbkdf2HmacSha256,
  pbkdf2HmacSha256Async,
  sha256,
  toHex,
  utf8Decode,
  utf8Encode,
} from './pocPortableCrypto';

export type KeySlotType = 'passphrase' | 'recovery_key';

export interface WrappedKeySlot {
  type: KeySlotType;
  salt: string;
  iv: string;
  ciphertext: string;
  tag: string;
}

export interface BackupArchiveHeader {
  format: 'RVBAK_V1';
  kdf_alg: 'pbkdf2-sha256';
  iterations: number;
  key_slots: WrappedKeySlot[];
}

export interface BackupManifest {
  format_version: 1;
  schema_version: number;
  created_at_utc: string;
  db_sha256: string;
  db_byte_length: number;
  attachments_sha256: Record<string, string>;
}

export interface PortableArchivePackage {
  header: BackupArchiveHeader;
  payloadIv: string;
  payloadTag: string;
  encryptedPayloadB64: string;
}

export interface UnwrappedRestorePayload {
  manifest: BackupManifest;
  snapshotDbBytes: Uint8Array;
  snapshotDbKeyHex: string;
  attachments: Record<string, Uint8Array>;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out +=
      B64_CHARS[(n >>> 18) & 63] +
      B64_CHARS[(n >>> 12) & 63] +
      (has1 ? B64_CHARS[(n >>> 6) & 63] : '=') +
      (has2 ? B64_CHARS[n & 63] : '=');
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (clean.length % 4 !== 0) {
    throw new Error('Invalid base64 string length');
  }
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - pad);
  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_CHARS.indexOf(clean[i]);
    const c1 = B64_CHARS.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? 0 : B64_CHARS.indexOf(clean[i + 3]);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new Error('Invalid base64 character');
    }
    const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[outIdx++] = (n >>> 16) & 0xff;
    if (clean[i + 2] !== '=') out[outIdx++] = (n >>> 8) & 0xff;
    if (clean[i + 3] !== '=') out[outIdx++] = n & 0xff;
  }
  return out;
}

export function randomBytes(len: number): Uint8Array {
  const buf = new Uint8Array(len);
  if (typeof globalThis.crypto?.getRandomValues !== 'function') {
    throw new Error('CSPRNG globalThis.crypto.getRandomValues is unavailable');
  }
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

function wrapDekWithIv(dek: Uint8Array, kek: Uint8Array, iv: Uint8Array): Omit<WrappedKeySlot, 'type' | 'salt'> {
  const { ciphertext, tag } = aes256GcmEncrypt(kek, iv, dek);
  return {
    iv: toHex(iv),
    ciphertext: toHex(ciphertext),
    tag: toHex(tag),
  };
}

function wrapDek(dek: Uint8Array, kek: Uint8Array): Omit<WrappedKeySlot, 'type' | 'salt'> {
  return wrapDekWithIv(dek, kek, randomBytes(GCM_IV_LEN));
}

function unwrapDek(slot: WrappedKeySlot, kek: Uint8Array): Uint8Array {
  return aes256GcmDecrypt(
    kek,
    fromHex(slot.iv),
    fromHex(slot.ciphertext),
    fromHex(slot.tag)
  );
}

export function createPortableArchive(params: {
  snapshotDbBytes: Uint8Array;
  snapshotDbKeyHex: string;
  schemaVersion: number;
  passphrase: string;
  recoveryKeyBytes?: Uint8Array;
  attachments?: Record<string, Uint8Array>;
  iterations?: number;
}): PortableArchivePackage {
  const iterations = params.iterations ?? KDF_ITERATIONS;
  const attachments = params.attachments ?? {};
  const attachmentsSha: Record<string, string> = {};
  const attachmentsB64: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(attachments)) {
    attachmentsSha[name] = toHex(sha256(bytes));
    attachmentsB64[name] = bytesToBase64(bytes);
  }

  const manifest: BackupManifest = {
    format_version: 1,
    schema_version: params.schemaVersion,
    created_at_utc: new Date().toISOString(),
    db_sha256: toHex(sha256(params.snapshotDbBytes)),
    db_byte_length: params.snapshotDbBytes.length,
    attachments_sha256: attachmentsSha,
  };

  const innerBundleBytes = utf8Encode(
    JSON.stringify({
      manifest,
      snapshot_db_b64: bytesToBase64(params.snapshotDbBytes),
      snapshot_db_key_hex: params.snapshotDbKeyHex,
      attachments_b64: attachmentsB64,
    })
  );

  const dek = randomBytes(KEY_LEN);
  const saltPass = randomBytes(SALT_LEN);
  const kekPass = pbkdf2HmacSha256(utf8Encode(params.passphrase), saltPass, iterations, KEY_LEN);
  const keySlots: WrappedKeySlot[] = [
    { type: 'passphrase', salt: toHex(saltPass), ...wrapDek(dek, kekPass) },
  ];

  if (params.recoveryKeyBytes) {
    const saltRec = randomBytes(SALT_LEN);
    const kekRec = pbkdf2HmacSha256(params.recoveryKeyBytes, saltRec, iterations, KEY_LEN);
    keySlots.push({ type: 'recovery_key', salt: toHex(saltRec), ...wrapDek(dek, kekRec) });
  }

  const header: BackupArchiveHeader = {
    format: 'RVBAK_V1',
    kdf_alg: 'pbkdf2-sha256',
    iterations,
    key_slots: keySlots,
  };
  const aad = utf8Encode(JSON.stringify(header));
  const payloadIv = randomBytes(GCM_IV_LEN);
  const { ciphertext, tag } = aes256GcmEncrypt(dek, payloadIv, innerBundleBytes, aad);

  return {
    header,
    payloadIv: toHex(payloadIv),
    payloadTag: toHex(tag),
    encryptedPayloadB64: bytesToBase64(ciphertext),
  };
}

export function restorePortableArchive(
  pkg: PortableArchivePackage,
  credential: { mode: 'passphrase'; passphrase: string } | { mode: 'recovery_key'; recoveryKeyBytes: Uint8Array }
): UnwrappedRestorePayload {
  if (pkg.header.format !== 'RVBAK_V1' || pkg.header.kdf_alg !== 'pbkdf2-sha256') {
    throw new Error(`Unsupported backup archive header: ${pkg.header.format}/${pkg.header.kdf_alg}`);
  }
  const slot = pkg.header.key_slots.find((s) => s.type === credential.mode);
  if (!slot) {
    throw new Error(`No ${credential.mode} slot present in backup archive`);
  }

  const credBytes =
    credential.mode === 'passphrase'
      ? utf8Encode(credential.passphrase)
      : credential.recoveryKeyBytes;
  const kek = pbkdf2HmacSha256(credBytes, fromHex(slot.salt), pkg.header.iterations, KEY_LEN);
  const dek = unwrapDek(slot, kek);

  const aad = utf8Encode(JSON.stringify(pkg.header));
  const plaintextBytes = aes256GcmDecrypt(
    dek,
    fromHex(pkg.payloadIv),
    base64ToBytes(pkg.encryptedPayloadB64),
    fromHex(pkg.payloadTag),
    aad
  );

  const parsed = JSON.parse(utf8Decode(plaintextBytes)) as {
    manifest: BackupManifest;
    snapshot_db_b64: string;
    snapshot_db_key_hex: string;
    attachments_b64: Record<string, string>;
  };

  const snapshotDbBytes = base64ToBytes(parsed.snapshot_db_b64);
  const actualDbSha = toHex(sha256(snapshotDbBytes));
  if (actualDbSha !== parsed.manifest.db_sha256) {
    throw new Error(
      `SHA-256 mismatch on restored DB snapshot: expected ${parsed.manifest.db_sha256}, got ${actualDbSha}`
    );
  }

  const attachments: Record<string, Uint8Array> = {};
  for (const [name, b64] of Object.entries(parsed.attachments_b64 ?? {})) {
    const attBytes = base64ToBytes(b64);
    const actualAttSha = toHex(sha256(attBytes));
    const expectedAttSha = parsed.manifest.attachments_sha256[name];
    if (!expectedAttSha || actualAttSha !== expectedAttSha) {
      throw new Error(`SHA-256 mismatch on restored attachment: ${name}`);
    }
    attachments[name] = attBytes;
  }

  return {
    manifest: parsed.manifest,
    snapshotDbBytes,
    snapshotDbKeyHex: parsed.snapshot_db_key_hex,
    attachments,
  };
}

export async function createPortableArchiveAsync(params: {
  snapshotDbBytes: Uint8Array;
  snapshotDbKeyHex: string;
  schemaVersion: number;
  passphrase: string;
  recoveryKeyBytes?: Uint8Array;
  attachments?: Record<string, Uint8Array>;
  iterations?: number;
  getRandomBytes?: (len: number) => Promise<Uint8Array>;
  onKdfProgress?: (label: string, iter: number, elapsedMs: number) => void;
}): Promise<{ pkg: PortableArchivePackage; singleKdfMs: number }> {
  const rng = params.getRandomBytes ?? (async (len: number) => randomBytes(len));
  const iterations = params.iterations ?? KDF_ITERATIONS;
  const attachments = params.attachments ?? {};
  const attachmentsSha: Record<string, string> = {};
  const attachmentsB64: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(attachments)) {
    attachmentsSha[name] = toHex(sha256(bytes));
    attachmentsB64[name] = bytesToBase64(bytes);
  }

  const manifest: BackupManifest = {
    format_version: 1,
    schema_version: params.schemaVersion,
    created_at_utc: new Date().toISOString(),
    db_sha256: toHex(sha256(params.snapshotDbBytes)),
    db_byte_length: params.snapshotDbBytes.length,
    attachments_sha256: attachmentsSha,
  };

  const innerBundleBytes = utf8Encode(
    JSON.stringify({
      manifest,
      snapshot_db_b64: bytesToBase64(params.snapshotDbBytes),
      snapshot_db_key_hex: params.snapshotDbKeyHex,
      attachments_b64: attachmentsB64,
    })
  );

  const dek = await rng(KEY_LEN);
  const saltPass = await rng(SALT_LEN);
  const kdfStart = Date.now();
  const kekPass = await pbkdf2HmacSha256Async(
    utf8Encode(params.passphrase),
    saltPass,
    iterations,
    KEY_LEN,
    50_000,
    (iter, ms) => params.onKdfProgress?.('create_passphrase', iter, ms)
  );
  const singleKdfMs = Date.now() - kdfStart;
  const keySlots: WrappedKeySlot[] = [
    { type: 'passphrase', salt: toHex(saltPass), ...wrapDekWithIv(dek, kekPass, await rng(GCM_IV_LEN)) },
  ];

  if (params.recoveryKeyBytes) {
    const saltRec = await rng(SALT_LEN);
    const kekRec = await pbkdf2HmacSha256Async(
      params.recoveryKeyBytes,
      saltRec,
      iterations,
      KEY_LEN,
      50_000,
      (iter, ms) => params.onKdfProgress?.('create_recovery_key', iter, ms)
    );
    keySlots.push({
      type: 'recovery_key',
      salt: toHex(saltRec),
      ...wrapDekWithIv(dek, kekRec, await rng(GCM_IV_LEN)),
    });
  }

  const header: BackupArchiveHeader = {
    format: 'RVBAK_V1',
    kdf_alg: 'pbkdf2-sha256',
    iterations,
    key_slots: keySlots,
  };
  const aad = utf8Encode(JSON.stringify(header));
  const payloadIv = await rng(GCM_IV_LEN);
  const { ciphertext, tag } = aes256GcmEncrypt(dek, payloadIv, innerBundleBytes, aad);

  return {
    pkg: {
      header,
      payloadIv: toHex(payloadIv),
      payloadTag: toHex(tag),
      encryptedPayloadB64: bytesToBase64(ciphertext),
    },
    singleKdfMs,
  };
}

export async function restorePortableArchiveAsync(
  pkg: PortableArchivePackage,
  credential: { mode: 'passphrase'; passphrase: string } | { mode: 'recovery_key'; recoveryKeyBytes: Uint8Array },
  onKdfProgress?: (label: string, iter: number, elapsedMs: number) => void
): Promise<UnwrappedRestorePayload> {
  if (pkg.header.format !== 'RVBAK_V1' || pkg.header.kdf_alg !== 'pbkdf2-sha256') {
    throw new Error(`Unsupported backup archive header: ${pkg.header.format}/${pkg.header.kdf_alg}`);
  }
  const slot = pkg.header.key_slots.find((s) => s.type === credential.mode);
  if (!slot) {
    throw new Error(`No ${credential.mode} slot present in backup archive`);
  }

  const credBytes =
    credential.mode === 'passphrase'
      ? utf8Encode(credential.passphrase)
      : credential.recoveryKeyBytes;
  const kek = await pbkdf2HmacSha256Async(
    credBytes,
    fromHex(slot.salt),
    pkg.header.iterations,
    KEY_LEN,
    50_000,
    (iter, ms) => onKdfProgress?.(`restore_${credential.mode}`, iter, ms)
  );
  const dek = unwrapDek(slot, kek);

  const aad = utf8Encode(JSON.stringify(pkg.header));
  const plaintextBytes = aes256GcmDecrypt(
    dek,
    fromHex(pkg.payloadIv),
    base64ToBytes(pkg.encryptedPayloadB64),
    fromHex(pkg.payloadTag),
    aad
  );

  const parsed = JSON.parse(utf8Decode(plaintextBytes)) as {
    manifest: BackupManifest;
    snapshot_db_b64: string;
    snapshot_db_key_hex: string;
    attachments_b64: Record<string, string>;
  };

  const snapshotDbBytes = base64ToBytes(parsed.snapshot_db_b64);
  const actualDbSha = toHex(sha256(snapshotDbBytes));
  if (actualDbSha !== parsed.manifest.db_sha256) {
    throw new Error(
      `SHA-256 mismatch on restored DB snapshot: expected ${parsed.manifest.db_sha256}, got ${actualDbSha}`
    );
  }

  const attachments: Record<string, Uint8Array> = {};
  for (const [name, b64] of Object.entries(parsed.attachments_b64 ?? {})) {
    const attBytes = base64ToBytes(b64);
    const actualAttSha = toHex(sha256(attBytes));
    const expectedAttSha = parsed.manifest.attachments_sha256[name];
    if (!expectedAttSha || actualAttSha !== expectedAttSha) {
      throw new Error(`SHA-256 mismatch on restored attachment: ${name}`);
    }
    attachments[name] = attBytes;
  }

  return {
    manifest: parsed.manifest,
    snapshotDbBytes,
    snapshotDbKeyHex: parsed.snapshot_db_key_hex,
    attachments,
  };
}
