# Native Cryptography Benchmark Results — RUVILO (Step 7.3)

**Execution Date:** `2026-12-03`  
**Branch:** `dev`  
**Test Device:** Physical **OPPO A16 (`CPH2269`, Android `12` / API `31`, `arm64-v8a`, Serial `LRDYR8SKTW6HFE4D`)**  
**Benchmark Workspace:** `poc/native-crypto-poc/` ([benchmarkRunner.ts](file:///d:/learning/RUVILO/poc/native-crypto-poc/src/benchmarkRunner.ts), [RuviloNativeCryptoModule.kt](file:///d:/learning/RUVILO/poc/native-crypto-poc/modules/ruvilo-native-crypto/android/src/main/java/com/ruvilo/nativecrypto/RuviloNativeCryptoModule.kt))  
**Decision Gate Outcome:** **`OUTCOME B — Android Verified (`Coexistence`, `Test A`–`Test D` `PASS`); iOS Compile & Runtime `NOT TESTED` (Windows Host)`**

---

## 1. Build, Packaging & Installation Metrics (`arm64-v8a`)

| Metric | Observed Measurement (`poc/native-crypto-poc`) |
|---|---|
| **Prebuild Command** | `npx expo prebuild --platform android --clean --no-install` → **`PREBUILD_EXIT=0`** |
| **Dual Build (`assembleDebug` + `assembleRelease`)** | Cold C++/Nitro/OpenSSL build ran ~`600s` + resumed `645.45s` (`GRADLE_EXIT=0`); incremental Release rebuild (`assembleRelease`) **`123s` (`2m 3s`)** |
| **Debug APK Size (`arm64-v8a`)** | **`61,174,454` bytes (`58.3 MB`)** |
| **Release APK Size (`arm64-v8a`)** | **`41,969,807` bytes (`40.0 MB`)** |
| **Native `.so` Libraries Packaged (Debug & Release)** | `lib/arm64-v8a/libNitroModules.so`, `lib/arm64-v8a/libQuickCrypto.so`, `lib/arm64-v8a/libcrypto.so`, `lib/arm64-v8a/libexpo-sqlite.so` |
| **USB Install (`adb install --no-streaming -r`)** | **`Success`** (`46.4 MB/s`, `41,969,807` bytes in `0.863 s`) |
| **Cold Launch (`am start -W -S`)** | `TotalTime: 2141 ms`, `WaitTime: 2234 ms` |
| **SQLCipher + Native Crypto Coexistence** | **`PASS`** — `PRAGMA cipher_version = 4.7.0 community`, `QuickCrypto` + `RuviloNativeCrypto` + `expo-crypto` all initialized (`jvmUsed=15.1/384MB`, `nativeHeap=15.4MB`) |

---

## 2. Test A — PBKDF2-HMAC-SHA256 (`600,000` Iterations, 128-bit Salt, 256-bit Key)

| Implementation | Platform / Runtime | 5 Individual Runs (ms) | Median (ms) | Speedup vs Step 7.2B Pure-TS (`256,534 ms`) | UI Thread Responsiveness (`jsMaxGap`) | Status |
|---|---|---|---|---|---|---|
| **`react-native-quick-crypto@1.1.10`** (`pbkdf2` async) | OPPO A16 (`Nitro` + C `fastpbkdf2`, Release `-O2`) | `134`, `102`, `98`, `99`, `97` | **`99 ms`** | **`~2,591×`** faster | **`70 ms`** *(responsive; off JS thread)* | **`PASS`** |
| **Custom Expo Module `RuviloNativeCrypto`** (`pbkdf2Sha256Async`) | OPPO A16 (`Android JCA SecretKeyFactory`) | `2619`, `2610`, `2636`, `2630`, `2608` | **`2,619 ms`** | **`~98×`** faster | **`71 ms`** *(responsive; coroutine pool)* | **`PASS`** |
| **`expo-crypto@55.0.19`** | OPPO A16 | N/A | **N/A** | Unsupported | N/A | **Not Supported** |
| **`@noble/hashes@2.4.0`** | Host Node.js `v22.23.5` (V8 JIT) | `846`, `847` | **`846.5 ms`** | Slower than inlined pure-TS (`518–521 ms` in V8) | Blocks caller thread | Host reference only |
| **Pure TypeScript** (`pocPortableCrypto.ts`) | OPPO A16 (Step 7.2B, Hermes) / Host Node `v22.23.5` | `256,534 ms` (phone single-slot) / `501–521 ms` (Node) | `~256,534 ms` *(phone)* | `1×` (Baseline) | Blocks JS thread unless yielded | Step 7.2B baseline |

---

## 3. Test B — AES-256-GCM Throughput, Integrity & Memory (`1 MB`, `10 MB`, `50 MB`)

Every run used a fresh 256-bit CSPRNG key, 96-bit CSPRNG IV, `RVBAK_V1_BENCH_AAD` AAD, 16-byte authentication tag, and **100% byte-for-byte plaintext verification**.

### Tamper & Auth Tag Rejection (`1 MB` Payload)
- Modified ciphertext byte (`xor 0xff`) and corrupted 16-byte GCM authentication tag (`xor 0xff`) were **rejected by all three implementations** (`react-native-quick-crypto`, `RuviloNativeCrypto`, `expo-crypto@55.0.19`) → **`PASS`**.

### Payload Benchmark Table (OPPO A16 Physical Device)

| Payload Size | Implementation | Encrypt Time & Throughput | Decrypt Time & Throughput | Post-Op Heap (`jvmMax=384MB`) | Status |
|---|---|---|---|---|---|
| **`1 MB`** (`1,048,576` B) | **`react-native-quick-crypto`** | **`10 ms`** (`100.0 MB/s`) | **`5 ms`** (`200.0 MB/s`) | `jvmUsed=10.3MB`, `nativeHeap=29.0MB` (`deltaNative=+2.0MB`) | **`PASS`** |
| **`1 MB`** | **`RuviloNativeCrypto` (JCA)** | **`15 ms`** (`66.7 MB/s`) | **`14 ms`** (`71.4 MB/s`) | `jvmUsed=16.3MB`, `nativeHeap=31.0MB` (`deltaJvm=+6.0MB`) | **`PASS`** |
| **`1 MB`** | **`expo-crypto@55.0.19`** | **`22 ms`** (`45.5 MB/s`) | **`19 ms`** (`52.6 MB/s`) | `jvmUsed=23.4MB`, `nativeHeap=30.0MB` (`deltaJvm=+7.1MB`) | **`PASS`** |
| **`10 MB`** (`10,485,760` B) | **`react-native-quick-crypto`** | **`63 ms`** (`158.7 MB/s`) | **`40 ms`** (`250.0 MB/s`) | `jvmUsed=23.6MB`, `nativeHeap=71.6MB` (`deltaNative=+31.5MB`) | **`PASS`** |
| **`10 MB`** | **`RuviloNativeCrypto` (JCA)** | **`126 ms`** (`79.4 MB/s`) | **`103 ms`** (`97.1 MB/s`) | `jvmUsed=28.4MB`, `nativeHeap=57.6MB` (`deltaJvm=+4.8MB`) | **`PASS`** |
| **`10 MB`** | **`expo-crypto@55.0.19`** | **`101 ms`** (`99.0 MB/s`) | **`94 ms`** (`106.4 MB/s`) | `jvmUsed=47.4MB`, `nativeHeap=35.6MB` (`deltaJvm=+19.0MB`) | **`PASS`** |
| **`50 MB`** (`52,428,800` B) | **`react-native-quick-crypto`** | **`308 ms`** (`162.3 MB/s`) | **`207 ms`** (`241.5 MB/s`) | `jvmUsed=18.0MB`, `nativeHeap=260.2MB` (`deltaNative=+168.7MB`) | **`PASS`** |
| **`50 MB`** | **`RuviloNativeCrypto` (JCA)** | **`425 ms`** (`117.6 MB/s`) | **`438 ms`** (`114.2 MB/s`) | `jvmUsed=167.7MB`, `nativeHeap=372.0MB` (`deltaJvm=+149.7MB`) | **`PASS`** |
| **`50 MB`** | **`expo-crypto@55.0.19`** | **`405 ms`** (`123.5 MB/s`) | **`450 ms`** (`111.1 MB/s`) | `jvmUsed=57.8MB`, `nativeHeap=240.1MB` | **`PASS`** |

**Process Memory Snapshot (`adb shell dumpsys meminfo com.ruvilo.nativecryptopoc`, during sequential `50 MB` run):**  
`TOTAL PSS: 803,886 KB` (`TOTAL RSS: 832,426 KB`, `Native Heap: 316,772 KB`, `Java Heap: 370,428 KB`). All in-memory 50 MB encryptions succeeded cleanly under the `384 MB` ART ceiling, though `50 MB` in-memory `ByteArray`/`ArrayBuffer` copies significantly increase heap pressure—confirming production `.rvbak` encryption for large attachment backups should stream chunks rather than allocating multi-50 MB buffers in JS/JVM heap.

---

## 4. Test C — Secure Random Generation Verification

| API | Platform CSPRNG Source | 256-bit Key Output | 128-bit Salt Output | Status |
|---|---|---|---|---|
| `QuickCrypto.randomBytes` | OpenSSL `RAND_bytes` | `32` bytes, distinct samples verified | `16` bytes verified | **`PASS`** |
| `expo-crypto.getRandomValues` | Android `java.security.SecureRandom` *(iOS `SecRandomCopyBytes` per SDK source, `NOT TESTED`)* | `32` bytes, distinct samples verified | `16` bytes verified | **`PASS`** *(Android)* |
| `RuviloNativeCrypto.randomBytes` | Android `java.security.SecureRandom` *(iOS `SecRandomCopyBytes`, `NOT TESTED`)* | `32` bytes, distinct samples verified | `16` bytes verified | **`PASS`** *(Android)* |

---

## 5. Test D — Cross-Implementation Bit-for-Bit Test Vectors

Verified against identical canonical vectors ([testVectors.ts](file:///d:/learning/RUVILO/poc/native-crypto-poc/src/testVectors.ts)) via [verify-cross-vectors.mjs](file:///d:/learning/RUVILO/poc/native-crypto-poc/verify-cross-vectors.mjs) (`VECTORS_EXIT=0`) on host AND `benchmarkRunner.ts` on OPPO A16:

| Vector | Implementations Verified Bit-for-Bit | Result Digest / Ciphertext Prefix | Status |
|---|---|---|---|
| PBKDF2 ASCII (`600,000` iters) | Node OpenSSL == Pure-TS == `@noble/hashes` == `QuickCrypto` (phone) == `RuviloNativeCrypto` JCA (phone) | `47691123d7796cc380f8cc88125e6da15d9926ba13e19b482f1740011568b2a3` | **`PASS`** |
| PBKDF2 Unicode UTF-8 `₹_🔒` (`600,000` iters) | Node OpenSSL == Pure-TS == `@noble/hashes` == `QuickCrypto` (phone) == `RuviloNativeCrypto` JCA (phone) | `63e3d32703ea6e5b5a871d98f016c7d1b13468da67395ec4b96da6b83922293f` | **`PASS`** |
| AES-256-GCM (`96b` IV + `AAD` + `128b` tag + cross-decrypt) | Node OpenSSL == Pure-TS == `@noble/ciphers` == `QuickCrypto` (phone) == `RuviloNativeCrypto` JCA (phone) == `expo-crypto` (phone) | `CT=4fb8b522935e7078...`, `TAG=7a22b9f886bf293d...` | **`PASS`** |
| SHA-256 (`RUVILO_SNAPSHOT_PAYLOAD_2026`) | `QuickCrypto` == `RuviloNativeCrypto` == `expo-crypto` | `bbbcae8fa7b6fdbb...` | **`PASS`** |
