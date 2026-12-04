const fs = require('node:fs/promises');
const path = require('node:path');
const { withDangerousMod, withMainApplication } = require('expo/config-plugins');

/**
 * Idempotent Expo config plugin registering RuviloFlagSecure native Android module
 * so sensitive screens (`SCR-16` Salary Slip & `SCR-03` App Lock) can enforce
 * `WindowManager.LayoutParams.FLAG_SECURE` dynamically per user preference (`W3-F7-Q4`).
 *
 * Survives `npx expo prebuild --platform android --clean`.
 */
const FLAG_SECURE_MARKER = '// @ruvilo/flag-secure';

function buildFlagSecureModuleKt(packageName) {
  return `package ${packageName}

import android.view.WindowManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

class FlagSecureModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "RuviloFlagSecure"

  @ReactMethod
  fun setFlagSecureEnabled(enabled: Boolean, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      try {
        val window = reactApplicationContext.currentActivity?.window
        if (window != null) {
          if (enabled) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
          } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
          }
          promise.resolve(enabled)
        } else {
          promise.resolve(false)
        }
      } catch (t: Throwable) {
        promise.reject("E_FLAG_SECURE", t.message, t)
      }
    }
  }
}
`;
}

function buildFlagSecurePackageKt(packageName) {
  return `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class FlagSecurePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(FlagSecureModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

function withFlagSecureSources(config) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const packageName = mod.android?.package || 'com.ruvilo.app';
      const packageRelPath = packageName.split('.').join(path.sep);
      const targetDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        packageRelPath
      );
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        path.join(targetDir, 'FlagSecureModule.kt'),
        buildFlagSecureModuleKt(packageName),
        'utf8'
      );
      await fs.writeFile(
        path.join(targetDir, 'FlagSecurePackage.kt'),
        buildFlagSecurePackageKt(packageName),
        'utf8'
      );
      return mod;
    },
  ]);
}

function withFlagSecureRegistration(config) {
  return withMainApplication(config, (mod) => {
    if (mod.modResults.language !== 'kt') {
      throw new Error(`Expected Kotlin MainApplication, received ${mod.modResults.language}`);
    }
    const contents = mod.modResults.contents;
    if (contents.includes('FlagSecurePackage()') || contents.includes(FLAG_SECURE_MARKER)) {
      return mod;
    }

    const anchor = 'PackageList(this).packages.apply {';
    if (!contents.includes(anchor)) {
      throw new Error('Could not locate PackageList(this).packages.apply in MainApplication.kt');
    }
    mod.modResults.contents = contents.replace(
      anchor,
      `${anchor}\n          ${FLAG_SECURE_MARKER}\n          add(FlagSecurePackage())`
    );
    return mod;
  });
}

function withFlagSecure(config) {
  return withFlagSecureRegistration(withFlagSecureSources(config));
}

module.exports = withFlagSecure;
