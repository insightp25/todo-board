/**
 * Period keys. This is the ONLY place that turns instants into day/week/year keys.
 *
 * - Day key:  `YYYY-MM-DD`  (KST calendar date)
 * - Week key: `YYYY-Www`    (ISO 8601 week, Monday start, KST)
 * - Year key: `YYYY`        (KST calendar year)
 *
 * KST is a fixed UTC+9 offset (no DST), so we shift the instant by 9 hours and
 * read it with UTC getters. This makes results independent of the machine's
 * time zone (a Vercel server runs in UTC, a laptop in KST).
 */
export type Period = "day" | "week" | "year";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

interface CivilDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

function kstCivilDate(instant: Date): CivilDate {
  const shifted = new Date(instant.getTime() + KST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** ISO 8601 week-numbering year and week for a calendar date. */
function isoWeekOf({ year, month, day }: CivilDate): { isoYear: number; week: number } {
  const date = Date.UTC(year, month - 1, day);
  const weekday = new Date(date).getUTCDay() || 7; // Mon=1 ... Sun=7
  // The Thursday of this ISO week decides which ISO year the week belongs to.
  const thursday = date + (4 - weekday) * DAY_MS;
  const isoYear = new Date(thursday).getUTCFullYear();
  const dayOfIsoYear = Math.floor((thursday - Date.UTC(isoYear, 0, 1)) / DAY_MS);
  return { isoYear, week: Math.floor(dayOfIsoYear / 7) + 1 };
}

export function dayKey(instant: Date): string {
  const { year, month, day } = kstCivilDate(instant);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function weekKey(instant: Date): string {
  const { isoYear, week } = isoWeekOf(kstCivilDate(instant));
  return `${pad(isoYear, 4)}-W${pad(week)}`;
}

export function yearKey(instant: Date): string {
  return pad(kstCivilDate(instant).year, 4);
}

export function keyFor(period: Period, instant: Date): string {
  switch (period) {
    case "day":
      return dayKey(instant);
    case "week":
      return weekKey(instant);
    case "year":
      return yearKey(instant);
  }
}

/** Keys for "today / this week / this year" (default view of each tab). */
export function currentKeys(now: Date = new Date()): Record<Period, string> {
  return { day: dayKey(now), week: weekKey(now), year: yearKey(now) };
}

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEK_KEY_RE = /^(\d{4})-W(\d{2})$/;
const YEAR_KEY_RE = /^\d{4}$/;

function isRealDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Number of ISO weeks (52 or 53) in an ISO year. Dec 28 is always in the last week. */
export function isoWeeksInYear(isoYear: number): number {
  return isoWeekOf({ year: isoYear, month: 12, day: 28 }).week;
}

/**
 * Supported years. Four-digit years without leading zeros: `Date.UTC` maps the
 * years 0-99 to 1900-1999, so earlier years cannot be handled reliably.
 */
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const isSupportedYear = (year: number) => year >= MIN_YEAR && year <= MAX_YEAR;

/** True when `key` is a well-formed, real key for `period` in the supported years. */
export function isValidPeriodKey(period: Period, key: string): boolean {
  switch (period) {
    case "day": {
      const m = DAY_KEY_RE.exec(key);
      if (!m) return false;
      const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
      return isSupportedYear(year) && isRealDate(year, month, day);
    }
    case "week": {
      const m = WEEK_KEY_RE.exec(key);
      if (!m) return false;
      const [year, week] = [Number(m[1]), Number(m[2])];
      return isSupportedYear(year) && week >= 1 && week <= isoWeeksInYear(year);
    }
    case "year":
      return YEAR_KEY_RE.test(key) && isSupportedYear(Number(key));
  }
}

// ---------------------------------------------------------------------------
// Navigation and labels
// ---------------------------------------------------------------------------

/** Monday of ISO week `week` of ISO year `isoYear`, as a UTC-midnight timestamp. */
function isoWeekMonday(isoYear: number, week: number): number {
  // Week 1 is the week containing January 4th.
  const jan4 = Date.UTC(isoYear, 0, 4);
  const jan4Weekday = new Date(jan4).getUTCDay() || 7;
  const week1Monday = jan4 - (jan4Weekday - 1) * DAY_MS;
  return week1Monday + (week - 1) * 7 * DAY_MS;
}

function civilOf(utcMs: number): CivilDate {
  const d = new Date(utcMs);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

const dayKeyOf = ({ year, month, day }: CivilDate) => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

/**
 * The key `delta` periods away from `key` (negative = earlier). Returns null
 * when the result would leave the supported years (1000-9999).
 * `key` must be a valid key for `period`.
 */
export function shiftKey(period: Period, key: string, delta: number): string | null {
  if (!isValidPeriodKey(period, key)) {
    throw new RangeError(`"${key}" is not a valid ${period} key`);
  }
  let result: string;
  let year: number;
  switch (period) {
    case "day": {
      const [y, m, d] = key.split("-").map(Number);
      const civil = civilOf(Date.UTC(y, m - 1, d + delta));
      result = dayKeyOf(civil);
      year = civil.year;
      break;
    }
    case "week": {
      const [y, w] = key.split("-W").map(Number);
      const monday = civilOf(isoWeekMonday(y, w) + delta * 7 * DAY_MS);
      const { isoYear, week } = isoWeekOf(monday);
      result = `${pad(isoYear, 4)}-W${pad(week)}`;
      year = isoYear;
      break;
    }
    case "year":
      year = Number(key) + delta;
      result = pad(year, 4);
      break;
  }
  return Number.isFinite(year) && isSupportedYear(year) ? result : null;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** Human-readable label, e.g. `2026년 12월 5일 (토)` or `2026년 49주차 (11/30 – 12/6)`. */
export function describePeriod(period: Period, key: string): string {
  switch (period) {
    case "day": {
      const [y, m, d] = key.split("-").map(Number);
      const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
      return `${y}년 ${m}월 ${d}일 (${weekday})`;
    }
    case "week": {
      const [y, w] = key.split("-W").map(Number);
      const monday = civilOf(isoWeekMonday(y, w));
      const sunday = civilOf(isoWeekMonday(y, w) + 6 * DAY_MS);
      return `${y}년 ${w}주차 (${monday.month}/${monday.day} – ${sunday.month}/${sunday.day})`;
    }
    case "year":
      return `${Number(key)}년`;
  }
}

/**
 * Which period view holds the possible parents of items in (period, key):
 * a day's parents are in its ISO week, a week's parents in its ISO year.
 */
export function parentKeyOf(period: Period, key: string): { period: Period; key: string } | null {
  switch (period) {
    case "day":
      return { period: "week", key: weekKey(new Date(`${key}T12:00:00+09:00`)) };
    case "week":
      return { period: "year", key: key.slice(0, 4) };
    case "year":
      return null;
  }
}
