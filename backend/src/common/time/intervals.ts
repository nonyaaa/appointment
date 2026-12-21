import { parseTimeToMinutes } from './timezone.js';

/** True when [startA, endA) and [startB, endB) overlap. Adjacent ranges do not overlap. */
export function intervalsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}

/** Compare two HH:mm local wall-clock ranges. Returns false when either format is invalid. */
export function localTimeRangesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  const aStart = parseTimeToMinutes(startA);
  const aEnd = parseTimeToMinutes(endA);
  const bStart = parseTimeToMinutes(startB);
  const bEnd = parseTimeToMinutes(endB);
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) {
    return false;
  }
  return intervalsOverlap(aStart, aEnd, bStart, bEnd);
}

export function localTimeRangeIsOrdered(start: string, end: string): boolean {
  const startMinutes = parseTimeToMinutes(start);
  const endMinutes = parseTimeToMinutes(end);
  return startMinutes !== null && endMinutes !== null && endMinutes > startMinutes;
}

export const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const LOCAL_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** ISO 8601 instant with an explicit UTC designator or numeric offset. */
export const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
