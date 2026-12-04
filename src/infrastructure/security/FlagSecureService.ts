import { useEffect } from 'react';
import { NativeModules, Platform } from 'react-native';

export interface NativeFlagSecureBridge {
  setFlagSecureEnabled(enabled: boolean): Promise<unknown>;
}

function getDefaultNativeBridge(): NativeFlagSecureBridge | null {
  if (Platform.OS !== 'android') {
    return null;
  }
  const mod = NativeModules?.RuviloFlagSecure as NativeFlagSecureBridge | undefined;
  if (!mod || typeof mod.setFlagSecureEnabled !== 'function') {
    return null;
  }
  return mod;
}

/**
 * Coordinates Android `WindowManager.LayoutParams.FLAG_SECURE` across stacked sensitive
 * screens (`SCR-16` Salary Slip and `SCR-03` App Lock) while respecting `flagSecureEnabled`
 * preference in `ApplicationSettingsRepository` (`W3-F7-Q4`).
 */
export class FlagSecureController {
  private preferenceEnabled = true;
  private readonly activeScreenKeys = new Set<string>();
  private lastAppliedNativeState: boolean | null = null;

  constructor(
    private readonly resolveNativeBridge: () => NativeFlagSecureBridge | null = getDefaultNativeBridge
  ) {}

  get isEffectiveSecureEnabled(): boolean {
    return this.preferenceEnabled && this.activeScreenKeys.size > 0;
  }

  get activeProtectedScreens(): readonly string[] {
    return Array.from(this.activeScreenKeys);
  }

  async syncPreference(flagSecureEnabled: boolean): Promise<boolean> {
    this.preferenceEnabled = Boolean(flagSecureEnabled);
    return this.applyNativeState();
  }

  async setScreenProtected(screenKey: string, active: boolean): Promise<boolean> {
    if (active) {
      this.activeScreenKeys.add(screenKey);
    } else {
      this.activeScreenKeys.delete(screenKey);
    }
    return this.applyNativeState();
  }

  private async applyNativeState(): Promise<boolean> {
    const desired = this.isEffectiveSecureEnabled;
    if (this.lastAppliedNativeState === desired) {
      return desired;
    }
    this.lastAppliedNativeState = desired;
    const bridge = this.resolveNativeBridge();
    if (!bridge) {
      return desired;
    }
    try {
      await bridge.setFlagSecureEnabled(desired);
    } catch {
      // Non-fatal fallback if activity window is temporarily detached during transition
      this.lastAppliedNativeState = null;
    }
    return desired;
  }
}

export const flagSecureController = new FlagSecureController();

export function syncFlagSecurePreference(flagSecureEnabled: boolean): Promise<boolean> {
  return flagSecureController.syncPreference(flagSecureEnabled);
}

/**
 * React hook activating `FLAG_SECURE` while a sensitive screen (`SCR-16` / `SCR-03`)
 * is active, restoring the window flag only once no sensitive screens remain active.
 */
export function useFlagSecureScreen(screenKey: string, active = true): void {
  useEffect(() => {
    if (!active) {
      flagSecureController.setScreenProtected(screenKey, false).catch(() => undefined);
      return;
    }
    flagSecureController.setScreenProtected(screenKey, true).catch(() => undefined);
    return () => {
      flagSecureController.setScreenProtected(screenKey, false).catch(() => undefined);
    };
  }, [screenKey, active]);
}
