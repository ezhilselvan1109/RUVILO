// Canonical fixed test vectors for Step 7.3 Test D (Cross-Implementation Compatibility).
// All hex expectations are verified against Node.js OpenSSL (`node:crypto`) and pure TypeScript
// (`pocPortableCrypto.ts`) via `node verify-cross-vectors.mjs`.

export const KDF_ITERATIONS = 600_000;
export const KEY_LEN = 32;
export const SALT_LEN = 16;
export const IV_LEN = 12;
export const TAG_LEN = 16;

export interface Pbkdf2Vector {
  name: string;
  passphrase: string;
  saltHex: string;
  iterations: number;
  expectedKeyHex: string;
}

export interface AesGcmVector {
  name: string;
  keyHex: string;
  ivHex: string;
  aadHex: string;
  plaintextHex: string;
  expectedCiphertextHex: string;
  expectedTagHex: string;
}

export const PBKDF2_VECTORS: Pbkdf2Vector[] = [
  {
    name: 'ASCII passphrase + 128-bit salt (600,000 iters)',
    passphrase: 'Ruvilo-Backup-Passphrase-2026!',
    saltHex: '00112233445566778899aabbccddeeff',
    iterations: KDF_ITERATIONS,
    expectedKeyHex: '47691123d7796cc380f8cc88125e6da15d9926ba13e19b482f1740011568b2a3',
  },
  {
    name: 'Unicode UTF-8 passphrase (600,000 iters)',
    passphrase: 'Ruvilo@2026_₹_🔒',
    saltHex: 'f0e1d2c3b4a5968778695a4b3c2d1e0f',
    iterations: KDF_ITERATIONS,
    expectedKeyHex: '63e3d32703ea6e5b5a871d98f016c7d1b13468da67395ec4b96da6b83922293f',
  },
];

export const AES_GCM_VECTOR: AesGcmVector = {
  name: 'RVBAK_V1 header AAD + AES-256-GCM 96-bit IV + 128-bit tag',
  keyHex: '47691123d7796cc380f8cc88125e6da15d9926ba13e19b482f1740011568b2a3',
  ivHex: '1a2b3c4d5e6f708192a3b4c5',
  aadHex: '525642414b5f56310001', // "RVBAK_V1\0\1"
  plaintextHex:
    '525556494c4f5f534e415053484f545f5041594c4f41445f32303236', // "RUVILO_SNAPSHOT_PAYLOAD_2026"
  expectedCiphertextHex: '4fb8b522935e70780eb0eb0549c951218965c88b17b32ef6513fdbce',
  expectedTagHex: '7a22b9f886bf293dcd6a564460bee6f0',
};

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s;
}

export function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const utf8: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let charcode = str.charCodeAt(i);
    if (charcode < 0x80) utf8.push(charcode);
    else if (charcode < 0x800) {
      utf8.push(0xc0 | (charcode >> 6), 0x80 | (charcode & 0x3f));
    } else if (charcode < 0xd800 || charcode >= 0xe000) {
      utf8.push(0xe0 | (charcode >> 12), 0x80 | ((charcode >> 6) & 0x3f), 0x80 | (charcode & 0x3f));
    } else {
      i++;
      charcode = 0x10000 + (((charcode & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
      utf8.push(
        0xf0 | (charcode >> 18),
        0x80 | ((charcode >> 12) & 0x3f),
        0x80 | ((charcode >> 6) & 0x3f),
        0x80 | (charcode & 0x3f)
      );
    }
  }
  return new Uint8Array(utf8);
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
