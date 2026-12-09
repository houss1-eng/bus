import { env } from '../config/env.js';

const formatters = new Map();
const pad = (n) => String(n).padStart(2, '0');

function formatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(
      tz,
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
  }
  return formatters.get(tz);
}

/** Calendar parts of `date` as seen in the school's timezone. */
export function zonedParts(date = new Date(), tz = env.timezone) {
  const parts = {};
  for (const p of formatter(tz).formatToParts(date)) if (p.type !== 'literal') parts[p.type] = Number(p.value);
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}

function offsetMs(date, tz) {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** YYYY-MM-DD of `date` in the school's timezone. */
export function dateKey(date = new Date(), tz = env.timezone) {
  const p = zonedParts(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Converts a school-local date key + "HH:MM" into an absolute Date. */
export function zonedDate(key, hhmm, tz = env.timezone) {
  const [y, m, d] = key.split('-').map(Number);
  const [h, mi] = String(hhmm || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h || 0, mi || 0);
  const off1 = offsetMs(new Date(guess), tz);
  let result = guess - off1;
  const off2 = offsetMs(new Date(result), tz);
  if (off2 !== off1) result = guess - off2;
  return new Date(result);
}

/** "HH:MM" of a Date in the school's timezone. */
export function formatHM(date, tz = env.timezone) {
  const p = zonedParts(date instanceof Date ? date : new Date(date), tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function hmToMinutes(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export const HM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

/** YYYY-MM of `date` in the school's timezone. */
export const monthKey = (date = new Date(), tz = env.timezone) => dateKey(date, tz).slice(0, 7);

/** The month after a YYYY-MM key. */
export function nextMonthKey(key) {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}

/** "December 2026" for a YYYY-MM key. */
export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
