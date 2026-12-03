import { EncryptionKeyError } from '@core/errors/AppError';
import type { SecureKeyStorePort } from './types';

export const DATABASE_KEY_STORAGE_ALIAS = 'ruvilo_sqlite_master_key_v1';
const HEX_256_BIT_RE = /^[0-9a-f]{64}$/;

export function validateSqlCipherHexKey(candidate: string): string {
  const normalized = candidate.trim().toLowerCase();
  if (!HEX_256_BIT_RE.test(normalized)) {
    throw new EncryptionKeyError(
      'Invalid SQLCipher database key: expected exactly 64 lowercase hex characters (256 bits).'
    );
  }
  return normalized;
}

export function bytesToLowerHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export type NativeRandomHex32Provider = () => Promise<string>;

/**
 * Generates a 256-bit cryptographically secure hex key using WebCrypto CSPRNG when
 * present or SQLCipher's native OpenSSL `randomblob(32)` provider.
 * Never uses `Math.random()`.
 */
export async function generateSecureDatabaseKeyHex(
  fallbackOpenSslRandomHex?: NativeRandomHex32Provider
): Promise<string> {
  const webCrypto = globalThis.crypto;
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const buf = new Uint8Array(32);
    webCrypto.getRandomValues(buf);
    return validateSqlCipherHexKey(bytesToLowerHex(buf));
  }
  if (fallbackOpenSslRandomHex) {
    const rawHex = await fallbackOpenSslRandomHex();
    return validateSqlCipherHexKey(rawHex);
  }
  throw new EncryptionKeyError(
    'No cryptographically secure random generator is available for database key creation.'
  );
}

/**
 * Loads the persisted 256-bit SQLCipher key or provisions a new one if absent.
 * Never silently overwrites a corrupted or malformed stored key.
 */
export async function getOrCreateDatabaseKeyHex(
  keyStore: SecureKeyStorePort,
  fallbackOpenSslRandomHex?: NativeRandomHex32Provider,
  alias = DATABASE_KEY_STORAGE_ALIAS
): Promise<{ keyHex: string; newlyProvisioned: boolean }> {
  const existing = await keyStore.getItemAsync(alias);
  if (existing !== null) {
    return {
      keyHex: validateSqlCipherHexKey(existing),
      newlyProvisioned: false,
    };
  }
  const keyHex = await generateSecureDatabaseKeyHex(fallbackOpenSslRandomHex);
  await keyStore.setItemAsync(alias, keyHex);
  return {
    keyHex,
    newlyProvisioned: true,
  };
}
