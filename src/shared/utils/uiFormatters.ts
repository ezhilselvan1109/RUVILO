import { parseBusinessDate, parsePeriodMonth } from '@core/domain/BusinessDate';
import { formatMinorUnits, toMoneyPaise, type MoneyPaise } from '@core/domain/MoneyPaise';

export type UiStatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export type AttendanceStatusValue = 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'LEAVE' | 'HOLIDAY';

export type TransactionStatusBadgeKind =
  | 'REVERSED'
  | 'SALARY_LINKED'
  | 'CLOSED_MONTH'
  | 'HAS_RECEIPT';

export type HumanStatusCode =
  | 'ACTIVE'
  | 'ARCHIVED'
  | 'INACTIVE'
  | 'FINALIZED'
  | 'DRAFT'
  | 'CALCULATED'
  | 'PARTIALLY_PAID'
  | 'FULLY_PAID'
  | 'CREATED'
  | 'PARTIALLY_REPAID'
  | 'FULLY_REPAID'
  | 'CLOSED'
  | 'OPEN'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'IN_PROGRESS'
  | 'ROLLBACK_PENDING';

const HUMAN_STATUS_MAP: Record<HumanStatusCode, { label: string; tone: UiStatusTone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  ARCHIVED: { label: 'Archived', tone: 'neutral' },
  INACTIVE: { label: 'Inactive', tone: 'neutral' },
  FINALIZED: { label: 'Finalized · Snapshot', tone: 'success' },
  DRAFT: { label: 'Draft', tone: 'neutral' },
  CALCULATED: { label: 'Calculated', tone: 'info' },
  PARTIALLY_PAID: { label: 'Partially Paid', tone: 'warning' },
  FULLY_PAID: { label: 'Paid', tone: 'success' },
  CREATED: { label: 'Open', tone: 'success' },
  PARTIALLY_REPAID: { label: 'Partially Repaid', tone: 'warning' },
  FULLY_REPAID: { label: 'Settled', tone: 'success' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
  OPEN: { label: 'Open', tone: 'info' },
  SUCCEEDED: { label: 'Succeeded', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
  IN_PROGRESS: { label: 'In Progress', tone: 'info' },
  ROLLBACK_PENDING: { label: 'Rollback Pending', tone: 'warning' },
};

const TRANSACTION_BADGE_MAP: Record<
  TransactionStatusBadgeKind,
  { label: string; tone: UiStatusTone }
> = {
  REVERSED: { label: 'Reversed', tone: 'danger' },
  SALARY_LINKED: { label: 'Salary Payout', tone: 'info' },
  CLOSED_MONTH: { label: 'Closed Month', tone: 'neutral' },
  HAS_RECEIPT: { label: 'Receipt', tone: 'success' },
};

const ATTENDANCE_META_MAP: Record<
  AttendanceStatusValue,
  { shortCode: string; label: string; tone: UiStatusTone }
> = {
  PRESENT: { shortCode: 'P', label: 'Present', tone: 'success' },
  ABSENT: { shortCode: 'A', label: 'Absent', tone: 'danger' },
  HALF_DAY: { shortCode: 'H', label: 'Half-Day', tone: 'warning' },
  LEAVE: { shortCode: 'L', label: 'Leave', tone: 'info' },
  HOLIDAY: { shortCode: 'Hol', label: 'Holiday', tone: 'info' },
};

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function getHumanStatusMeta(status: HumanStatusCode): { label: string; tone: UiStatusTone } {
  return HUMAN_STATUS_MAP[status];
}

export function getTransactionBadgeMeta(kind: TransactionStatusBadgeKind): {
  label: string;
  tone: UiStatusTone;
} {
  return TRANSACTION_BADGE_MAP[kind];
}

export function getAttendanceStatusMeta(status: AttendanceStatusValue): {
  shortCode: string;
  label: string;
  tone: UiStatusTone;
} {
  return ATTENDANCE_META_MAP[status];
}

export function getCurrencySymbol(currencyCode: string): string {
  const normalized = currencyCode.trim().toUpperCase();
  if (normalized === 'INR') return '₹';
  if (normalized === 'USD') return '$';
  if (normalized === 'EUR') return '€';
  if (normalized === 'GBP') return '£';
  return normalized || 'INR';
}

export function formatSignedCurrency(
  amountMinorUnits: number,
  direction: 'INFLOW' | 'OUTFLOW' | 'NET',
  currencyCode = 'INR',
  minorUnitsDecimals = 2
): string {
  const absFormatted = formatMinorUnits(Math.abs(amountMinorUnits), currencyCode, minorUnitsDecimals);
  if (direction === 'INFLOW') return `+${absFormatted}`;
  if (direction === 'OUTFLOW') return `−${absFormatted}`;
  if (amountMinorUnits > 0) return `+${absFormatted}`;
  if (amountMinorUnits < 0) return `−${absFormatted}`;
  return absFormatted;
}

/**
 * Parses a decimal string entered by the user (e.g. "1250.50") strictly into
 * integer minor units without floating-point multiplication errors.
 */
export function parseDecimalInputToPaise(
  rawText: string,
  options: { minorUnitsDecimals?: number; allowZero?: boolean } = {}
): { ok: true; paise: MoneyPaise | null } | { ok: false; error: string } {
  const decimals = options.minorUnitsDecimals ?? 2;
  const allowZero = options.allowZero ?? true;
  const cleaned = rawText.replace(/,/g, '').trim();

  if (cleaned.length === 0) {
    return { ok: true, paise: null };
  }

  if (cleaned.startsWith('-')) {
    return { ok: false, error: 'Amount cannot be negative.' };
  }

  const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
  if (!pattern.test(cleaned)) {
    return {
      ok: false,
      error: `Enter a valid number with up to ${decimals} decimal places.`,
    };
  }

  const [wholePart, fracPart = ''] = cleaned.split('.');
  const paddedFrac = fracPart.padEnd(decimals, '0');
  const combined = Number(`${wholePart}${paddedFrac}`);
  if (!Number.isSafeInteger(combined)) {
    return { ok: false, error: 'Amount exceeds supported safe range.' };
  }
  if (!allowZero && combined === 0) {
    return { ok: false, error: 'Amount must be greater than zero.' };
  }
  return { ok: true, paise: toMoneyPaise(combined) };
}

export function formatPaiseForInput(
  amountPaise: number | null,
  minorUnitsDecimals = 2
): string {
  if (amountPaise === null || !Number.isSafeInteger(amountPaise)) {
    return '';
  }
  const divisor = 10 ** minorUnitsDecimals;
  const whole = Math.floor(Math.abs(amountPaise) / divisor);
  const frac = Math.abs(amountPaise) % divisor;
  if (frac === 0) {
    return String(whole);
  }
  const trimmedFrac = String(frac).padStart(minorUnitsDecimals, '0').replace(/0+$/, '');
  return `${whole}.${trimmedFrac}`;
}

export function formatDisplayIsoDate(isoDate: string): string {
  const valid = parseBusinessDate(isoDate);
  const year = valid.slice(0, 4);
  const monthIdx = Number(valid.slice(5, 7)) - 1;
  const day = valid.slice(8, 10);
  return `${day} ${MONTH_NAMES[monthIdx]} ${year}`;
}

export function formatDisplayPeriodMonth(periodMonth: string): string {
  const valid = parsePeriodMonth(periodMonth);
  const year = valid.slice(0, 4);
  const monthIdx = Number(valid.slice(5, 7)) - 1;
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}

export function validateIsoDateWithinBounds(
  rawDate: string,
  mode: 'date' | 'month',
  minDate?: string,
  maxDate?: string
): { ok: true; value: string } | { ok: false; error: string } {
  try {
    const normalized = mode === 'month' ? parsePeriodMonth(rawDate) : parseBusinessDate(rawDate);
    if (minDate && normalized < minDate) {
      return { ok: false, error: `Cannot be earlier than ${minDate}.` };
    }
    if (maxDate && normalized > maxDate) {
      return { ok: false, error: `Cannot be later than ${maxDate}.` };
    }
    return { ok: true, value: normalized };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid date.' };
  }
}
