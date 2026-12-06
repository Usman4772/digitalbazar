/** Default commission when a legacy approved shop has none set. */
export const DEFAULT_COMMISSION_PERCENT = 10;

export function normalizeCommissionPercent(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw new Error('Commission percent must be between 0 and 100');
  }
  return Math.round(n * 100) / 100;
}

export function resolveCommissionPercent(value: number | null | undefined) {
  if (value == null || !Number.isFinite(Number(value))) {
    return DEFAULT_COMMISSION_PERCENT;
  }
  return normalizeCommissionPercent(value);
}

/** Platform fee in PKR from order item subtotal (delivery excluded). */
export function computePlatformFee(subtotal: number, commissionPercent: number) {
  const base = Math.max(0, Math.round(Number(subtotal) || 0));
  const pct = resolveCommissionPercent(commissionPercent);
  return Math.max(0, Math.round((base * pct) / 100));
}

export function monthPeriodKey(date = new Date(), timeZone = 'Asia/Karachi') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

/** Calendar-month bounds in UTC approximating Asia/Karachi local month. */
export function monthBounds(periodKey: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(periodKey);
  if (!match) throw new Error(`Invalid periodKey "${periodKey}"`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  // Pakistan is UTC+5 with no DST — use fixed offset for stable month windows.
  const start = new Date(Date.UTC(year, month - 1, 1, -5, 0, 0, 0));
  const end = new Date(Date.UTC(year, month, 1, -5, 0, 0, 0));
  return { start, end };
}
