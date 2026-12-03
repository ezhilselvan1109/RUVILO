const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Automated Expo config plugin resolving the expo-sqlite@55.0.20 Android
 * useSQLCipher packaging defect (expo-sqlite declares compileOnly OpenSSL
 * 3.3.2-1 without jniLibs, omitting libcrypto.so from generated APKs/AABs).
 *
 * Designed to survive `npx expo prebuild --clean` and operate consistently
 * for both debug and release variants.
 */
const OPENSSL_MARKER_START = '// @ruvilo/sqlcipher-openssl-start';
const OPENSSL_MARKER_END = '// @ruvilo/sqlcipher-openssl-end';

const GRADLE_SNIPPET = `${OPENSSL_MARKER_START}
configurations {
    ruviloOpensslPackage {
        transitive = false
    }
}

dependencies {
    if ((findProperty('expo.sqlite.useSQLCipher') ?: "") == "true") {
        implementation("io.github.ronickg:openssl:3.3.2-1")
        ruviloOpensslPackage("io.github.ronickg:openssl:3.3.2-1")
    }
}

if ((findProperty('expo.sqlite.useSQLCipher') ?: "") == "true") {
    def ruviloOpenSslJniDir = layout.buildDirectory.dir("generated/ruviloOpensslJniLibs")
    tasks.register("copyRuviloOpenSslJniLibs", Sync) {
        from({ configurations.ruviloOpensslPackage.collect { zipTree(it) } }) {
            include "prefab/modules/crypto/libs/android.*/libcrypto.so"
            eachFile { f ->
                def abi = f.relativePath.segments[4].replaceFirst("android.", "")
                f.path = "\$abi/libcrypto.so"
            }
            includeEmptyDirs = false
        }
        into ruviloOpenSslJniDir
    }
    tasks.named("preBuild").configure { dependsOn("copyRuviloOpenSslJniLibs") }
    android.sourceSets.main.jniLibs.srcDir(ruviloOpenSslJniDir)
}
${OPENSSL_MARKER_END}`;

function withSqlCipherOpenSsl(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error(`Expected Groovy build.gradle, received ${mod.modResults.language}`);
    }
    let contents = mod.modResults.contents;
    if (contents.includes(OPENSSL_MARKER_START)) {
      return mod;
    }
    contents = `${contents.trimEnd()}\n\n${GRADLE_SNIPPET}\n`;
    mod.modResults.contents = contents;
    return mod;
  });
}

module.exports = withSqlCipherOpenSsl;
