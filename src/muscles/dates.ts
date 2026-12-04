import { DayRange } from './types';

/** Local calendar day (YYYY-MM-DD) of an instant in an IANA time zone. */
export function localDay(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find(p => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
const toUtc = (day: string) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => fromUtc(toUtc(day) + n * 86400000);
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 86400000);
export function eachDay(range: DayRange): string[] { const out: string[] = []; for (let d = range.start; d <= range.end; d = addDays(d, 1)) out.push(d); return out; }
export const isValidDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtc(toUtc(s)) === s;

/** Start of the calendar week containing `day`. weekStartsOn: 0 = Sunday, 1 = Monday. */
export function weekStart(day: string, weekStartsOn: 0 | 1 = 1): string {
  const dow = new Date(toUtc(day)).getUTCDay();
  return addDays(day, -((dow - weekStartsOn + 7) % 7));
}

export type PeriodKind = 'this_week' | 'last_week' | 'last_4_weeks' | 'custom';
/**
 * Resolves a period to an inclusive local-day range. "This week" ends today (week to date).
 * "Last 4 weeks" is the four complete calendar weeks before this one.
 */
export function resolvePeriod(kind: PeriodKind, now: Date | string, timeZone: string, opts: { weekStartsOn?: 0 | 1; custom?: DayRange } = {}): DayRange {
  const ws = opts.weekStartsOn ?? 1;
  const today = localDay(typeof now === 'string' ? now : now.toISOString(), timeZone);
  const thisStart = weekStart(today, ws);
  switch (kind) {
    case 'this_week': return { start: thisStart, end: today };
    case 'last_week': return { start: addDays(thisStart, -7), end: addDays(thisStart, -1) };
    case 'last_4_weeks': return { start: addDays(thisStart, -28), end: addDays(thisStart, -1) };
    case 'custom': { if (!opts.custom || !isValidDay(opts.custom.start) || !isValidDay(opts.custom.end) || opts.custom.start > opts.custom.end) throw new Error('Invalid custom range'); return opts.custom; }
  }
}
/** The equally long range immediately before `range`, for previous-period comparison. */
export function previousRange(range: DayRange): DayRange {
  const len = daysBetween(range.start, range.end) + 1;
  return { start: addDays(range.start, -len), end: addDays(range.start, -1) };
}
