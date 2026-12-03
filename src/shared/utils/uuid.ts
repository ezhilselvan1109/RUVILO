import { StorageError } from '@core/errors/AppError';

/**
 * Generates an RFC 4122 v4 UUID using cryptographically secure bytes.
 * Never falls back to `Math.random()`.
 */
export function formatUuidV4FromBytes(bytes16: Uint8Array): string {
  if (bytes16.length !== 16) {
    throw new StorageError(`UUID v4 requires 16 random bytes (got ${bytes16.length}).`);
  }
  const copy = new Uint8Array(bytes16);
  copy[6] = (copy[6] & 0x0f) | 0x40;
  copy[8] = (copy[8] & 0x3f) | 0x80;

  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += copy[i].toString(16).padStart(2, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function generateUuidV4(fallbackEntropy16?: Uint8Array): string {
  const webCrypto = globalThis.crypto;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const buf = new Uint8Array(16);
    webCrypto.getRandomValues(buf);
    return formatUuidV4FromBytes(buf);
  }
  if (fallbackEntropy16) {
    return formatUuidV4FromBytes(fallbackEntropy16);
  }
  throw new StorageError('No CSPRNG source available for UUID generation.');
}
