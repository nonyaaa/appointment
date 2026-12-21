import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { intervalsOverlap } from '../common/time/intervals.js';
import {
  addLocalDays,
  daysInclusive,
  formatLocalDate,
  formatZonedDate,
  formatZonedTime,
  parseLocalDate,
  startOfLocalDayUtc,
} from '../common/time/timezone.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  APPOINTMENT_CONFLICT_CHECKER,
  type AppointmentConflict,
  type AppointmentConflictChecker,
} from './appointment-conflicts.js';
import {
  calculateScheduling,
  type SchedulingInput,
  type StaffScheduleInput,
} from './scheduling.js';
import type {
  AvailabilityDayResponseDto,
  AvailabilityQueryDto,
  AvailabilityResponseDto,
  AvailabilitySlotResponseDto,
} from './dto/availability.dto.js';

const MAX_RANGE_DAYS = 31;
const MINUTE_MS = 60_000;

const availabilityStaffInclude = (branchId: string, serviceId: string) =>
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

type AvailabilityStaffRow = Prisma.StaffProfileGetPayload<{
  include: ReturnType<typeof availabilityStaffInclude>;
}>;

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function validationError(field: string, message: string): ApiError {
  return new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
    { field, messages: [message] },
  ]);
}

function dateToLocalDate(date: Date): string {
  return formatLocalDate({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APPOINTMENT_CONFLICT_CHECKER) private readonly conflictChecker: AppointmentConflictChecker,
  ) {}

  async getAvailability(businessId: string, dto: AvailabilityQueryDto): Promise<AvailabilityResponseDto> {
    const fromParts = parseLocalDate(dto.from);
    if (!fromParts) {
      throw validationError('from', 'from must be a valid calendar date in YYYY-MM-DD format.');
    }
    const toParts = parseLocalDate(dto.to);
    if (!toParts) {
      throw validationError('to', 'to must be a valid calendar date in YYYY-MM-DD format.');
    }
    if (dto.from > dto.to) {
      throw validationError('to', 'to must be on or after from.');
    }
    const totalDays = daysInclusive(dto.from, dto.to);
    if (totalDays > MAX_RANGE_DAYS) {
      throw validationError('to', `Date range must not exceed ${MAX_RANGE_DAYS} days.`);
    }

    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true, slotStepMinutes: true },
    });
    if (!business) {
      throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
    }

    const branch = await this.prisma.branch.findFirst({ where: { id: dto.branchId, businessId } });
    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    }
    const service = await this.prisma.service.findFirst({ where: { id: dto.serviceId, businessId } });
    if (!service) {
      throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
    }
    if (dto.staffId) {
      const selectedStaff = await this.prisma.staffProfile.findFirst({
        where: { id: dto.staffId, businessId },
        select: { id: true },
      });
      if (!selectedStaff) {
        throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found.');
      }
    }

    const serviceBranch = await this.prisma.serviceBranch.findFirst({
      where: { businessId, serviceId: dto.serviceId, branchId: dto.branchId },
      select: { id: true },
    });
    const openingHours = await this.prisma.branchOpeningHour.findMany({
      where: { businessId, branchId: dto.branchId },
      orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }],
    });
    const holidays = await this.prisma.branchHoliday.findMany({
      where: {
        businessId,
        branchId: dto.branchId,
        date: {
          gte: new Date(Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day)),
          lte: new Date(Date.UTC(toParts.year, toParts.month - 1, toParts.day)),
        },
      },
      orderBy: { date: 'asc' },
    });

    const staffInclude = availabilityStaffInclude(dto.branchId, dto.serviceId);
    const staffRows = await this.prisma.staffProfile.findMany({
      where: { businessId, ...(dto.staffId ? { id: dto.staffId } : {}) },
      include: staffInclude,
      orderBy: { createdAt: 'asc' },
    });

    const structuralBlockers: string[] = [];
    if (!branch.isActive) structuralBlockers.push('BRANCH_INACTIVE');
    if (!service.isActive) structuralBlockers.push('SERVICE_INACTIVE');
    if (!serviceBranch) structuralBlockers.push('SERVICE_NOT_ASSIGNED_TO_BRANCH');
    if (openingHours.length === 0) structuralBlockers.push('BRANCH_HAS_NO_OPENING_HOURS');

    const eligibilityReasons: string[] = [];
    const isEligible = (row: AvailabilityStaffRow): boolean =>
      row.isActive &&
      row.branchAssignments.length > 0 &&
      row.qualifications.length > 0 &&
      row.workingHours.length > 0;

    let eligibleRows: AvailabilityStaffRow[];
    if (dto.staffId) {
      const row = staffRows[0];
      if (!row) {
        eligibilityReasons.push('NO_ELIGIBLE_STAFF');
        eligibleRows = [];
      } else if (isEligible(row)) {
        eligibleRows = [row];
      } else {
        eligibleRows = [];
        if (!row.isActive) eligibilityReasons.push('STAFF_INACTIVE');
        if (row.branchAssignments.length === 0) eligibilityReasons.push('STAFF_NOT_ASSIGNED_TO_BRANCH');
        if (row.qualifications.length === 0) eligibilityReasons.push('STAFF_NOT_QUALIFIED');
        if (row.workingHours.length === 0) eligibilityReasons.push('NO_STAFF_WORKING_HOURS');
        eligibilityReasons.push('NO_ELIGIBLE_STAFF');
      }
    } else {
      eligibleRows = staffRows.filter(isEligible);
      if (eligibleRows.length === 0) {
        eligibilityReasons.push('NO_ELIGIBLE_STAFF');
        const activeRows = staffRows.filter((row) => row.isActive);
        if (staffRows.length > 0 && activeRows.length === 0) {
          eligibilityReasons.push('STAFF_INACTIVE');
        } else {
          const assignedRows = activeRows.filter((row) => row.branchAssignments.length > 0);
          if (activeRows.length > 0 && assignedRows.length === 0) {
            eligibilityReasons.push('STAFF_NOT_ASSIGNED_TO_BRANCH');
          } else {
            const qualifiedRows = assignedRows.filter((row) => row.qualifications.length > 0);
            if (assignedRows.length > 0 && qualifiedRows.length === 0) {
              eligibilityReasons.push('NO_QUALIFIED_STAFF');
            } else if (qualifiedRows.length > 0) {
              eligibilityReasons.push('NO_STAFF_WORKING_HOURS');
            }
          }
        }
      }
    }

    const blockers = unique([...structuralBlockers, ...eligibilityReasons]);
    const timeZone = branch.timezone;

    const rangeStartInstant = startOfLocalDayUtc(dto.from, timeZone);
    const rangeEndInstant = startOfLocalDayUtc(addLocalDays(dto.to, 1), timeZone);

    // Appointment-conflict filtering uses stored CONFIRMED appointments.
    let conflicts: AppointmentConflict[] = [];
    let exclusiveResourceIds: string[] = [];
    let resourceConflicts: Array<{ resourceId: string; occupiedStartsAt: Date; occupiedEndsAt: Date }> = [];
    if (blockers.length === 0 && eligibleRows.length > 0) {
      conflicts = await this.conflictChecker.findConflicts({
        businessId,
        branchId: dto.branchId,
        staffIds: eligibleRows.map((row) => row.id),
        fromInstant: rangeStartInstant,
        toExclusiveInstant: rangeEndInstant,
      });

      // Exclusive resources assigned to this service-branch block slots when
      // all of them are occupied. SHARED_CAPACITY resources are not enforced.
      const resourceAssignments = await this.prisma.resourceServiceBranch.findMany({
        where: {
          businessId,
          serviceId: dto.serviceId,
          branchId: dto.branchId,
          resource: { businessId, branchId: dto.branchId, isActive: true, capacityMode: 'EXCLUSIVE' },
        },
        select: { resourceId: true },
      });
      exclusiveResourceIds = unique(resourceAssignments.map((assignment) => assignment.resourceId));
      if (exclusiveResourceIds.length > 0) {
        resourceConflicts = await this.prisma.appointmentResource.findMany({
          where: {
            businessId,
            resourceId: { in: exclusiveResourceIds },
            releasedAt: null,
            occupiedStartsAt: { lt: rangeEndInstant },
            occupiedEndsAt: { gt: rangeStartInstant },
          },
          select: { resourceId: true, occupiedStartsAt: true, occupiedEndsAt: true },
        });
      }
    }

    const timeOffByStaff = new Map<string, Array<{ startsAt: Date; endsAt: Date }>>();
    if (eligibleRows.length > 0 && blockers.length === 0) {
      const timeOffRows = await this.prisma.staffTimeOff.findMany({
        where: {
          businessId,
          branchId: dto.branchId,
          staffId: { in: eligibleRows.map((row) => row.id) },
          startsAt: { lt: rangeEndInstant },
          endsAt: { gt: rangeStartInstant },
        },
        orderBy: { startsAt: 'asc' },
      });
      for (const row of timeOffRows) {
        const list = timeOffByStaff.get(row.staffId) ?? [];
        list.push({ startsAt: row.startsAt, endsAt: row.endsAt });
        timeOffByStaff.set(row.staffId, list);
      }
    }

    const staffSchedules: StaffScheduleInput[] = eligibleRows.map((row) => ({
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
    }));

    const schedulingInput: SchedulingInput = {
      timeZone,
      from: dto.from,
      to: dto.to,
      closedDates: holidays.map((holiday) => ({
        date: dateToLocalDate(holiday.date),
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
      slotStepMinutes: business.slotStepMinutes,
      staff: staffSchedules,
      blockers,
    };

    const scheduling = calculateScheduling(schedulingInput);
    const staffNameById = new Map(eligibleRows.map((row) => [row.id, row.name]));
    const conflictsByStaff = new Map<string, AppointmentConflict[]>();
    for (const conflict of conflicts) {
      const list = conflictsByStaff.get(conflict.staffId) ?? [];
      list.push(conflict);
      conflictsByStaff.set(conflict.staffId, list);
    }

    let totalSlots = 0;
    const days: AvailabilityDayResponseDto[] = scheduling.days.map((day) => {
      const remaining = day.slots.filter((candidate) => {
        const staffConflicts = conflictsByStaff.get(candidate.staffId) ?? [];
        const staffBlocked = staffConflicts.some((conflict) =>
          intervalsOverlap(
            candidate.occupiedStartMs,
            candidate.occupiedEndMs,
            conflict.startsAt.getTime(),
            conflict.endsAt.getTime(),
          ),
        );
        if (staffBlocked) {
          return false;
        }
        if (exclusiveResourceIds.length === 0) {
          return true;
        }
        return exclusiveResourceIds.some(
          (resourceId) =>
            !resourceConflicts.some(
              (conflict) =>
                conflict.resourceId === resourceId &&
                intervalsOverlap(
                  candidate.occupiedStartMs,
                  candidate.occupiedEndMs,
                  conflict.occupiedStartsAt.getTime(),
                  conflict.occupiedEndsAt.getTime(),
                ),
            ),
        );
      });

      const grouped = new Map<number, { staffIds: string[] }>();
      for (const candidate of remaining) {
        const entry = grouped.get(candidate.startMs) ?? { staffIds: [] };
        if (!entry.staffIds.includes(candidate.staffId)) {
          entry.staffIds.push(candidate.staffId);
        }
        grouped.set(candidate.startMs, entry);
      }

      const slots: AvailabilitySlotResponseDto[] = [...grouped.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([startMs, entry]) => {
          const start = new Date(startMs);
          const end = new Date(startMs + service.durationMinutes * MINUTE_MS);
          const localStart = formatZonedTime(start, timeZone);
          const localEnd = formatZonedTime(end, timeZone);
          const staffIds = entry.staffIds.slice().sort();
          return {
            start: start.toISOString(),
            end: end.toISOString(),
            localStart,
            localEnd,
            localDate: formatZonedDate(start, timeZone),
            localEndDate: formatZonedDate(end, timeZone),
            label: `${localStart} - ${localEnd}`,
            staffIds,
            staff: staffIds.map((id) => ({ id, name: staffNameById.get(id) ?? '' })),
          };
        });

      totalSlots += slots.length;

      const reasonCodes = [...day.reasonCodes];
      if (slots.length === 0 && day.slots.length > 0) {
        reasonCodes.push('APPOINTMENT_CONFLICT');
      }

      return {
        date: day.date,
        dayOfWeek: day.dayOfWeek,
        closed: day.closed,
        closureReason: day.closureReason,
        holidayName: day.holidayName,
        slots,
        reasonCodes: unique(reasonCodes),
      };
    });

    const hasAvailability = totalSlots > 0;
    const reasonCodes = hasAvailability ? [] : unique([...scheduling.reasonCodes, ...blockers]);

    return {
      businessId,
      branchId: dto.branchId,
      serviceId: dto.serviceId,
      staffId: dto.staffId ?? null,
      timezone: timeZone,
      range: { from: dto.from, to: dto.to, days: totalDays },
      service: {
        id: service.id,
        name: service.name,
        durationMinutes: service.durationMinutes,
        preBufferMinutes: service.preBufferMinutes,
        postBufferMinutes: service.postBufferMinutes,
        slotStepMinutes: business.slotStepMinutes,
      },
      appointmentConflictCheck: {
        implemented: this.conflictChecker.implemented,
        note: this.conflictChecker.implemented
          ? 'Appointment and exclusive-resource conflicts are enforced. Shared-capacity resource limits remain unenforced (Phase 2).'
          : 'Appointment conflict data source is disabled.',
      },
      summary: {
        totalSlots,
        hasAvailability,
        eligibleStaffCount: eligibleRows.length,
        reasonCodes,
      },
      reasonCodes,
      days,
    };
  }
}
