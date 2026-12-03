import { requireNativeModule } from 'expo-modules-core';

export interface NativeMemoryStats {
  jvmUsedMb: number;
  jvmMaxMb: number;
  nativeHeapAllocatedMb: number;
}

export interface RuviloNativeCryptoNativeModule {
  getMemoryStats(): NativeMemoryStats;
  randomBytes(length: number): Uint8Array;
  pbkdf2Sha256Async(
    passwordUtf8: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keyLen: number
  ): Promise<Uint8Array>;
  sha256Async(data: Uint8Array): Promise<Uint8Array>;
  aesGcmEncryptAsync(
    key: Uint8Array,
    iv: Uint8Array,
    aad: Uint8Array | null,
    plaintext: Uint8Array
  ): Promise<{ ciphertext: Uint8Array; tag: Uint8Array }>;
  aesGcmDecryptAsync(
    key: Uint8Array,
    iv: Uint8Array,
    aad: Uint8Array | null,
    ciphertext: Uint8Array,
    tag: Uint8Array
  ): Promise<Uint8Array>;
}

const NativeCrypto = requireNativeModule<RuviloNativeCryptoNativeModule>('RuviloNativeCrypto');

export function getNativeMemoryStats(): NativeMemoryStats {
  return NativeCrypto.getMemoryStats();
}

export function nativeRandomBytes(length: number): Uint8Array {
  return NativeCrypto.randomBytes(length);
}

export function nativePbkdf2Sha256Async(
  passwordUtf8: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  keyLen: number
): Promise<Uint8Array> {
  return NativeCrypto.pbkdf2Sha256Async(passwordUtf8, salt, iterations, keyLen);
}

export function nativeSha256Async(data: Uint8Array): Promise<Uint8Array> {
  return NativeCrypto.sha256Async(data);
}

export function nativeAesGcmEncryptAsync(
  key: Uint8Array,
  iv: Uint8Array,
  aad: Uint8Array | null,
  plaintext: Uint8Array
): Promise<{ ciphertext: Uint8Array; tag: Uint8Array }> {
  return NativeCrypto.aesGcmEncryptAsync(key, iv, aad, plaintext);
}

export function nativeAesGcmDecryptAsync(
  key: Uint8Array,
  iv: Uint8Array,
  aad: Uint8Array | null,
  ciphertext: Uint8Array,
  tag: Uint8Array
): Promise<Uint8Array> {
  return NativeCrypto.aesGcmDecryptAsync(key, iv, aad, ciphertext, tag);
}
