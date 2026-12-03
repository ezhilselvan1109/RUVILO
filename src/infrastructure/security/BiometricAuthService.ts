import * as LocalAuthentication from 'expo-local-authentication';

export interface BiometricCapability {
  readonly hasHardware: boolean;
  readonly isEnrolled: boolean;
  readonly available: boolean;
}

export interface BiometricAuthResult {
  readonly success: boolean;
  readonly reason?: string;
}

export interface BiometricAuthPort {
  getCapability(): Promise<BiometricCapability>;
  authenticate(promptMessage: string): Promise<BiometricAuthResult>;
}

/**
 * Android platform biometric wrapper (`expo-local-authentication`).
 * Always sets `disableDeviceFallback: true` so fallback uses RUVILO's local PIN (`OD-009`).
 */
export class ExpoBiometricAuthService implements BiometricAuthPort {
  async getCapability(): Promise<BiometricCapability> {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = hasHardware ? await LocalAuthentication.isEnrolledAsync() : false;
      return {
        hasHardware,
        isEnrolled,
        available: hasHardware && isEnrolled,
      };
    } catch {
      return { hasHardware: false, isEnrolled: false, available: false };
    }
  }

  async authenticate(promptMessage: string): Promise<BiometricAuthResult> {
    try {
      const cap = await this.getCapability();
      if (!cap.available) {
        return {
          success: false,
          reason: 'Biometric authentication is not enrolled on this Android device.',
        };
      }
      const res = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: 'Use App PIN',
        disableDeviceFallback: true,
      });
      if (res.success) {
        return { success: true };
      }
      return {
        success: false,
        reason: res.error || 'Biometric verification was cancelled or did not match.',
      };
    } catch (err) {
      return {
        success: false,
        reason: err instanceof Error ? err.message : 'Biometric authentication error.',
      };
    }
  }
}
