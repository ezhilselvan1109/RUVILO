const fs = require('node:fs/promises');
const path = require('node:path');
const {
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require('expo/config-plugins');

/**
 * Idempotent Expo config plugin registering `RuviloGoogleAuth` native Android module
 * backed by Google Play Services `Identity.getAuthorizationClient(activity).authorize(...)`
 * strictly for `https://www.googleapis.com/auth/drive.appdata` (`ADR-010` 2026 update).
 *
 * - Zero `client_secret`
 * - Zero browser redirects / Chrome Custom Tabs / custom URI schemes
 * - Zero `openid`, `profile`, or `email` scopes
 * - Survives `npx expo prebuild --platform android --clean`
 */
const GRADLE_MARKER_START = '// @ruvilo/google-drive-auth-start';
const GRADLE_MARKER_END = '// @ruvilo/google-drive-auth-end';
const MAIN_APP_MARKER = '// @ruvilo/google-drive-auth';

const GRADLE_SNIPPET = `${GRADLE_MARKER_START}
dependencies {
    implementation("com.google.android.gms:play-services-auth:21.3.0")
}
${GRADLE_MARKER_END}`;

function buildGoogleDriveAuthModuleKt(packageName) {
  return `package ${packageName}

import android.app.Activity
import android.content.Intent
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.google.android.gms.auth.GoogleAuthUtil
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope

class GoogleDriveAuthModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val RC_AUTHORIZE_DRIVE = 9412
    private const val DRIVE_APPDATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata"
  }

  private val lock = Any()
  private var pendingAuthPromise: Promise? = null

  private val activityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?
    ) {
      if (requestCode != RC_AUTHORIZE_DRIVE) return

      val promise: Promise?
      synchronized(lock) {
        promise = pendingAuthPromise
        pendingAuthPromise = null
      }
      if (promise == null) return

      if (resultCode == Activity.RESULT_CANCELED) {
        promise.reject(
          "E_CANCELLED",
          "Google Drive authorization was cancelled before completion."
        )
        return
      }

      if (resultCode != Activity.RESULT_OK) {
        promise.reject(
          "E_AUTH_FAILED",
          "Google Drive authorization did not complete (resultCode=\$resultCode)."
        )
        return
      }

      try {
        val result = Identity.getAuthorizationClient(activity)
          .getAuthorizationResultFromIntent(data)
        resolveAuthorizationResult(result, promise)
      } catch (e: ApiException) {
        promise.reject(
          "E_API_\${e.statusCode}",
          mapApiExceptionMessage(e)
        )
      } catch (t: Throwable) {
        promise.reject("E_AUTH_FAILED", t.message ?: "Failed to parse authorization result.", t)
      }
    }
  }

  init {
    reactContext.addActivityEventListener(activityEventListener)
  }

  override fun invalidate() {
    reactApplicationContext.removeActivityEventListener(activityEventListener)
    synchronized(lock) {
      pendingAuthPromise?.reject("E_CANCELLED", "Google Drive authorization aborted on module teardown.")
      pendingAuthPromise = null
    }
    super.invalidate()
  }

  override fun getName(): String = "RuviloGoogleAuth"

  @ReactMethod
  fun isPlayServicesAvailable(promise: Promise) {
    try {
      val code = GoogleApiAvailability.getInstance()
        .isGooglePlayServicesAvailable(reactApplicationContext)
      promise.resolve(code == ConnectionResult.SUCCESS)
    } catch (t: Throwable) {
      promise.reject("E_PLAY_SERVICES", t.message, t)
    }
  }

  @ReactMethod
  fun authorizeDriveAppData(interactive: Boolean, promise: Promise) {
    val availability = GoogleApiAvailability.getInstance()
      .isGooglePlayServicesAvailable(reactApplicationContext)
    if (availability != ConnectionResult.SUCCESS) {
      promise.reject(
        "E_PLAY_SERVICES_UNAVAILABLE",
        "Google Play Services is unavailable or requires update (code=\$availability)."
      )
      return
    }

    val currentAct = reactApplicationContext.currentActivity
    if (interactive && currentAct == null) {
      promise.reject(
        "E_NO_ACTIVITY",
        "Cannot prompt for Google Drive authorization without an active Android screen."
      )
      return
    }

    val request = AuthorizationRequest.Builder()
      .setRequestedScopes(listOf(Scope(DRIVE_APPDATA_SCOPE)))
      .build()

    val client = if (currentAct != null) {
      Identity.getAuthorizationClient(currentAct)
    } else {
      Identity.getAuthorizationClient(reactApplicationContext)
    }

    client.authorize(request)
      .addOnSuccessListener { result ->
        if (result.hasResolution()) {
          if (!interactive) {
            promise.reject(
              "E_NEEDS_REAUTH",
              "Google Drive authorization requires user consent."
            )
            return@addOnSuccessListener
          }

          val activity = reactApplicationContext.currentActivity
          val pendingIntent = result.pendingIntent
          if (activity == null || pendingIntent == null) {
            promise.reject(
              "E_NO_ACTIVITY",
              "Unable to launch Google Drive consent dialog."
            )
            return@addOnSuccessListener
          }

          synchronized(lock) {
            if (pendingAuthPromise != null) {
              promise.reject(
                "E_IN_PROGRESS",
                "Another Google Drive authorization request is already active."
              )
              return@addOnSuccessListener
            }
            pendingAuthPromise = promise
          }

          UiThreadUtil.runOnUiThread {
            try {
              activity.startIntentSenderForResult(
                pendingIntent.intentSender,
                RC_AUTHORIZE_DRIVE,
                null,
                0,
                0,
                0
              )
            } catch (t: Throwable) {
              synchronized(lock) {
                pendingAuthPromise = null
              }
              promise.reject(
                "E_RESOLUTION_LAUNCH",
                "Failed to launch Google Drive authorization prompt.",
                t
              )
            }
          }
        } else {
          resolveAuthorizationResult(result, promise)
        }
      }
      .addOnFailureListener { e ->
        if (e is ApiException) {
          val code = if (e.statusCode == CommonStatusCodes.SIGN_IN_REQUIRED) {
            "E_NEEDS_REAUTH"
          } else {
            "E_API_\${e.statusCode}"
          }
          promise.reject(code, mapApiExceptionMessage(e))
        } else {
          promise.reject(
            "E_AUTH_FAILED",
            e.message ?: "Google Play Services authorization request failed.",
            e
          )
        }
      }
  }

  @ReactMethod
  fun clearToken(accessToken: String, promise: Promise) {
    if (accessToken.isBlank()) {
      promise.resolve(true)
      return
    }
    Thread {
      try {
        GoogleAuthUtil.clearToken(reactApplicationContext, accessToken)
        promise.resolve(true)
      } catch (_: Throwable) {
        promise.resolve(false)
      }
    }.start()
  }

  private fun resolveAuthorizationResult(result: AuthorizationResult, promise: Promise) {
    val token = result.accessToken
    if (token.isNullOrBlank()) {
      promise.reject(
        "E_EMPTY_TOKEN",
        "Google Drive authorization succeeded but returned no access token."
      )
      return
    }
    val payload = Arguments.createMap()
    payload.putString("accessToken", token)
    val scopesArray = Arguments.createArray()
    result.grantedScopes.forEach { scopeUri ->
      scopesArray.pushString(scopeUri)
    }
    payload.putArray("grantedScopes", scopesArray)
    promise.resolve(payload)
  }

  private fun mapApiExceptionMessage(e: ApiException): String {
    return when (e.statusCode) {
      CommonStatusCodes.CANCELED -> "Google Drive authorization was cancelled before completion."
      CommonStatusCodes.NETWORK_ERROR -> "Network error while contacting Google Play Services."
      CommonStatusCodes.DEVELOPER_ERROR ->
        "Google OAuth client configuration mismatch (package com.ruvilo.app / SHA-1) [DEVELOPER_ERROR 10]."
      CommonStatusCodes.SIGN_IN_REQUIRED ->
        "Google Drive authorization expired or requires user consent [SIGN_IN_REQUIRED 4]."
      else -> "Google authorization failed cleanly (status=\${e.statusCode})."
    }
  }
}
`;
}

function buildGoogleDriveAuthPackageKt(packageName) {
  return `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class GoogleDriveAuthPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(GoogleDriveAuthModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

function withGoogleDriveAuthGradle(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error(`Expected Groovy build.gradle, received ${mod.modResults.language}`);
    }
    if (mod.modResults.contents.includes(GRADLE_MARKER_START)) {
      return mod;
    }
    mod.modResults.contents = `${mod.modResults.contents.trimEnd()}\n\n${GRADLE_SNIPPET}\n`;
    return mod;
  });
}

function withGoogleDriveAuthSources(config) {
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
        path.join(targetDir, 'GoogleDriveAuthModule.kt'),
        buildGoogleDriveAuthModuleKt(packageName),
        'utf8'
      );
      await fs.writeFile(
        path.join(targetDir, 'GoogleDriveAuthPackage.kt'),
        buildGoogleDriveAuthPackageKt(packageName),
        'utf8'
      );
      return mod;
    },
  ]);
}

function withGoogleDriveAuthRegistration(config) {
  return withMainApplication(config, (mod) => {
    if (mod.modResults.language !== 'kt') {
      throw new Error(`Expected Kotlin MainApplication, received ${mod.modResults.language}`);
    }
    const contents = mod.modResults.contents;
    if (contents.includes('GoogleDriveAuthPackage()') || contents.includes(MAIN_APP_MARKER)) {
      return mod;
    }
    const anchor = 'PackageList(this).packages.apply {';
    if (!contents.includes(anchor)) {
      throw new Error('Could not locate PackageList(this).packages.apply in MainApplication.kt');
    }
    mod.modResults.contents = contents.replace(
      anchor,
      `${anchor}\n          ${MAIN_APP_MARKER}\n          add(GoogleDriveAuthPackage())`
    );
    return mod;
  });
}

module.exports = function withGoogleDriveAuth(config) {
  config = withGoogleDriveAuthGradle(config);
  config = withGoogleDriveAuthSources(config);
  config = withGoogleDriveAuthRegistration(config);
  return config;
};
