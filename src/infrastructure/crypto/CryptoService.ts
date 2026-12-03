import { CryptoProviderNotConfiguredError, ValidationError } from '@core/errors/AppError';

export const APPROVED_KDF_ALGORITHM = 'pbkdf2-sha256' as const;
export const APPROVED_KDF_ITERATIONS = 600_000 as const;
export const APPROVED_SALT_BYTES = 16 as const;
export const APPROVED_KEY_BYTES = 32 as const;
export const APPROVED_GCM_IV_BYTES = 12 as const;
export const APPROVED_GCM_TAG_BYTES = 16 as const;
export const APPROVED_STREAM_CHUNK_BYTES = 1024 * 1024; // 1 MiB chunk target

export interface AesGcmEncryptParams {
  readonly key: Uint8Array;
  readonly iv: Uint8Array;
  readonly plaintext: Uint8Array;
  readonly aad: Uint8Array;
}

export interface AesGcmDecryptParams {
  readonly key: Uint8Array;
  readonly iv: Uint8Array;
  readonly ciphertext: Uint8Array;
  readonly tag: Uint8Array;
  readonly aad: Uint8Array;
}

export interface AesGcmSealedChunk {
  readonly ciphertext: Uint8Array;
  readonly tag: Uint8Array;
}

/**
 * Approved cryptographic boundary (`ADR-011`).
 * Production implementations MUST execute natively/JSI and NEVER fall back to
 * slow pure-JS PBKDF2 loops on the mobile JS thread.
 */
export interface NativeCryptoProvider {
  readonly providerName: string;
  randomBytes(length: number): Promise<Uint8Array>;
  sha256(data: Uint8Array): Promise<Uint8Array>;
  pbkdf2HmacSha256(
    passwordUtf8: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keyLengthBytes: number
  ): Promise<Uint8Array>;
  aes256GcmEncrypt(params: AesGcmEncryptParams): Promise<AesGcmSealedChunk>;
  aes256GcmDecrypt(params: AesGcmDecryptParams): Promise<Uint8Array>;
}

export function assertApprovedCryptoParameters(params: {
  iterations?: number;
  saltLength?: number;
  keyLength?: number;
  ivLength?: number;
  tagLength?: number;
}): void {
  if (params.iterations !== undefined && params.iterations < APPROVED_KDF_ITERATIONS) {
    throw new ValidationError(
      `PBKDF2 iterations (${params.iterations}) cannot be lower than approved baseline (${APPROVED_KDF_ITERATIONS}).`
    );
  }
  if (params.saltLength !== undefined && params.saltLength !== APPROVED_SALT_BYTES) {
    throw new ValidationError(`Salt length must be ${APPROVED_SALT_BYTES} bytes.`);
  }
  if (params.keyLength !== undefined && params.keyLength !== APPROVED_KEY_BYTES) {
    throw new ValidationError(`AES-256 key length must be ${APPROVED_KEY_BYTES} bytes.`);
  }
  if (params.ivLength !== undefined && params.ivLength !== APPROVED_GCM_IV_BYTES) {
    throw new ValidationError(`AES-GCM IV length must be ${APPROVED_GCM_IV_BYTES} bytes.`);
  }
  if (params.tagLength !== undefined && params.tagLength !== APPROVED_GCM_TAG_BYTES) {
    throw new ValidationError(`AES-GCM tag length must be ${APPROVED_GCM_TAG_BYTES} bytes.`);
  }
}

/**
 * Explicit approval-gate guard until owner approves production installation of
 * `react-native-quick-crypto@1.1.10` + `react-native-nitro-modules@0.37.2`.
 * Refuses to execute or silently degrade to slow pure JavaScript.
 */
export class PendingApprovalCryptoProvider implements NativeCryptoProvider {
  readonly providerName = 'PENDING_OWNER_APPROVAL';

  private fail(): never {
    throw new CryptoProviderNotConfiguredError(
      'Native crypto provider for backup encryption is awaiting owner dependency approval (react-native-quick-crypto@1.1.10 + react-native-nitro-modules@0.37.2). Pure-JS fallback is disabled by ADR-011.'
    );
  }

  async randomBytes(): Promise<Uint8Array> {
    this.fail();
  }

  async sha256(): Promise<Uint8Array> {
    this.fail();
  }

  async pbkdf2HmacSha256(): Promise<Uint8Array> {
    this.fail();
  }

  async aes256GcmEncrypt(): Promise<AesGcmSealedChunk> {
    this.fail();
  }

  async aes256GcmDecrypt(): Promise<Uint8Array> {
    this.fail();
  }
}
