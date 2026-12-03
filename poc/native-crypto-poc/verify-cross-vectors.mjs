import crypto from 'node:crypto';
import fs from 'node:fs';
import ts from 'typescript';
import { pbkdf2 as noblePbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { gcm as nobleGcm } from '@noble/ciphers/aes.js';

function loadTsModule(tsPath) {
  const source = fs.readFileSync(tsPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('exports', 'require', 'module', transpiled);
  fn(mod.exports, () => {
    throw new Error('Unexpected require');
  }, mod);
  return mod.exports;
}

const vectors = loadTsModule(new URL('./src/testVectors.ts', import.meta.url));
const portable = loadTsModule(new URL('./src/pocPortableCrypto.ts', import.meta.url));

console.log('--- Computing & Verifying Canonical OpenSSL Vectors (Node ' + process.version + ') ---');

for (const vec of vectors.PBKDF2_VECTORS) {
  const passBytes = Buffer.from(vec.passphrase, 'utf8');
  const salt = Buffer.from(vec.saltHex, 'hex');

  const tOssl0 = Date.now();
  const osslKey = crypto.pbkdf2Sync(passBytes, salt, vec.iterations, 32, 'sha256').toString('hex');
  const osslMs = Date.now() - tOssl0;

  const tTs0 = Date.now();
  const tsKey = Buffer.from(portable.pbkdf2HmacSha256(passBytes, salt, vec.iterations, 32)).toString('hex');
  const tsMs = Date.now() - tTs0;

  const tNoble0 = Date.now();
  const nobleKey = Buffer.from(noblePbkdf2(nobleSha256, passBytes, salt, { c: vec.iterations, dkLen: 32 })).toString('hex');
  const nobleMs = Date.now() - tNoble0;

  console.log(`PBKDF2 [${vec.name}]:`);
  console.log(`  OpenSSL (${osslMs} ms): ${osslKey}`);
  console.log(`  Pure-TS (${tsMs} ms): ${tsKey}`);
  console.log(`  @noble  (${nobleMs} ms): ${nobleKey}`);

  if (osslKey !== tsKey || osslKey !== nobleKey) {
    throw new Error(`PBKDF2 mismatch for ${vec.name}`);
  }
  if (osslKey !== vec.expectedKeyHex) {
    throw new Error(`testVectors.ts expectedKeyHex mismatch! Update expectedKeyHex=${osslKey}`);
  }
}

const gcmVec = vectors.AES_GCM_VECTOR;
const gcmKey = Buffer.from(gcmVec.keyHex, 'hex');
const gcmIv = Buffer.from(gcmVec.ivHex, 'hex');
const gcmAad = Buffer.from(gcmVec.aadHex, 'hex');
const gcmPt = Buffer.from(gcmVec.plaintextHex, 'hex');

const cipher = crypto.createCipheriv('aes-256-gcm', gcmKey, gcmIv);
cipher.setAAD(gcmAad);
const osslCt = Buffer.concat([cipher.update(gcmPt), cipher.final()]).toString('hex');
const osslTag = cipher.getAuthTag().toString('hex');

const tsSealed = portable.aes256GcmEncrypt(gcmKey, gcmIv, gcmPt, gcmAad);
const tsCt = Buffer.from(tsSealed.ciphertext).toString('hex');
const tsTag = Buffer.from(tsSealed.tag).toString('hex');

const nobleCombined = nobleGcm(gcmKey, gcmIv, gcmAad).encrypt(gcmPt);
const nobleCt = Buffer.from(nobleCombined.subarray(0, gcmPt.length)).toString('hex');
const nobleTag = Buffer.from(nobleCombined.subarray(gcmPt.length)).toString('hex');

console.log('AES-256-GCM:');
console.log(`  OpenSSL CT=${osslCt} TAG=${osslTag}`);
console.log(`  Pure-TS CT=${tsCt} TAG=${tsTag}`);
console.log(`  @noble  CT=${nobleCt} TAG=${nobleTag}`);

if (osslCt !== tsCt || osslCt !== nobleCt || osslTag !== tsTag || osslTag !== nobleTag) {
  throw new Error('AES-256-GCM mismatch across OpenSSL / Pure-TS / @noble');
}
if (osslCt !== gcmVec.expectedCiphertextHex || osslTag !== gcmVec.expectedTagHex) {
  throw new Error(`testVectors.ts AES mismatch! Update CT=${osslCt} TAG=${osslTag}`);
}

console.log('HOST_CROSS_VECTOR_PASS');
