Pod::Spec.new do |s|
  s.name           = 'RuviloNativeCrypto'
  s.version        = '0.1.0'
  s.summary        = 'RUVILO PoC native cryptography module (CommonCrypto + CryptoKit)'
  s.description    = 'Custom Expo module for PBKDF2-HMAC-SHA256, AES-256-GCM, SHA-256, and SecRandomCopyBytes.'
  s.license        = 'MIT'
  s.author         = 'RUVILO'
  s.homepage       = 'https://github.com/ezhilselvan1109/RUVILO'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://github.com/ezhilselvan1109/RUVILO.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
