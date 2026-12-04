jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {},
}));

import { FlagSecureController } from '@infra/security/FlagSecureService';

describe('FlagSecureController', () => {
  test('activates FLAG_SECURE across stacked sensitive screens only when flagSecureEnabled is true', async () => {
    const calls: boolean[] = [];
    const controller = new FlagSecureController(() => ({
      async setFlagSecureEnabled(enabled: boolean) {
        calls.push(enabled);
      },
    }));

    // App lock opens while preference defaults to true
    await controller.setScreenProtected('app-lock', true);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(calls).toEqual([true]);

    // Salary slip opens underneath/stacked -> FLAG_SECURE remains active cleanly without redundant toggle
    await controller.setScreenProtected('salary-slip', true);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(calls).toEqual([true]);

    // Unlocking app lock keeps FLAG_SECURE active while salary-slip is still mounted
    await controller.setScreenProtected('app-lock', false);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(calls).toEqual([true]);

    // User toggles flagSecureEnabled off in Settings -> clears immediately
    await controller.syncPreference(false);
    expect(controller.isEffectiveSecureEnabled).toBe(false);
    expect(calls).toEqual([true, false]);

    // Re-enabling preference while salary-slip is still open restores protection
    await controller.syncPreference(true);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(calls).toEqual([true, false, true]);

    // Leaving salary-slip clears native FLAG_SECURE
    await controller.setScreenProtected('salary-slip', false);
    expect(controller.isEffectiveSecureEnabled).toBe(false);
    expect(calls).toEqual([true, false, true, false]);
  });
});
