import { Prisma } from '../generated/prisma/client.js';
import { calculateScheduling, type StaffSlotCandidate } from '../availability/scheduling.js';
import { intervalsOverlap } from '../common/time/intervals.js';
import {
  addLocalDays,
  formatZonedDate,
  parseLocalDate,
  startOfLocalDayUtc,
} from '../common/time/timezone.js';

export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;
export const GUEST_MANAGEMENT_TTL_MS = 30 * DAY_MS;

/** Staff fields needed to check eligibility and recalculate scheduling inside a transaction. */
export const bookingStaffInclude = (branchId: string, serviceId: string) =>
  ({
    branchAssignments: { where: { branchId }, select: { id: true } },
    qualifications: { where: { serviceId }, select: { id: true } },
    workingHours: {
      where: { branchId },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    },
    breaks: {
      where: { branchId },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    },
  }) satisfies Prisma.StaffProfileInclude;

export type BookingStaffRow = Prisma.StaffProfileGetPayload<{
  include: ReturnType<typeof bookingStaffInclude>;
}>;

export function staffIneligibilityReasons(row: BookingStaffRow): string[] {
  const reasons: string[] = [];
  if (!row.isActive) reasons.push('STAFF_INACTIVE');
  if (row.branchAssignments.length === 0) reasons.push('STAFF_NOT_ASSIGNED_TO_BRANCH');
  if (row.qualifications.length === 0) reasons.push('STAFF_NOT_QUALIFIED');
  if (row.workingHours.length === 0) reasons.push('NO_STAFF_WORKING_HOURS');
  return reasons;
}

/**
 * Row-level locks serialize concurrent bookings that touch the same staff row
 * or exclusive resource row. Rows are always locked in sorted id order so two
 * transactions cannot deadlock on lock ordering.
 */
export async function lockStaffRows(
  tx: Prisma.TransactionClient,
  businessId: string,
  staffIds: string[],
): Promise<void> {
  if (staffIds.length === 0) {
    return;
  }
  const sorted = [...new Set(staffIds)].sort();
  const list = Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`));
  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM "staff_profiles" WHERE "business_id" = ${businessId}::uuid AND "id" IN (${list}) ORDER BY "id" FOR UPDATE`,
  );
}

export async function lockResourceRows(
  tx: Prisma.TransactionClient,
  businessId: string,
  resourceIds: string[],
): Promise<void> {
  if (resourceIds.length === 0) {
    return;
  }
  const sorted = [...new Set(resourceIds)].sort();
  const list = Prisma.join(sorted.map((id) => Prisma.sql`${id}::uuid`));
  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM "resources" WHERE "business_id" = ${businessId}::uuid AND "id" IN (${list}) ORDER BY "id" FOR UPDATE`,
  );
}

export interface ExclusiveResourceInfo {
  id: string;
  name: string;
}

/** Active EXCLUSIVE resources assigned to the service-branch combination, in stable order. */
export async function findExclusiveResourcesForServiceBranch(
  tx: Prisma.TransactionClient,
  businessId: string,
  branchId: string,
  serviceId: string,
): Promise<ExclusiveResourceInfo[]> {
  const rows = await tx.resourceServiceBranch.findMany({
    where: {
      businessId,
      branchId,
      serviceId,
      resource: { businessId, branchId, isActive: true, capacityMode: 'EXCLUSIVE' },
    },
    select: { resource: { select: { id: true, name: true } } },
    orderBy: [{ resource: { name: 'asc' } }, { resourceId: 'asc' }],
  });
  return rows.map((row) => row.resource);
}

export interface StaffConflictRow {
  staffId: string;
  occupiedStartsAt: Date;
  occupiedEndsAt: Date;
}

export async function findStaffConflicts(
  tx: Prisma.TransactionClient,
  businessId: string,
  staffIds: string[],
  rangeStartMs: number,
  rangeEndMs: number,
  excludeAppointmentId?: string,
): Promise<StaffConflictRow[]> {
  if (staffIds.length === 0) {
    return [];
  }
  return tx.appointment.findMany({
    where: {
      businessId,
      status: 'CONFIRMED',
      staffId: { in: staffIds },
      occupiedStartsAt: { lt: new Date(rangeEndMs) },
      occupiedEndsAt: { gt: new Date(rangeStartMs) },
      ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {}),
    },
    select: { staffId: true, occupiedStartsAt: true, occupiedEndsAt: true },
  });
}

export interface ResourceConflictRow {
  resourceId: string;
  occupiedStartsAt: Date;
  occupiedEndsAt: Date;
}

export async function findExclusiveResourceConflicts(
  tx: Prisma.TransactionClient,
  businessId: string,
  resourceIds: string[],
  rangeStartMs: number,
  rangeEndMs: number,
  excludeAppointmentId?: string,
): Promise<ResourceConflictRow[]> {
  if (resourceIds.length === 0) {
    return [];
  }
  return tx.appointmentResource.findMany({
    where: {
      businessId,
      resourceId: { in: resourceIds },
      releasedAt: null,
      occupiedStartsAt: { lt: new Date(rangeEndMs) },
      occupiedEndsAt: { gt: new Date(rangeStartMs) },
      ...(excludeAppointmentId ? { appointmentId: { not: excludeAppointmentId } } : {}),
    },
    select: { resourceId: true, occupiedStartsAt: true, occupiedEndsAt: true },
  });
}

export interface ResolveSlotParams {
  tx: Prisma.TransactionClient;
  businessId: string;
  branch: { id: string; timezone: string };
  service: {
    id: string;
    durationMinutes: number;
    preBufferMinutes: number;
    postBufferMinutes: number;
  };
  slotStepMinutes: number;
  /** Eligible staff rows in preference order. Rows are locked by the caller. */
  staffRows: BookingStaffRow[];
  startsAtMs: number;
  excludeAppointmentId?: string;
  /** Locked exclusive resources in stable preference order. */
  exclusiveResources: ExclusiveResourceInfo[];
}

export interface ResolvedSlot {
  staff: BookingStaffRow;
  candidate: StaffSlotCandidate;
  resource: ExclusiveResourceInfo | null;
}

export type SlotFailureReason = 'STAFF_CONFLICT' | 'RESOURCE_CONFLICT' | 'NOT_AVAILABLE';

export type SlotResolution =
  | { ok: true; slot: ResolvedSlot }
  | { ok: false; failure: { reason: SlotFailureReason; message: string } };

/**
 * Recalculates availability with the existing scheduling logic inside the
 * caller's transaction and returns the exact staff/resource allocation for the
 * requested instant, or a clear conflict reason.
 *
 * The caller must hold row locks on the staff rows and exclusive resource rows
 * before calling this function. The database exclusion constraints are the
 * second line of defense.
 */
export async function resolveBookingSlot(params: ResolveSlotParams): Promise<SlotResolution> {
  const { tx, businessId, branch, service, staffRows, exclusiveResources } = params;
  const timeZone = branch.timezone;
  const localDate = formatZonedDate(new Date(params.startsAtMs), timeZone);
  const parts = parseLocalDate(localDate);
  if (!parts) {
    throw new Error(`Invalid local date: ${localDate}`);
  }
  const dayStart = startOfLocalDayUtc(localDate, timeZone);
  const dayEnd = startOfLocalDayUtc(addLocalDays(localDate, 1), timeZone);
  const dayStartMs = dayStart.getTime();
  const dayEndMs = dayEnd.getTime();
  const staffIds = staffRows.map((row) => row.id);
  const resourceIds = exclusiveResources.map((resource) => resource.id);

  const openingHours = await tx.branchOpeningHour.findMany({
    where: { businessId, branchId: branch.id },
    orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }],
  });
  const holidays = await tx.branchHoliday.findMany({
    where: {
      businessId,
      branchId: branch.id,
      date: new Date(Date.UTC(parts.year, parts.month - 1, parts.day)),
    },
  });
  const timeOffRows = await tx.staffTimeOff.findMany({
    where: {
      businessId,
      branchId: branch.id,
      staffId: { in: staffIds },
      startsAt: { lt: dayEnd },
      endsAt: { gt: dayStart },
    },
    orderBy: { startsAt: 'asc' },
  });
  const staffConflicts = await findStaffConflicts(
    tx,
    businessId,
    staffIds,
    dayStartMs,
    dayEndMs,
    params.excludeAppointmentId,
  );
  const resourceConflicts = await findExclusiveResourceConflicts(
    tx,
    businessId,
    resourceIds,
    dayStartMs,
    dayEndMs,
    params.excludeAppointmentId,
  );

  const timeOffByStaff = new Map<string, Array<{ startsAt: Date; endsAt: Date }>>();
  for (const row of timeOffRows) {
    const list = timeOffByStaff.get(row.staffId) ?? [];
    list.push({ startsAt: row.startsAt, endsAt: row.endsAt });
    timeOffByStaff.set(row.staffId, list);
  }

  const day = calculateScheduling({
    timeZone,
    from: localDate,
    to: localDate,
    closedDates: holidays.map((holiday) => ({
      date: formatZonedDate(
        new Date(
          Date.UTC(
            holiday.date.getUTCFullYear(),
            holiday.date.getUTCMonth(),
            holiday.date.getUTCDate(),
          ),
        ),
        'UTC',
      ),
      name: holiday.name,
    })),
    openingHours: openingHours.map((interval) => ({
      dayOfWeek: interval.dayOfWeek,
      opensAt: interval.opensAt,
      closesAt: interval.closesAt,
    })),
    durationMinutes: service.durationMinutes,
    preBufferMinutes: service.preBufferMinutes,
    postBufferMinutes: service.postBufferMinutes,
    slotStepMinutes: params.slotStepMinutes,
    staff: staffRows.map((row) => ({
      staffId: row.id,
      staffName: row.name,
      workingHours: row.workingHours.map((entry) => ({
        dayOfWeek: entry.dayOfWeek,
        startTime: entry.startTime,
        endTime: entry.endTime,
      })),
      breaks: row.breaks.map((entry) => ({
        dayOfWeek: entry.dayOfWeek,
        startTime: entry.startTime,
        endTime: entry.endTime,
      })),
      timeOff: timeOffByStaff.get(row.id) ?? [],
    })),
  }).days[0];

  if (!day) {
    return {
      ok: false,
      failure: { reason: 'NOT_AVAILABLE', message: 'The requested time is not available for booking.' },
    };
  }

  const hasStaffConflict = (staffId: string, occupiedStartMs: number, occupiedEndMs: number): boolean =>
    staffConflicts.some(
      (conflict) =>
        conflict.staffId === staffId &&
        intervalsOverlap(
          occupiedStartMs,
          occupiedEndMs,
          conflict.occupiedStartsAt.getTime(),
          conflict.occupiedEndsAt.getTime(),
        ),
    );

  const pickFreeResource = (occupiedStartMs: number, occupiedEndMs: number): ExclusiveResourceInfo | null => {
    for (const resource of exclusiveResources) {
      const busy = resourceConflicts.some(
        (conflict) =>
          conflict.resourceId === resource.id &&
          intervalsOverlap(
            occupiedStartMs,
            occupiedEndMs,
            conflict.occupiedStartsAt.getTime(),
            conflict.occupiedEndsAt.getTime(),
          ),
      );
      if (!busy) {
        return resource;
      }
    }
    return null;
  };

  const startCandidates = day.slots.filter((candidate) => candidate.startMs === params.startsAtMs);
  if (startCandidates.length === 0) {
    return {
      ok: false,
      failure: {
        reason: 'NOT_AVAILABLE',
        message: 'The requested time is not available under the branch schedule, staff working hours, or service duration and buffers.',
      },
    };
  }

  const staffOrder = new Map(staffRows.map((row, index) => [row.id, index]));
  const freeCandidates = startCandidates
    .filter((candidate) => !hasStaffConflict(candidate.staffId, candidate.occupiedStartMs, candidate.occupiedEndMs))
    .sort((left, right) => {
      const leftIndex = staffOrder.get(left.staffId) ?? Number.MAX_SAFE_INTEGER;
      const rightIndex = staffOrder.get(right.staffId) ?? Number.MAX_SAFE_INTEGER;
      if (leftIndex !== rightIndex) {
        return leftIndex - rightIndex;
      }
      return left.staffId.localeCompare(right.staffId);
    });

  if (freeCandidates.length === 0) {
    return {
      ok: false,
      failure: {
        reason: 'STAFF_CONFLICT',
        message: 'The selected staff member is already booked during the requested time, including buffers.',
      },
    };
  }

  const candidate = freeCandidates[0]!;
  if (exclusiveResources.length > 0) {
    const resource = pickFreeResource(candidate.occupiedStartMs, candidate.occupiedEndMs);
    if (!resource) {
      return {
        ok: false,
        failure: {
          reason: 'RESOURCE_CONFLICT',
          message: 'No exclusive resource is available during the requested time.',
        },
      };
    }
    const staff = staffRows.find((row) => row.id === candidate.staffId)!;
    return { ok: true, slot: { staff, candidate, resource } };
  }

  const staff = staffRows.find((row) => row.id === candidate.staffId)!;
  return { ok: true, slot: { staff, candidate, resource: null } };
}
