const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface LocalDateParts {
  year: number;
  month: number;
  day: number;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface LocalDateTimeInput extends LocalDateParts {
  hour: number;
  minute: number;
  second?: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** True when the runtime recognizes the value as an IANA time zone. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    partsFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** Parse a strict YYYY-MM-DD calendar date. Returns null for invalid dates. */
export function parseLocalDate(value: string): LocalDateParts | null {
  const match = LOCAL_DATE_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function formatLocalDate(parts: LocalDateParts): string {
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/** Add calendar days to a local date without any time zone conversion. */
export function addLocalDays(date: string, days: number): string {
  const parts = parseLocalDate(date);
  if (!parts) {
    throw new Error(`Invalid local date: ${date}`);
  }
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return formatLocalDate({
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  });
}

/** ISO weekday for a local calendar date: 1 = Monday ... 7 = Sunday. */
export function isoDayOfWeek(date: string): number {
  const parts = parseLocalDate(date);
  if (!parts) {
    throw new Error(`Invalid local date: ${date}`);
  }
  const day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  return day === 0 ? 7 : day;
}

export function daysInclusive(from: string, to: string): number {
  const fromParts = parseLocalDate(from);
  const toParts = parseLocalDate(to);
  if (!fromParts || !toParts) {
    throw new Error('Invalid local date range.');
  }
  const fromMs = Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day);
  const toMs = Date.UTC(toParts.year, toParts.month - 1, toParts.day);
  return Math.round((toMs - fromMs) / 86_400_000) + 1;
}

export function parseTimeToMinutes(value: string): number | null {
  const match = HHMM_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  return Number.parseInt(match[1]!, 10) * 60 + Number.parseInt(match[2]!, 10);
}

export function isValidTimeString(value: string): boolean {
  return HHMM_PATTERN.test(value);
}

/** Convert an instant to wall-clock parts in the given time zone. */
export function getZonedParts(instant: Date, timeZone: string): ZonedParts {
  const formatter = partsFormatter(timeZone);
  const values: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') {
      values[part.type] = Number.parseInt(part.value, 10);
    }
  }
  return {
    year: values['year'] ?? 0,
    month: values['month'] ?? 0,
    day: values['day'] ?? 0,
    hour: values['hour'] ?? 0,
    minute: values['minute'] ?? 0,
    second: values['second'] ?? 0,
  };
}

function offsetAt(epochMs: number, timeZone: string): number {
  const parts = getZonedParts(new Date(epochMs), timeZone);
  const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return localAsUtc - Math.floor(epochMs / 1000) * 1000;
}

function matchesLocal(parts: ZonedParts, local: LocalDateTimeInput): boolean {
  return (
    parts.year === local.year &&
    parts.month === local.month &&
    parts.day === local.day &&
    parts.hour === local.hour &&
    parts.minute === local.minute &&
    parts.second === (local.second ?? 0)
  );
}

/**
 * Convert local wall-clock time in an IANA zone to a UTC instant.
 *
 * DST handling follows Temporal's "compatible" rule:
 * - Ambiguous times (fall back) resolve to the earlier instant.
 * - Nonexistent times (spring forward gap) shift forward by the gap length.
 */
export function localDateTimeToUtc(local: LocalDateTimeInput, timeZone: string): Date {
  const second = local.second ?? 0;
  const naiveMs = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, second);

  // First pass uses the offset at the naive UTC timestamp, second pass corrects it.
  let epochMs = naiveMs;
  for (let i = 0; i < 4; i += 1) {
    const next = naiveMs - offsetAt(epochMs, timeZone);
    if (next === epochMs) {
      break;
    }
    epochMs = next;
  }

  const resolved = getZonedParts(new Date(epochMs), timeZone);
  if (matchesLocal(resolved, { ...local, second })) {
    // Ambiguous local times converge to the earlier occurrence.
    return new Date(epochMs);
  }

  // Nonexistent local time (DST gap): shift forward by the difference.
  const resolvedAsUtc = Date.UTC(
    resolved.year,
    resolved.month - 1,
    resolved.day,
    resolved.hour,
    resolved.minute,
    resolved.second,
  );
  const gapMs = naiveMs - resolvedAsUtc;
  return new Date(epochMs + gapMs);
}

/** Convert a local date and HH:mm wall-clock time to a UTC instant. */
export function localTimeToUtc(date: string, time: string, timeZone: string): Date {
  const parts = parseLocalDate(date);
  const minutes = parseTimeToMinutes(time);
  if (!parts || minutes === null) {
    throw new Error(`Invalid local date/time: ${date} ${time}`);
  }
  return localDateTimeToUtc(
    {
      ...parts,
      hour: Math.floor(minutes / 60),
      minute: minutes % 60,
    },
    timeZone,
  );
}

/** First instant of a local calendar date in the zone. */
export function startOfLocalDayUtc(date: string, timeZone: string): Date {
  return localTimeToUtc(date, '00:00', timeZone);
}

/** Format an instant as HH:mm in the zone. */
export function formatZonedTime(instant: Date, timeZone: string): string {
  const parts = getZonedParts(instant, timeZone);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

/** Format an instant as YYYY-MM-DD in the zone. */
export function formatZonedDate(instant: Date, timeZone: string): string {
  const parts = getZonedParts(instant, timeZone);
  return formatLocalDate(parts);
}

/** Iterate every local date from `from` to `to`, both inclusive. */
export function eachLocalDate(from: string, to: string): string[] {
  const dates: string[] = [];
  const total = daysInclusive(from, to);
  for (let index = 0; index < total; index += 1) {
    dates.push(addLocalDays(from, index));
  }
  return dates;
}
