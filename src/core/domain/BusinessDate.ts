import { ValidationError } from '../errors/AppError';

const BUSINESS_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_MONTH_RE = /^\d{4}-\d{2}$/;

export type BusinessDate = string & { readonly __brand: 'BusinessDate' };
export type PeriodMonth = string & { readonly __brand: 'PeriodMonth' };
export type UtcIsoTimestamp = string & { readonly __brand: 'UtcIsoTimestamp' };

export function parseBusinessDate(raw: string): BusinessDate {
  if (!BUSINESS_DATE_RE.test(raw)) {
    throw new ValidationError(`Invalid business date format (expected YYYY-MM-DD): ${raw}`);
  }
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    throw new ValidationError(`Non-existent calendar date: ${raw}`);
  }
  return raw as BusinessDate;
}

export function parsePeriodMonth(raw: string): PeriodMonth {
  if (!PERIOD_MONTH_RE.test(raw)) {
    throw new ValidationError(`Invalid period month format (expected YYYY-MM): ${raw}`);
  }
  const month = Number(raw.slice(5, 7));
  if (month < 1 || month > 12) {
    throw new ValidationError(`Month out of bounds: ${raw}`);
  }
  return raw as PeriodMonth;
}

export function nowUtcIso(now = new Date()): UtcIsoTimestamp {
  return now.toISOString() as UtcIsoTimestamp;
}

export function todayLocalBusinessDate(now = new Date()): BusinessDate {
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}` as BusinessDate;
}
