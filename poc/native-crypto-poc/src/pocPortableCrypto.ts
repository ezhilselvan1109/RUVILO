// Isolated Step 7.1 PoC Crypto Module (NOT production code — ADR-011 verification only).
// Implements SHA-256, HMAC-SHA256, PBKDF2-HMAC-SHA256 (600,000 iterations), and AES-256-GCM
// in pure TypeScript so the Expo PoC runs without extra native C++ OpenSSL conflicts, while
// remaining byte-identical to Node `node:crypto` / standard OpenSSL vectors.
// Note: Production RUVILO must still use native/JSI crypto per ADR-011 to avoid JS-thread blocking.

export const KDF_ITERATIONS = 600_000;
export const KEY_LEN = 32;
export const SALT_LEN = 16;
export const GCM_IV_LEN = 12;
export const GCM_TAG_LEN = 16;

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

function sha256Compress(state: Uint32Array, block: Uint8Array, offset: number, w: Uint32Array): void {
  const k = SHA256_K;
  for (let i = 0; i < 16; i++) {
    const j = offset + (i << 2);
    w[i] = (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
  }
  for (let i = 16; i < 64; i++) {
    const x0 = w[i - 15];
    const x1 = w[i - 2];
    const s0 = ((x0 >>> 7) | (x0 << 25)) ^ ((x0 >>> 18) | (x0 << 14)) ^ (x0 >>> 3);
    const s1 = ((x1 >>> 17) | (x1 << 15)) ^ ((x1 >>> 19) | (x1 << 13)) ^ (x1 >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  let a = state[0] | 0;
  let b = state[1] | 0;
  let c = state[2] | 0;
  let d = state[3] | 0;
  let e = state[4] | 0;
  let f = state[5] | 0;
  let g = state[6] | 0;
  let h = state[7] | 0;
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const temp1 = (h + S1 + ch + k[i] + w[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (S0 + maj) | 0;
    h = g; g = f; f = e; e = (d + temp1) | 0;
    d = c; c = b; b = a; a = (temp1 + temp2) | 0;
  }
  state[0] = (state[0] + a) >>> 0; state[1] = (state[1] + b) >>> 0;
  state[2] = (state[2] + c) >>> 0; state[3] = (state[3] + d) >>> 0;
  state[4] = (state[4] + e) >>> 0; state[5] = (state[5] + f) >>> 0;
  state[6] = (state[6] + g) >>> 0; state[7] = (state[7] + h) >>> 0;
}

export function sha256(data: Uint8Array): Uint8Array {
  const len = data.length;
  const totalLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(data);
  padded[len] = 0x80;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, bitLenHi, false);
  view.setUint32(totalLen - 4, bitLenLo, false);

  const state = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);
  for (let off = 0; off < totalLen; off += 64) {
    sha256Compress(state, padded, off, w);
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, state[i], false);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function utf8Encode(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(out);
}

export function utf8Decode(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) out += String.fromCharCode(b0);
    else if ((b0 & 0xe0) === 0xc0) out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
  }
  return out;
}

function hmacPrep(key: Uint8Array): { ipadState: Uint32Array; opadState: Uint32Array } {
  const k = key.length > 64 ? sha256(key) : key;
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const kb = i < k.length ? k[i] : 0;
    ipad[i] = kb ^ 0x36;
    opad[i] = kb ^ 0x5c;
  }
  const w = new Uint32Array(64);
  const ipadState = new Uint32Array(SHA256_INIT);
  sha256Compress(ipadState, ipad, 0, w);
  const opadState = new Uint32Array(SHA256_INIT);
  sha256Compress(opadState, opad, 0, w);
  return { ipadState, opadState };
}

function writeWordsToBlockBE(words: Uint32Array, block: Uint8Array): void {
  for (let i = 0; i < 8; i++) {
    const v = words[i];
    const j = i * 4;
    block[j] = (v >>> 24) & 0xff;
    block[j + 1] = (v >>> 16) & 0xff;
    block[j + 2] = (v >>> 8) & 0xff;
    block[j + 3] = v & 0xff;
  }
}

function hmacFirstBlock(
  ipadInit: Uint32Array,
  opadInit: Uint32Array,
  msg: Uint8Array,
  w: Uint32Array,
  innerBlock: Uint8Array,
  outerBlock: Uint8Array,
  stateBuf: Uint32Array
): void {
  if (msg.length > 55) {
    throw new Error('Fast HMAC block helper supports msg <= 55 bytes');
  }
  stateBuf.set(ipadInit);
  innerBlock.fill(0);
  innerBlock.set(msg);
  innerBlock[msg.length] = 0x80;
  const totalInnerBits = (64 + msg.length) * 8;
  innerBlock[62] = (totalInnerBits >>> 8) & 0xff;
  innerBlock[63] = totalInnerBits & 0xff;
  sha256Compress(stateBuf, innerBlock, 0, w);

  outerBlock.fill(0);
  writeWordsToBlockBE(stateBuf, outerBlock);
  outerBlock[32] = 0x80;
  outerBlock[62] = 0x03;
  outerBlock[63] = 0x00;

  stateBuf.set(opadInit);
  sha256Compress(stateBuf, outerBlock, 0, w);
}

function initFixed32HmacBlock(block: Uint8Array): void {
  block.fill(0);
  block[32] = 0x80;
  block[62] = 0x03;
  block[63] = 0x00;
}

function hmac32StepInPlace(
  ipadInit: Uint32Array,
  opadInit: Uint32Array,
  w: Uint32Array,
  innerBlock: Uint8Array,
  outerBlock: Uint8Array,
  stateBuf: Uint32Array
): void {
  writeWordsToBlockBE(stateBuf, innerBlock);
  stateBuf.set(ipadInit);
  sha256Compress(stateBuf, innerBlock, 0, w);

  writeWordsToBlockBE(stateBuf, outerBlock);
  stateBuf.set(opadInit);
  sha256Compress(stateBuf, outerBlock, 0, w);
}

export function pbkdf2HmacSha256(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number = KDF_ITERATIONS,
  keyLen: number = KEY_LEN
): Uint8Array {
  const { ipadState, opadState } = hmacPrep(password);
  const w = new Uint32Array(64);
  const innerBlock = new Uint8Array(64);
  const outerBlock = new Uint8Array(64);
  const fixedInner = new Uint8Array(64);
  const fixedOuter = new Uint8Array(64);
  const stateBuf = new Uint32Array(8);
  const tWords = new Uint32Array(8);
  const blockDigest = new Uint8Array(32);

  const dk = new Uint8Array(keyLen);
  const blocks = Math.ceil(keyLen / 32);
  for (let blockIdx = 1; blockIdx <= blocks; blockIdx++) {
    const saltIdx = new Uint8Array(salt.length + 4);
    saltIdx.set(salt);
    new DataView(saltIdx.buffer).setUint32(salt.length, blockIdx, false);

    hmacFirstBlock(ipadState, opadState, saltIdx, w, innerBlock, outerBlock, stateBuf);
    tWords.set(stateBuf);
    initFixed32HmacBlock(fixedInner);
    initFixed32HmacBlock(fixedOuter);
    for (let iter = 2; iter <= iterations; iter++) {
      hmac32StepInPlace(ipadState, opadState, w, fixedInner, fixedOuter, stateBuf);
      for (let j = 0; j < 8; j++) tWords[j] ^= stateBuf[j];
    }
    writeWordsToBlockBE(tWords, blockDigest);
    const offset = (blockIdx - 1) * 32;
    dk.set(blockDigest.subarray(0, Math.min(32, keyLen - offset)), offset);
  }
  return dk;
}

export async function pbkdf2HmacSha256Async(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number = KDF_ITERATIONS,
  keyLen: number = KEY_LEN,
  yieldEvery: number = 50_000,
  onProgress?: (iter: number, elapsedMs: number) => void
): Promise<Uint8Array> {
  const startMs = Date.now();
  const { ipadState, opadState } = hmacPrep(password);
  const w = new Uint32Array(64);
  const innerBlock = new Uint8Array(64);
  const outerBlock = new Uint8Array(64);
  const fixedInner = new Uint8Array(64);
  const fixedOuter = new Uint8Array(64);
  const stateBuf = new Uint32Array(8);
  const tWords = new Uint32Array(8);
  const blockDigest = new Uint8Array(32);

  const dk = new Uint8Array(keyLen);
  const blocks = Math.ceil(keyLen / 32);
  for (let blockIdx = 1; blockIdx <= blocks; blockIdx++) {
    const saltIdx = new Uint8Array(salt.length + 4);
    saltIdx.set(salt);
    new DataView(saltIdx.buffer).setUint32(salt.length, blockIdx, false);

    hmacFirstBlock(ipadState, opadState, saltIdx, w, innerBlock, outerBlock, stateBuf);
    tWords.set(stateBuf);
    initFixed32HmacBlock(fixedInner);
    initFixed32HmacBlock(fixedOuter);
    for (let iter = 2; iter <= iterations; iter++) {
      hmac32StepInPlace(ipadState, opadState, w, fixedInner, fixedOuter, stateBuf);
      for (let j = 0; j < 8; j++) tWords[j] ^= stateBuf[j];
      if (iter % 100_000 === 0) {
        onProgress?.(iter, Date.now() - startMs);
      }
      if (iter % yieldEvery === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }
    writeWordsToBlockBE(tWords, blockDigest);
    const offset = (blockIdx - 1) * 32;
    dk.set(blockDigest.subarray(0, Math.min(32, keyLen - offset)), offset);
  }
  return dk;
}

// --- AES-256-GCM (NIST FIPS 197 + SP 800-38D) ---

const SBOX = new Uint8Array([
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
]);

const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80];
const xtime = (x: number): number => ((x << 1) ^ ((x & 0x80) ? 0x1b : 0)) & 0xff;

function expandAes256Key(key: Uint8Array): Uint8Array {
  if (key.length !== 32) throw new Error('AES-256 requires a 32-byte key');
  const roundKeys = new Uint8Array(240);
  roundKeys.set(key);
  let bytesGenerated = 32;
  let rconIdx = 0;
  const temp = new Uint8Array(4);
  while (bytesGenerated < 240) {
    temp.set(roundKeys.subarray(bytesGenerated - 4, bytesGenerated));
    if (bytesGenerated % 32 === 0) {
      const t0 = temp[0];
      temp[0] = SBOX[temp[1]] ^ RCON[rconIdx++];
      temp[1] = SBOX[temp[2]];
      temp[2] = SBOX[temp[3]];
      temp[3] = SBOX[t0];
    } else if (bytesGenerated % 32 === 16) {
      for (let i = 0; i < 4; i++) temp[i] = SBOX[temp[i]];
    }
    for (let i = 0; i < 4; i++) {
      roundKeys[bytesGenerated] = roundKeys[bytesGenerated - 32] ^ temp[i];
      bytesGenerated++;
    }
  }
  return roundKeys;
}

function aes256EncryptBlock(input: Uint8Array, roundKeys: Uint8Array): Uint8Array {
  const s = new Uint8Array(input);
  for (let i = 0; i < 16; i++) s[i] ^= roundKeys[i];
  for (let round = 1; round <= 14; round++) {
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
    // ShiftRows
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    if (round < 14) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4;
        const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
        const xorAll = a0 ^ a1 ^ a2 ^ a3;
        s[i] = a0 ^ xorAll ^ xtime(a0 ^ a1);
        s[i + 1] = a1 ^ xorAll ^ xtime(a1 ^ a2);
        s[i + 2] = a2 ^ xorAll ^ xtime(a2 ^ a3);
        s[i + 3] = a3 ^ xorAll ^ xtime(a3 ^ a0);
      }
    }
    const rkOff = round * 16;
    for (let i = 0; i < 16; i++) s[i] ^= roundKeys[rkOff + i];
  }
  return s;
}

function gfMul128(x: Uint8Array, y: Uint8Array): Uint8Array {
  const z = new Uint8Array(16);
  const v = new Uint8Array(y);
  for (let i = 0; i < 128; i++) {
    if ((x[i >> 3] >> (7 - (i & 7))) & 1) {
      for (let b = 0; b < 16; b++) z[b] ^= v[b];
    }
    const lsb = v[15] & 1;
    for (let b = 15; b > 0; b--) v[b] = (v[b] >> 1) | ((v[b - 1] & 1) << 7);
    v[0] >>= 1;
    if (lsb) v[0] ^= 0xe1;
  }
  return z;
}

function ghash(h: Uint8Array, aad: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  let y: Uint8Array = new Uint8Array(16);
  const feedPadded = (data: Uint8Array) => {
    for (let off = 0; off < data.length; off += 16) {
      for (let j = 0; j < 16 && off + j < data.length; j++) y[j] ^= data[off + j];
      y = gfMul128(y, h);
    }
  };
  feedPadded(aad);
  feedPadded(ciphertext);
  const lenBlock = new Uint8Array(16);
  const lenView = new DataView(lenBlock.buffer);
  const aadBits = aad.length * 8;
  const ctBits = ciphertext.length * 8;
  lenView.setUint32(0, Math.floor(aadBits / 0x100000000), false);
  lenView.setUint32(4, aadBits >>> 0, false);
  lenView.setUint32(8, Math.floor(ctBits / 0x100000000), false);
  lenView.setUint32(12, ctBits >>> 0, false);
  for (let j = 0; j < 16; j++) y[j] ^= lenBlock[j];
  return gfMul128(y, h);
}

function inc32(counter: Uint8Array): void {
  for (let i = 15; i >= 12; i--) {
    counter[i] = (counter[i] + 1) & 0xff;
    if (counter[i] !== 0) break;
  }
}

export function aes256GcmEncrypt(
  key: Uint8Array,
  iv: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array = new Uint8Array(0)
): { ciphertext: Uint8Array; tag: Uint8Array } {
  if (iv.length !== GCM_IV_LEN) throw new Error('AES-GCM expects 12-byte IV');
  const rk = expandAes256Key(key);
  const h = aes256EncryptBlock(new Uint8Array(16), rk);
  const j0 = new Uint8Array(16);
  j0.set(iv);
  j0[15] = 1;

  const ctr = new Uint8Array(j0);
  const ciphertext = new Uint8Array(plaintext.length);
  for (let off = 0; off < plaintext.length; off += 16) {
    inc32(ctr);
    const keystream = aes256EncryptBlock(ctr, rk);
    const chunk = Math.min(16, plaintext.length - off);
    for (let j = 0; j < chunk; j++) ciphertext[off + j] = plaintext[off + j] ^ keystream[j];
  }
  const s = ghash(h, aad, ciphertext);
  const tagMask = aes256EncryptBlock(j0, rk);
  const tag = new Uint8Array(16);
  for (let i = 0; i < 16; i++) tag[i] = s[i] ^ tagMask[i];
  return { ciphertext, tag };
}

export function aes256GcmDecrypt(
  key: Uint8Array,
  iv: Uint8Array,
  ciphertext: Uint8Array,
  tag: Uint8Array,
  aad: Uint8Array = new Uint8Array(0)
): Uint8Array {
  if (iv.length !== GCM_IV_LEN) throw new Error('AES-GCM expects 12-byte IV');
  if (tag.length !== GCM_TAG_LEN) throw new Error('AES-GCM expects 16-byte authentication tag');
  const rk = expandAes256Key(key);
  const h = aes256EncryptBlock(new Uint8Array(16), rk);
  const j0 = new Uint8Array(16);
  j0.set(iv);
  j0[15] = 1;

  const s = ghash(h, aad, ciphertext);
  const tagMask = aes256EncryptBlock(j0, rk);
  let diff = 0;
  for (let i = 0; i < 16; i++) diff |= s[i] ^ tagMask[i] ^ tag[i];
  if (diff !== 0) {
    throw new Error('AES-256-GCM authentication tag verification failed');
  }

  const ctr = new Uint8Array(j0);
  const plaintext = new Uint8Array(ciphertext.length);
  for (let off = 0; off < ciphertext.length; off += 16) {
    inc32(ctr);
    const keystream = aes256EncryptBlock(ctr, rk);
    const chunk = Math.min(16, ciphertext.length - off);
    for (let j = 0; j < chunk; j++) plaintext[off + j] = ciphertext[off + j] ^ keystream[j];
  }
  return plaintext;
}
