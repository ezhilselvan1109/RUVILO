import { nowUtcIso, parseBusinessDate, parsePeriodMonth } from '@core/domain/BusinessDate';
import { addPaise, formatMinorUnits, subtractPaise, toPositivePaise } from '@core/domain/MoneyPaise';
import { CryptoProviderNotConfiguredError, TenantIsolationError, ValidationError } from '@core/errors/AppError';
import { redactText, sanitizeMetadata } from '@core/logging/Logger';
import { SessionGuard } from '@core/session/SessionGuard';
import { useSessionStore } from '@core/session/SessionStore';
import {
  APPROVED_KDF_ITERATIONS,
  assertApprovedCryptoParameters,
} from '@infra/crypto/CryptoService';
import { QuickCryptoProvider, type QuickCryptoBackend } from '@infra/crypto/QuickCryptoProvider';

describe('Core Domain Primitives, Logging & Crypto Guard', () => {
  afterEach(() => {
    useSessionStore.getState().resetSessionState();
  });

  test('enforces exact integer minor-unit MoneyPaise arithmetic', () => {
    const a = toPositivePaise(10550);
    const b = toPositivePaise(450);
    expect(addPaise(a, b)).toBe(11000);
    expect(subtractPaise(a, b)).toBe(10100);
    expect(formatMinorUnits(123456, 'INR')).toBe('₹1,234.56');
    expect(() => toPositivePaise(0)).toThrow(ValidationError);
    expect(() => toPositivePaise(10.5)).toThrow(ValidationError);
  });

  test('validates calendar BusinessDate and PeriodMonth strictly', () => {
    expect(parseBusinessDate('2026-12-03')).toBe('2026-12-03');
    expect(parsePeriodMonth('2026-12')).toBe('2026-12');
    expect(() => parseBusinessDate('2026-02-30')).toThrow(ValidationError);
    expect(() => parsePeriodMonth('2026-13')).toThrow(ValidationError);
    expect(nowUtcIso().endsWith('Z')).toBe(true);
  });

  test('redacts SQLCipher keys, passphrases, and OAuth tokens in logs', () => {
    const raw = `PRAGMA key = "x'0123456789abcdef'"; Bearer secret_token_123`;
    const clean = redactText(raw);
    expect(clean).not.toContain('0123456789abcdef');
    expect(clean).not.toContain('secret_token_123');
    expect(clean).toContain('[REDACTED]');

    const meta = sanitizeMetadata({
      ownerId: 'o1',
      passphrase: 'my-secret-passphrase',
      oauthToken: 'ya29.secret',
    });
    expect(meta?.ownerId).toBe('o1');
    expect(meta?.passphrase).toBe('[REDACTED]');
    expect(meta?.oauthToken).toBe('[REDACTED]');
  });

  test('enforces SessionGuard tenant scope and owner isolation reset', () => {
    expect(() => SessionGuard.requireOwnerId()).toThrow(TenantIsolationError);
    useSessionStore.getState().setActiveOwner('owner-1', 'Ezhil');
    expect(() => SessionGuard.requireTenantScope()).toThrow(TenantIsolationError);
    useSessionStore.getState().setActiveBusiness('biz-1', 'Store A', 'INR');
    expect(SessionGuard.requireTenantScope()).toEqual({ ownerId: 'owner-1', businessId: 'biz-1' });
    useSessionStore.getState().setActiveOwner('owner-2', 'Other');
    expect(useSessionStore.getState().activeBusinessId).toBeNull();
  });

  test('fails closed when native QuickCrypto backend is unavailable and enforces KDF parameter floor', () => {
    expect(() => new QuickCryptoProvider({} as QuickCryptoBackend)).toThrow(
      CryptoProviderNotConfiguredError
    );
    expect(() => assertApprovedCryptoParameters({ iterations: 100_000 })).toThrow(ValidationError);
    expect(() =>
      assertApprovedCryptoParameters({ iterations: APPROVED_KDF_ITERATIONS, saltLength: 16, keyLength: 32, ivLength: 12, tagLength: 16 })
    ).not.toThrow();
  });
});
