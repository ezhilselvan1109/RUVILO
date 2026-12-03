import ExpoModulesCore
import Foundation
import CommonCrypto
import CryptoKit
import Security

public class RuviloNativeCryptoModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RuviloNativeCrypto")

    Function("randomBytes") { (length: Int) -> Data in
      guard length >= 0 && length <= 1024 * 1024 else {
        throw Exception(name: "InvalidArgument", description: "Invalid randomBytes length: \(length)")
      }
      var data = Data(count: length)
      let status = data.withUnsafeMutableBytes { ptr in
        SecRandomCopyBytes(kSecRandomDefault, length, ptr.baseAddress!)
      }
      guard status == errSecSuccess else {
        throw Exception(name: "SecRandomError", description: "SecRandomCopyBytes failed: \(status)")
      }
      return data
    }

    AsyncFunction("pbkdf2Sha256Async") { (passwordUtf8: Data, salt: Data, iterations: Int, keyLen: Int) -> Data in
      guard iterations >= 1 && keyLen >= 1 else {
        throw Exception(name: "InvalidArgument", description: "Invalid PBKDF2 arguments")
      }
      var derived = Data(count: keyLen)
      let status = derived.withUnsafeMutableBytes { derivedPtr in
        salt.withUnsafeBytes { saltPtr in
          passwordUtf8.withUnsafeBytes { passPtr in
            CCKeyDerivationPBKDF(
              CCPBKDFAlgorithm(kCCPBKDF2),
              passPtr.bindMemory(to: Int8.self).baseAddress,
              passwordUtf8.count,
              saltPtr.bindMemory(to: UInt8.self).baseAddress,
              salt.count,
              CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
              UInt32(iterations),
              derivedPtr.bindMemory(to: UInt8.self).baseAddress,
              keyLen
            )
          }
        }
      }
      guard status == kCCSuccess else {
        throw Exception(name: "PBKDF2Error", description: "CCKeyDerivationPBKDF failed: \(status)")
      }
      return derived
    }

    AsyncFunction("sha256Async") { (data: Data) -> Data in
      let digest = SHA256.hash(data: data)
      return Data(digest)
    }

    AsyncFunction("aesGcmEncryptAsync") { (key: Data, iv: Data, aad: Data?, plaintext: Data) -> [String: Data] in
      let symmetricKey = SymmetricKey(data: key)
      let nonce = try AES.GCM.Nonce(data: iv)
      let sealed: AES.GCM.SealedBox
      if let aad = aad, !aad.isEmpty {
        sealed = try AES.GCM.seal(plaintext, using: symmetricKey, nonce: nonce, authenticating: aad)
      } else {
        sealed = try AES.GCM.seal(plaintext, using: symmetricKey, nonce: nonce)
      }
      return [
        "ciphertext": sealed.ciphertext,
        "tag": sealed.tag
      ]
    }

    AsyncFunction("aesGcmDecryptAsync") { (key: Data, iv: Data, aad: Data?, ciphertext: Data, tag: Data) -> Data in
      let symmetricKey = SymmetricKey(data: key)
      let nonce = try AES.GCM.Nonce(data: iv)
      let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertext, tag: tag)
      if let aad = aad, !aad.isEmpty {
        return try AES.GCM.open(box, using: symmetricKey, authenticating: aad)
      }
      return try AES.GCM.open(box, using: symmetricKey)
    }
  }
}
