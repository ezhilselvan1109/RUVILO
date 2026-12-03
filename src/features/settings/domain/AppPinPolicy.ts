import { ValidationError } from '@core/errors/AppError';

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;
export const MAX_PIN_ATTEMPTS_BEFORE_LOCKOUT = 5;
export const BASE_LOCKOUT_SECONDS = 30;
export const MAX_LOCKOUT_SECONDS = 300;

export function validatePinFormat(rawPin: string): string {
  const trimmed = rawPin.trim();
  if (!/^\d{4,6}$/.test(trimmed)) {
    throw new ValidationError(`App PIN must be ${PIN_MIN_LENGTH} to ${PIN_MAX_LENGTH} numeric digits.`);
  }
  return trimmed;
}

export function constantTimeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Exponential throttling (`security-architecture.md` §3):
 * - 1..4 consecutive failures: 0 ms
 * - 5 failures: 30s
 * - 6 failures: 60s
 * - 7 failures: 120s
 * - 8+ failures: 300s (5-minute cap)
 */
export function computeLockoutDurationMs(consecutiveFailures: number): number {
  if (consecutiveFailures < MAX_PIN_ATTEMPTS_BEFORE_LOCKOUT) {
    return 0;
  }
  const exponent = consecutiveFailures - MAX_PIN_ATTEMPTS_BEFORE_LOCKOUT;
  const seconds = Math.min(MAX_LOCKOUT_SECONDS, BASE_LOCKOUT_SECONDS * 2 ** exponent);
  return seconds * 1000;
}

export function getRemainingLockoutMs(lockoutUntilMs: number | null, nowMs: number): number {
  if (!lockoutUntilMs || lockoutUntilMs <= nowMs) {
    return 0;
  }
  return lockoutUntilMs - nowMs;
}

export function shouldRelockOnForeground(params: {
  isPinConfigured: boolean;
  autoLockSeconds: number;
  lastBackgroundAtMs: number | null;
  nowMs: number;
}): boolean {
  if (!params.isPinConfigured) {
    return false;
  }
  if (params.lastBackgroundAtMs === null) {
    return false;
  }
  if (params.autoLockSeconds <= 0) {
    return true;
  }
  return params.nowMs - params.lastBackgroundAtMs >= params.autoLockSeconds * 1000;
}
