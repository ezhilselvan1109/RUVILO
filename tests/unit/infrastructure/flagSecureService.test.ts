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

  test('F11-T01 Gate G: handles reports-salary tab switches, nested SalarySlip, AppLock relock, pref toggle, and unmount cleanup', async () => {
    const calls: boolean[] = [];
    const controller = new FlagSecureController(() => ({
      async setFlagSecureEnabled(enabled: boolean) {
        calls.push(enabled);
      },
    }));

    // 1. Syncing boot preference before any screen opens initializes native state to false,
    //    then entering Reports -> Salary mode activates native shield
    await controller.syncPreference(true);
    await controller.setScreenProtected('reports-salary', true);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(controller.activeProtectedScreens).toEqual(['reports-salary']);
    expect(calls).toEqual([false, true]);

    // 2. Navigating from SCR-22 Salary Report -> SCR-16 SalarySlip (Option B nested protected screens)
    await controller.setScreenProtected('salary-slip', true);
    expect(controller.activeProtectedScreens).toEqual(['reports-salary', 'salary-slip']);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(calls).toEqual([false, true]); // No redundant native clear/add flicker

    // 3. Background relock overlays AppLock ('app-lock') -> unlock removes 'app-lock' without dropping slip/report
    await controller.setScreenProtected('app-lock', true);
    expect(controller.activeProtectedScreens).toEqual([
      'reports-salary',
      'salary-slip',
      'app-lock',
    ]);
    await controller.setScreenProtected('app-lock', false);
    expect(controller.isEffectiveSecureEnabled).toBe(true);

    // 4. Backing out of SalarySlip preserves protection while 'reports-salary' remains focused
    await controller.setScreenProtected('salary-slip', false);
    expect(controller.activeProtectedScreens).toEqual(['reports-salary']);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(calls).toEqual([false, true]);

    // 5. Preference toggled OFF clears shield; toggling ON restores it
    await controller.syncPreference(false);
    expect(controller.isEffectiveSecureEnabled).toBe(false);
    expect(calls).toEqual([false, true, false]);

    await controller.syncPreference(true);
    expect(controller.isEffectiveSecureEnabled).toBe(true);
    expect(calls).toEqual([false, true, false, true]);

    // 6. Leaving Salary mode / switching Reports tab / unmount cleans up cleanly
    await controller.setScreenProtected('reports-salary', false);
    expect(controller.activeProtectedScreens).toEqual([]);
    expect(controller.isEffectiveSecureEnabled).toBe(false);
    expect(calls).toEqual([false, true, false, true, false]);
  });
});
