import {
  CryptoProviderNotConfiguredError,
  RestoreError,
  ValidationError,
} from '@core/errors/AppError';
import {
  APPROVED_GCM_TAG_BYTES,
  APPROVED_KEY_BYTES,
  assertApprovedCryptoParameters,
  type AesGcmDecryptParams,
  type AesGcmEncryptParams,
  type AesGcmSealedChunk,
  type NativeCryptoProvider,
} from './CryptoService';

export interface QuickCryptoCipherLike {
  setAAD(buffer: Uint8Array): unknown;
  update(data: Uint8Array): Uint8Array;
  final(): Uint8Array;
  getAuthTag(): Uint8Array;
}

export interface QuickCryptoDecipherLike {
  setAAD(buffer: Uint8Array): unknown;
  setAuthTag(buffer: Uint8Array): unknown;
  update(data: Uint8Array): Uint8Array;
  final(): Uint8Array;
}

export interface QuickCryptoBackend {
  randomBytes(size: number): Uint8Array;
  pbkdf2(
    password: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keylen: number,
    digest: string,
    callback: (err: Error | null, derivedKey?: Uint8Array) => void
  ): void;
  createHash(algorithm: string): {
    update(data: Uint8Array): unknown;
    digest(): Uint8Array;
  };
  createCipheriv(algorithm: string, key: Uint8Array, iv: Uint8Array): QuickCryptoCipherLike;
  createDecipheriv(algorithm: string, key: Uint8Array, iv: Uint8Array): QuickCryptoDecipherLike;
}

function toExactUint8Array(view: Uint8Array): Uint8Array {
  return new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
}

function concatTwo(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return toExactUint8Array(b);
  if (b.length === 0) return toExactUint8Array(a);
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/**
 * Production native/JSI cryptography provider powered by
 * `react-native-quick-crypto` + `react-native-nitro-modules` (`ADR-011`).
 * Fail-closed: never logs secrets and never degrades to pure-JS fallbacks.
 */
export class QuickCryptoProvider implements NativeCryptoProvider {
  readonly providerName = 'REACT_NATIVE_QUICK_CRYPTO_NITRO';

  constructor(private readonly backend: QuickCryptoBackend) {
    if (
      !backend ||
      typeof backend.randomBytes !== 'function' ||
      typeof backend.pbkdf2 !== 'function' ||
      typeof backend.createHash !== 'function' ||
      typeof backend.createCipheriv !== 'function' ||
      typeof backend.createDecipheriv !== 'function'
    ) {
      throw new CryptoProviderNotConfiguredError(
        'Native QuickCrypto module is unavailable or failed to initialize.'
      );
    }
  }

  static createDefault(): QuickCryptoProvider {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const quickCryptoMod = require('react-native-quick-crypto') as {
        default?: QuickCryptoBackend;
      } & QuickCryptoBackend;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rnBufMod = require('@craftzdog/react-native-buffer') as {
        Buffer: { from(arr: Uint8Array): Uint8Array };
      };
      const qc = quickCryptoMod.default ?? quickCryptoMod;
      const RNBuffer = rnBufMod.Buffer;

      const adapter: QuickCryptoBackend = {
        randomBytes: (size) => qc.randomBytes(size),
        pbkdf2: (password, salt, iterations, keylen, digest, cb) =>
          qc.pbkdf2(
            RNBuffer.from(password),
            RNBuffer.from(salt),
            iterations,
            keylen,
            digest,
            cb
          ),
        createHash: (alg) => qc.createHash(alg),
        createCipheriv: (alg, key, iv) =>
          qc.createCipheriv(alg, RNBuffer.from(key), RNBuffer.from(iv)),
        createDecipheriv: (alg, key, iv) =>
          qc.createDecipheriv(alg, RNBuffer.from(key), RNBuffer.from(iv)),
      };
      return new QuickCryptoProvider(adapter);
    } catch (err) {
      throw new CryptoProviderNotConfiguredError(
        'Native QuickCrypto module failed to load on this runtime.',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async randomBytes(length: number): Promise<Uint8Array> {
    if (!Number.isInteger(length) || length <= 0 || length > 1024 * 1024) {
      throw new ValidationError(`Invalid randomBytes length: ${length}`);
    }
    const raw = this.backend.randomBytes(length);
    const copy = toExactUint8Array(raw);
    if (copy.length !== length) {
      throw new CryptoProviderNotConfiguredError(
        `CSPRNG returned ${copy.length} bytes instead of ${length}.`
      );
    }
    return copy;
  }

  async sha256(data: Uint8Array): Promise<Uint8Array> {
    if (!(data instanceof Uint8Array)) {
      throw new ValidationError('SHA-256 input must be a Uint8Array.');
    }
    const hash = this.backend.createHash('sha256');
    hash.update(data);
    const digest = toExactUint8Array(hash.digest());
    if (digest.length !== 32) {
      throw new CryptoProviderNotConfiguredError(`Expected 32-byte SHA-256 digest, got ${digest.length}.`);
    }
    return digest;
  }

  async pbkdf2HmacSha256(
    passwordUtf8: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keyLengthBytes: number
  ): Promise<Uint8Array> {
    if (passwordUtf8.length === 0) {
      throw new ValidationError('PBKDF2 password cannot be empty.');
    }
    assertApprovedCryptoParameters({
      iterations,
      saltLength: salt.length,
      keyLength: keyLengthBytes,
    });

    return new Promise<Uint8Array>((resolve, reject) => {
      try {
        this.backend.pbkdf2(
          passwordUtf8,
          salt,
          iterations,
          keyLengthBytes,
          'sha256',
          (err, derived) => {
            if (err || !derived) {
              reject(new CryptoProviderNotConfiguredError('Native PBKDF2-HMAC-SHA256 derivation failed.'));
              return;
            }
            const out = toExactUint8Array(derived);
            if (out.length !== APPROVED_KEY_BYTES) {
              reject(
                new CryptoProviderNotConfiguredError(
                  `Expected ${APPROVED_KEY_BYTES}-byte derived key, got ${out.length}.`
                )
              );
              return;
            }
            resolve(out);
          }
        );
      } catch {
        reject(new CryptoProviderNotConfiguredError('Native PBKDF2 invocation failed.'));
      }
    });
  }

  async aes256GcmEncrypt(params: AesGcmEncryptParams): Promise<AesGcmSealedChunk> {
    assertApprovedCryptoParameters({
      keyLength: params.key.length,
      ivLength: params.iv.length,
    });
    const cipher = this.backend.createCipheriv('aes-256-gcm', params.key, params.iv);
    if (params.aad.length > 0) {
      cipher.setAAD(params.aad);
    }
    const first = cipher.update(params.plaintext);
    const rest = cipher.final();
    const tag = toExactUint8Array(cipher.getAuthTag());
    if (tag.length !== APPROVED_GCM_TAG_BYTES) {
      throw new CryptoProviderNotConfiguredError(`Expected 16-byte GCM auth tag, got ${tag.length}.`);
    }
    return {
      ciphertext: concatTwo(first, rest),
      tag,
    };
  }

  async aes256GcmDecrypt(params: AesGcmDecryptParams): Promise<Uint8Array> {
    assertApprovedCryptoParameters({
      keyLength: params.key.length,
      ivLength: params.iv.length,
      tagLength: params.tag.length,
    });
    try {
      const decipher = this.backend.createDecipheriv('aes-256-gcm', params.key, params.iv);
      if (params.aad.length > 0) {
        decipher.setAAD(params.aad);
      }
      decipher.setAuthTag(params.tag);
      const first = decipher.update(params.ciphertext);
      const rest = decipher.final();
      return concatTwo(first, rest);
    } catch {
      throw new RestoreError(
        'AES-256-GCM authentication tag verification failed or ciphertext/AAD was tampered.'
      );
    }
  }
}
