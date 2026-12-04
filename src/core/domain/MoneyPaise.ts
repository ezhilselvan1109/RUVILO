import { ValidationError } from '../errors/AppError';

/**
 * Branded integer monetary amount stored strictly in minor units (e.g., paise).
 * Enforces integer arithmetic cleanly without floating-point drift.
 */
export type MoneyPaise = number & { readonly __brand: 'MoneyPaise' };

export function toMoneyPaise(value: number): MoneyPaise {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(`Money value must be a safe integer in minor units (got ${value}).`);
  }
  return value as MoneyPaise;
}

export function toNonNegativePaise(value: number): MoneyPaise {
  const paise = toMoneyPaise(value);
  if (paise < 0) {
    throw new ValidationError(`Money value cannot be negative (got ${value}).`);
  }
  return paise;
}

export function toPositivePaise(value: number): MoneyPaise {
  const paise = toMoneyPaise(value);
  if (paise <= 0) {
    throw new ValidationError(`Money value must be strictly positive (got ${value}).`);
  }
  return paise;
}

export function addPaise(a: MoneyPaise, b: MoneyPaise): MoneyPaise {
  return toMoneyPaise(a + b);
}

export function subtractPaise(a: MoneyPaise, b: MoneyPaise): MoneyPaise {
  return toMoneyPaise(a - b);
}

export function sumPaise(values: readonly MoneyPaise[]): MoneyPaise {
  let total = 0;
  for (const val of values) {
    total += val;
  }
  return toMoneyPaise(total);
}

/**
 * Exact signed integer half-up rounding using BigInt arithmetic so intermediate
 * products (e.g. baseAmountPaise * minutes * multiplierBps) never overflow
 * IEEE-754 Number.MAX_SAFE_INTEGER or lose fractional half-up precision.
 */
export function roundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n || numerator === 0n) {
    return 0;
  }
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const rounded = sign * ((absNum * 2n + denominator) / (denominator * 2n));
  const result = Number(rounded);
  if (!Number.isSafeInteger(result)) {
    throw new ValidationError('Calculated monetary amount exceeds safe integer precision.');
  }
  return result;
}

export function formatMinorUnits(
  amountMinorUnits: number,
  currencyCode = 'INR',
  minorUnitsDecimals = 2
): string {
  const divisor = 10 ** minorUnitsDecimals;
  const sign = amountMinorUnits < 0 ? '-' : '';
  const absVal = Math.abs(amountMinorUnits);
  const whole = Math.floor(absVal / divisor);
  const frac = String(absVal % divisor).padStart(minorUnitsDecimals, '0');
  const symbol = currencyCode === 'INR' ? '₹' : `${currencyCode} `;
  return `${sign}${symbol}${whole.toLocaleString('en-IN')}.${frac}`;
}
