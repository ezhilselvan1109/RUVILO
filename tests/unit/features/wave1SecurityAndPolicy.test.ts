import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  PROTECTED_EXPENSE_SYSTEM_CODES,
} from '@features/business/domain/defaultCategories';
import {
  computeLockoutDurationMs,
  constantTimeBytesEqual,
  getRemainingLockoutMs,
  shouldRelockOnForeground,
  validatePinFormat,
} from '@features/settings/domain/AppPinPolicy';

describe('Wave 1 Unit Tests: AppLock Policy & Business Default Categories', () => {
  it('validates 4 to 6 numeric digit PINs strictly', () => {
    expect(validatePinFormat(' 1234 ')).toBe('1234');
    expect(validatePinFormat('987654')).toBe('987654');
    expect(() => validatePinFormat('123')).toThrow();
    expect(() => validatePinFormat('1234567')).toThrow();
    expect(() => validatePinFormat('12ab')).toThrow();
    expect(() => validatePinFormat('')).toThrow();
  });

  it('compares derived key bytes in constant time', () => {
    const a = new Uint8Array([1, 2, 3, 4]);
    const b = new Uint8Array([1, 2, 3, 4]);
    const c = new Uint8Array([1, 2, 3, 5]);
    const d = new Uint8Array([1, 2, 3]);
    expect(constantTimeBytesEqual(a, b)).toBe(true);
    expect(constantTimeBytesEqual(a, c)).toBe(false);
    expect(constantTimeBytesEqual(a, d)).toBe(false);
  });

  it('computes exponential lockout durations with 300s ceiling', () => {
    expect(computeLockoutDurationMs(0)).toBe(0);
    expect(computeLockoutDurationMs(4)).toBe(0);
    expect(computeLockoutDurationMs(5)).toBe(30_000);
    expect(computeLockoutDurationMs(6)).toBe(60_000);
    expect(computeLockoutDurationMs(7)).toBe(120_000);
    expect(computeLockoutDurationMs(8)).toBe(240_000);
    expect(computeLockoutDurationMs(9)).toBe(300_000);
    expect(computeLockoutDurationMs(12)).toBe(300_000);
  });

  it('evaluates lockout remaining window and foreground relock policy', () => {
    expect(getRemainingLockoutMs(null, 1000)).toBe(0);
    expect(getRemainingLockoutMs(1000, 1000)).toBe(0);
    expect(getRemainingLockoutMs(5000, 1200)).toBe(3800);

    expect(
      shouldRelockOnForeground({
        isPinConfigured: false,
        autoLockSeconds: 0,
        lastBackgroundAtMs: 1000,
        nowMs: 2000,
      })
    ).toBe(false);

    expect(
      shouldRelockOnForeground({
        isPinConfigured: true,
        autoLockSeconds: 0,
        lastBackgroundAtMs: 1000,
        nowMs: 1050,
      })
    ).toBe(true);

    expect(
      shouldRelockOnForeground({
        isPinConfigured: true,
        autoLockSeconds: 60,
        lastBackgroundAtMs: 1000,
        nowMs: 30_000,
      })
    ).toBe(false);

    expect(
      shouldRelockOnForeground({
        isPinConfigured: true,
        autoLockSeconds: 60,
        lastBackgroundAtMs: 1000,
        nowMs: 62_000,
      })
    ).toBe(true);
  });

  it('defines protected SALARY_PAYMENTS expense category seed', () => {
    expect(DEFAULT_INCOME_CATEGORIES.length).toBeGreaterThanOrEqual(4);
    expect(DEFAULT_EXPENSE_CATEGORIES.some((c) => c.systemCode === 'SALARY_PAYMENTS')).toBe(true);
    expect(PROTECTED_EXPENSE_SYSTEM_CODES.has('SALARY_PAYMENTS')).toBe(true);
  });
});
