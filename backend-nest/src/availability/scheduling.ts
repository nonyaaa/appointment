import { intervalsOverlap } from '../common/time/intervals.js';
import {
  eachLocalDate,
  isoDayOfWeek,
  localTimeToUtc,
  parseTimeToMinutes,
  startOfLocalDayUtc,
  addLocalDays,
} from '../common/time/timezone.js';

/**
 * Pure availability calculation. It has no NestJS or database dependencies, so
 * it can be tested on its own. All opening, working, and break intervals are
 * local wall-clock times in `timeZone`; time off and output candidates are UTC.
 */

export interface OpeningIntervalInput {
  dayOfWeek: number;
  opensAt: string;
  closesAt: string;
}

export interface StaffWorkingIntervalInput {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface StaffBreakIntervalInput {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface StaffTimeOffInput {
  startsAt: Date | string;
  endsAt: Date | string;
}

export interface StaffScheduleInput {
  staffId: string;
  staffName: string;
  workingHours: StaffWorkingIntervalInput[];
  breaks: StaffBreakIntervalInput[];
  timeOff: StaffTimeOffInput[];
}

export interface SchedulingInput {
  timeZone: string;
  from: string;
  to: string;
  closedDates: Array<{ date: string; name?: string | null }>;
  openingHours: OpeningIntervalInput[];
  durationMinutes: number;
  preBufferMinutes: number;
  postBufferMinutes: number;
  slotStepMinutes: number;
  staff: StaffScheduleInput[];
  /** Structural blockers such as BRANCH_INACTIVE or NO_ELIGIBLE_STAFF. */
  blockers?: string[];
}

export interface StaffSlotCandidate {
  staffId: string;
  staffName: string;
  startMs: number;
  endMs: number;
  occupiedStartMs: number;
  occupiedEndMs: number;
}

export interface AvailabilityDaySchedule {
  date: string;
  dayOfWeek: number;
  closed: boolean;
  closureReason: string | null;
  holidayName: string | null;
  /** Per-staff candidates before appointment-conflict filtering. */
  slots: StaffSlotCandidate[];
  reasonCodes: string[];
}

export interface SchedulingResult {
  timeZone: string;
  from: string;
  to: string;
  days: AvailabilityDaySchedule[];
  reasonCodes: string[];
}

interface UtcRange {
  startMs: number;
  endMs: number;
}

const MINUTE_MS = 60_000;

function toMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function utcRangesForDay(
  date: string,
  timeZone: string,
  intervals: Array<{ start: string; end: string }>,
): UtcRange[] {
  const ranges: UtcRange[] = [];
  for (const interval of intervals) {
    const startMs = localTimeToUtc(date, interval.start, timeZone).getTime();
    const endMs = localTimeToUtc(date, interval.end, timeZone).getTime();
    if (endMs > startMs) {
      ranges.push({ startMs, endMs });
    }
  }
  ranges.sort((a, b) => a.startMs - b.startMs);
  return ranges;
}

export function calculateScheduling(input: SchedulingInput): SchedulingResult {
  const durationMs = input.durationMinutes * MINUTE_MS;
  const preMs = input.preBufferMinutes * MINUTE_MS;
  const postMs = input.postBufferMinutes * MINUTE_MS;
  const stepMs = input.slotStepMinutes * MINUTE_MS;
  const blockers = unique(input.blockers ?? []);

  if (!Number.isInteger(input.slotStepMinutes) || input.slotStepMinutes <= 0) {
    throw new Error('slotStepMinutes must be a positive integer.');
  }

  const closedByDate = new Map(input.closedDates.map((item) => [item.date, item]));
  const openingByDay = new Map<number, OpeningIntervalInput[]>();
  for (let day = 1; day <= 7; day += 1) {
    openingByDay.set(
      day,
      input.openingHours
        .filter((interval) => interval.dayOfWeek === day)
        .slice()
        .sort((a, b) => (parseTimeToMinutes(a.opensAt) ?? 0) - (parseTimeToMinutes(b.opensAt) ?? 0)),
    );
  }

  const days: AvailabilityDaySchedule[] = [];

  for (const date of eachLocalDate(input.from, input.to)) {
    const dayOfWeek = isoDayOfWeek(date);
    const holiday = closedByDate.get(date);
    if (holiday) {
      days.push({
        date,
        dayOfWeek,
        closed: true,
        closureReason: 'BRANCH_HOLIDAY',
        holidayName: holiday.name ?? null,
        slots: [],
        reasonCodes: ['BRANCH_HOLIDAY'],
      });
      continue;
    }

    const dayOpening = openingByDay.get(dayOfWeek) ?? [];
    if (dayOpening.length === 0) {
      days.push({
        date,
        dayOfWeek,
        closed: true,
        closureReason: 'NO_OPENING_HOURS',
        holidayName: null,
        slots: [],
        reasonCodes: ['NO_OPENING_HOURS'],
      });
      continue;
    }

    if (blockers.length > 0) {
      days.push({
        date,
        dayOfWeek,
        closed: false,
        closureReason: null,
        holidayName: null,
        slots: [],
        reasonCodes: blockers,
      });
      continue;
    }

    if (input.staff.length === 0) {
      days.push({
        date,
        dayOfWeek,
        closed: false,
        closureReason: null,
        holidayName: null,
        slots: [],
        reasonCodes: ['NO_ELIGIBLE_STAFF'],
      });
      continue;
    }

    const openingRanges = utcRangesForDay(
      date,
      input.timeZone,
      dayOpening.map((interval) => ({ start: interval.opensAt, end: interval.closesAt })),
    );

    const candidates: StaffSlotCandidate[] = [];
    let sawWorkingForDay = false;
    let sawOverlappingWindow = false;

    for (const staff of input.staff) {
      const dayWorking = staff.workingHours.filter((interval) => interval.dayOfWeek === dayOfWeek);
      if (dayWorking.length > 0) {
        sawWorkingForDay = true;
      }
      const dayBreaks = staff.breaks.filter((interval) => interval.dayOfWeek === dayOfWeek);
      const workingRanges = utcRangesForDay(
        date,
        input.timeZone,
        dayWorking.map((interval) => ({ start: interval.startTime, end: interval.endTime })),
      );
      const breakRanges = utcRangesForDay(
        date,
        input.timeZone,
        dayBreaks.map((interval) => ({ start: interval.startTime, end: interval.endTime })),
      );
      const busyRanges: UtcRange[] = [
        ...breakRanges,
        ...staff.timeOff.map((item) => ({ startMs: toMs(item.startsAt), endMs: toMs(item.endsAt) })),
      ].filter((range) => range.endMs > range.startMs);

      const seenStarts = new Set<number>();

      for (const opening of openingRanges) {
        for (const working of workingRanges) {
          const windowStart = Math.max(opening.startMs, working.startMs);
          const windowEnd = Math.min(opening.endMs, working.endMs);
          if (windowEnd <= windowStart) {
            continue;
          }
          sawOverlappingWindow = true;

          // Candidate starts sit on a slot grid anchored at the window start.
          const firstStep = Math.ceil(preMs / stepMs);
          let slotStart = windowStart + firstStep * stepMs;
          while (slotStart + durationMs + postMs <= windowEnd) {
            const occupiedStart = slotStart - preMs;
            const occupiedEnd = slotStart + durationMs + postMs;
            const blocked = busyRanges.some((busy) =>
              intervalsOverlap(occupiedStart, occupiedEnd, busy.startMs, busy.endMs),
            );
            if (!blocked && !seenStarts.has(slotStart)) {
              seenStarts.add(slotStart);
              candidates.push({
                staffId: staff.staffId,
                staffName: staff.staffName,
                startMs: slotStart,
                endMs: slotStart + durationMs,
                occupiedStartMs: occupiedStart,
                occupiedEndMs: occupiedEnd,
              });
            }
            slotStart += stepMs;
          }
        }
      }
    }

    let dayReasonCodes: string[] = [];
    if (candidates.length === 0) {
      if (!sawWorkingForDay) {
        dayReasonCodes = ['NO_STAFF_WORKING_HOURS'];
      } else if (!sawOverlappingWindow) {
        dayReasonCodes = ['OUTSIDE_BRANCH_HOURS'];
      } else {
        dayReasonCodes = ['NO_VALID_SLOTS'];
      }
    }

    days.push({
      date,
      dayOfWeek,
      closed: false,
      closureReason: null,
      holidayName: null,
      slots: candidates,
      reasonCodes: dayReasonCodes,
    });
  }

  const calendarReasonCodes = unique(days.flatMap((day) => day.reasonCodes));
  const allSlots = days.reduce((total, day) => total + day.slots.length, 0);
  const reasonCodes = unique([
    ...(allSlots === 0 ? blockers : []),
    ...(allSlots === 0 ? calendarReasonCodes : []),
  ]);

  return {
    timeZone: input.timeZone,
    from: input.from,
    to: input.to,
    days,
    reasonCodes,
  };
}

/** First instant of the range and the exclusive end instant, in UTC. */
export function schedulingRangeInstants(
  from: string,
  to: string,
  timeZone: string,
): { fromInstant: Date; toExclusiveInstant: Date } {
  return {
    fromInstant: startOfLocalDayUtc(from, timeZone),
    toExclusiveInstant: startOfLocalDayUtc(addLocalDays(to, 1), timeZone),
  };
}
