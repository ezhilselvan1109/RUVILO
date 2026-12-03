package com.ruvilo.nativecrypto

import android.os.Debug
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

class RuviloNativeCryptoModule : Module() {
  // BoringSSL /dev/urandom-backed CSPRNG on Android API 26+
  private val secureRandom by lazy { SecureRandom() }

  override fun definition() = ModuleDefinition {
    Name("RuviloNativeCrypto")

    Function("getMemoryStats") {
      val rt = Runtime.getRuntime()
      mapOf(
        "jvmUsedMb" to ((rt.totalMemory() - rt.freeMemory()) / (1024.0 * 1024.0)),
        "jvmMaxMb" to (rt.maxMemory() / (1024.0 * 1024.0)),
        "nativeHeapAllocatedMb" to (Debug.getNativeHeapAllocatedSize() / (1024.0 * 1024.0))
      )
    }

    Function("randomBytes") { length: Int ->
      if (length < 0 || length > 1024 * 1024) {
        throw IllegalArgumentException("Invalid randomBytes length: $length")
      }
      val bytes = ByteArray(length)
      secureRandom.nextBytes(bytes)
      bytes
    }

    AsyncFunction("pbkdf2Sha256Async") { passwordUtf8: ByteArray, salt: ByteArray, iterations: Int, keyLen: Int ->
      if (iterations < 1 || keyLen < 1) {
        throw IllegalArgumentException("Invalid PBKDF2 arguments")
      }
      val passwordStr = String(passwordUtf8, Charsets.UTF_8)
      val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
      val spec = PBEKeySpec(passwordStr.toCharArray(), salt, iterations, keyLen * 8)
      try {
        factory.generateSecret(spec).encoded
      } finally {
        spec.clearPassword()
      }
    }

    AsyncFunction("sha256Async") { data: ByteArray ->
      MessageDigest.getInstance("SHA-256").digest(data)
    }

    AsyncFunction("aesGcmEncryptAsync") { key: ByteArray, iv: ByteArray, aad: ByteArray?, plaintext: ByteArray ->
      if (key.size != 32) {
        throw IllegalArgumentException("AES-256-GCM requires a 32-byte key (got ${key.size})")
      }
      if (iv.size != 12) {
        throw IllegalArgumentException("AES-256-GCM requires a 12-byte IV (got ${iv.size})")
      }
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      val keySpec = SecretKeySpec(key, "AES")
      val gcmSpec = GCMParameterSpec(128, iv)
      cipher.init(Cipher.ENCRYPT_MODE, keySpec, gcmSpec)
      if (aad != null && aad.isNotEmpty()) {
        cipher.updateAAD(aad)
      }
      val output = cipher.doFinal(plaintext)
      val ctLen = output.size - 16
      val ciphertext = output.copyOfRange(0, ctLen)
      val tag = output.copyOfRange(ctLen, output.size)
      mapOf(
        "ciphertext" to ciphertext,
        "tag" to tag
      )
    }

    AsyncFunction("aesGcmDecryptAsync") { key: ByteArray, iv: ByteArray, aad: ByteArray?, ciphertext: ByteArray, tag: ByteArray ->
      if (key.size != 32) {
        throw IllegalArgumentException("AES-256-GCM requires a 32-byte key (got ${key.size})")
      }
      if (iv.size != 12) {
        throw IllegalArgumentException("AES-256-GCM requires a 12-byte IV (got ${iv.size})")
      }
      if (tag.size != 16) {
        throw IllegalArgumentException("AES-256-GCM requires a 16-byte authentication tag (got ${tag.size})")
      }
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      val keySpec = SecretKeySpec(key, "AES")
      val gcmSpec = GCMParameterSpec(128, iv)
      cipher.init(Cipher.DECRYPT_MODE, keySpec, gcmSpec)
      if (aad != null && aad.isNotEmpty()) {
        cipher.updateAAD(aad)
      }
      val combined = ByteArray(ciphertext.size + tag.size)
      System.arraycopy(ciphertext, 0, combined, 0, ciphertext.size)
      System.arraycopy(tag, 0, combined, ciphertext.size, tag.size)
      cipher.doFinal(combined)
    }
  }
}
