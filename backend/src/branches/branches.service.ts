import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { localTimeRangeIsOrdered, localTimeRangesOverlap } from '../common/time/intervals.js';
import { parseLocalDate } from '../common/time/timezone.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { Prisma, type BranchHoliday } from '../generated/prisma/client.js';
import type {
  CreateBranchDto,
  CreateBranchHolidayDto,
  OpeningIntervalDto,
  SetOpeningHoursDto,
  UpdateBranchDto,
} from './dto/branch.dto.js';
import type {
  BranchHolidayResponseDto,
  BranchOpeningHourResponseDto,
  BranchResponseDto,
} from './dto/branch-response.dto.js';

const branchDetailInclude = {
  openingHours: { orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }] },
  holidays: { orderBy: { date: 'asc' } },
} satisfies Prisma.BranchInclude;

type BranchWithDetails = Prisma.BranchGetPayload<{ include: typeof branchDetailInclude }>;

function formatHolidayDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(businessId: string): Promise<{ branches: BranchResponseDto[] }> {
    const branches = await this.prisma.branch.findMany({
      where: { businessId },
      include: branchDetailInclude,
      orderBy: { createdAt: 'asc' },
    });
    return { branches: branches.map((branch) => this.toResponse(branch)) };
  }

  async create(
    actorUserId: string,
    businessId: string,
    dto: CreateBranchDto,
    meta: RequestMeta,
  ): Promise<{ branch: BranchResponseDto }> {
    const branch = await this.prisma.$transaction(async (tx) => {
      const business = await tx.business.findUnique({ where: { id: businessId }, select: { timezone: true } });
      if (!business) {
        throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
      }

      // Branch timezone defaults to the business timezone (which defaults to Africa/Addis_Ababa).
      const timezone = dto.timezone ?? business.timezone;
      const created = await tx.branch.create({
        data: {
          businessId,
          name: dto.name,
          address: dto.address ?? null,
          timezone,
        },
        include: branchDetailInclude,
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'branch.created',
        entityType: 'branch',
        entityId: created.id,
        metadata: { name: created.name, timezone: created.timezone },
        ...meta,
      });
      return created;
    });
    return { branch: this.toResponse(branch) };
  }

  async getOne(businessId: string, branchId: string): Promise<{ branch: BranchResponseDto }> {
    const branch = await this.findBranch(this.prisma, businessId, branchId);
    return { branch: this.toResponse(branch) };
  }

  async update(
    actorUserId: string,
    businessId: string,
    branchId: string,
    dto: UpdateBranchDto,
    meta: RequestMeta,
  ): Promise<{ branch: BranchResponseDto }> {
    const providedFields = Object.entries(dto as Record<string, unknown>)
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field)
      .sort();
    if (providedFields.length === 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'body', messages: ['Provide at least one field to update.'] },
      ]);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.findBranch(tx, businessId, branchId);
      const data: Prisma.BranchUncheckedUpdateInput = {};
      if (dto.name !== undefined) data.name = dto.name;
      if (dto.address !== undefined) data.address = dto.address;
      if (dto.timezone !== undefined) data.timezone = dto.timezone;
      const branch = await tx.branch.update({
        where: { id: branchId },
        data,
        include: branchDetailInclude,
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'branch.updated',
        entityType: 'branch',
        entityId: branchId,
        metadata: { fields: providedFields },
        ...meta,
      });
      return branch;
    });
    return { branch: this.toResponse(updated) };
  }

  async setActive(
    actorUserId: string,
    businessId: string,
    branchId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<{ branch: BranchResponseDto }> {
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.findBranch(tx, businessId, branchId);
      const branch = await tx.branch.update({
        where: { id: branchId },
        data: { isActive },
        include: branchDetailInclude,
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: isActive ? 'branch.activated' : 'branch.deactivated',
        entityType: 'branch',
        entityId: branchId,
        ...meta,
      });
      return branch;
    });
    return { branch: this.toResponse(updated) };
  }

  async getOpeningHours(businessId: string, branchId: string): Promise<{ intervals: BranchOpeningHourResponseDto[] }> {
    const branch = await this.findBranch(this.prisma, businessId, branchId);
    return {
      intervals: branch.openingHours.map((interval) => ({
        id: interval.id,
        dayOfWeek: interval.dayOfWeek,
        opensAt: interval.opensAt,
        closesAt: interval.closesAt,
      })),
    };
  }

  async setOpeningHours(
    actorUserId: string,
    businessId: string,
    branchId: string,
    dto: SetOpeningHoursDto,
    meta: RequestMeta,
  ): Promise<{ intervals: BranchOpeningHourResponseDto[] }> {
    this.validateOpeningIntervals(dto.intervals);

    const result = await this.prisma.$transaction(async (tx) => {
      await this.findBranch(tx, businessId, branchId);
      await tx.branchOpeningHour.deleteMany({ where: { businessId, branchId } });
      if (dto.intervals.length > 0) {
        await tx.branchOpeningHour.createMany({
          data: dto.intervals.map((interval) => ({
            businessId,
            branchId,
            dayOfWeek: interval.dayOfWeek,
            opensAt: interval.opensAt,
            closesAt: interval.closesAt,
          })),
        });
      }
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'branch.opening_hours_updated',
        entityType: 'branch',
        entityId: branchId,
        metadata: { intervalCount: dto.intervals.length },
        ...meta,
      });
      return tx.branchOpeningHour.findMany({
        where: { businessId, branchId },
        orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }],
      });
    });

    return {
      intervals: result.map((interval) => ({
        id: interval.id,
        dayOfWeek: interval.dayOfWeek,
        opensAt: interval.opensAt,
        closesAt: interval.closesAt,
      })),
    };
  }

  async listHolidays(businessId: string, branchId: string): Promise<{ holidays: BranchHolidayResponseDto[] }> {
    await this.findBranch(this.prisma, businessId, branchId);
    const holidays = await this.prisma.branchHoliday.findMany({
      where: { businessId, branchId },
      orderBy: { date: 'asc' },
    });
    return { holidays: holidays.map((holiday) => this.toHolidayResponse(holiday)) };
  }

  async addHoliday(
    actorUserId: string,
    businessId: string,
    branchId: string,
    dto: CreateBranchHolidayDto,
    meta: RequestMeta,
  ): Promise<{ holiday: BranchHolidayResponseDto }> {
    const parts = parseLocalDate(dto.date);
    if (!parts) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'date', messages: ['date must be a valid calendar date in YYYY-MM-DD format.'] },
      ]);
    }

    try {
      const holiday = await this.prisma.$transaction(async (tx) => {
        await this.findBranch(tx, businessId, branchId);
        const existing = await tx.branchHoliday.findUnique({
          where: { branchId_date: { branchId, date: new Date(Date.UTC(parts.year, parts.month - 1, parts.day)) } },
          select: { id: true },
        });
        if (existing) {
          throw new ApiError(409, 'BRANCH_HOLIDAY_EXISTS', 'This branch already has a holiday on that date.', [
            { field: 'date', messages: ['Holiday already exists for this branch and date.'] },
          ]);
        }
        const created = await tx.branchHoliday.create({
          data: {
            businessId,
            branchId,
            date: new Date(Date.UTC(parts.year, parts.month - 1, parts.day)),
            name: dto.name ?? null,
          },
        });
        await this.audit.record(tx, {
          businessId,
          actorUserId,
          action: 'branch.holiday_added',
          entityType: 'branch_holiday',
          entityId: created.id,
          metadata: { branchId, date: dto.date },
          ...meta,
        });
        return created;
      });
      return { holiday: this.toHolidayResponse(holiday) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiError(409, 'BRANCH_HOLIDAY_EXISTS', 'This branch already has a holiday on that date.');
      }
      throw error;
    }
  }

  async removeHoliday(
    actorUserId: string,
    businessId: string,
    branchId: string,
    holidayId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.findBranch(tx, businessId, branchId);
      const holiday = await tx.branchHoliday.findFirst({
        where: { id: holidayId, businessId, branchId },
      });
      if (!holiday) {
        throw new ApiError(404, 'BRANCH_HOLIDAY_NOT_FOUND', 'Branch holiday not found.');
      }
      await tx.branchHoliday.delete({ where: { id: holiday.id } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'branch.holiday_removed',
        entityType: 'branch_holiday',
        entityId: holiday.id,
        metadata: { branchId, date: formatHolidayDate(holiday.date) },
        ...meta,
      });
    });
  }

  private validateOpeningIntervals(intervals: OpeningIntervalDto[]): void {
    const issues: Array<{ field: string; messages: string[] }> = [];
    intervals.forEach((interval, index) => {
      if (!localTimeRangeIsOrdered(interval.opensAt, interval.closesAt)) {
        issues.push({
          field: `intervals.${index}.closesAt`,
          messages: ['closesAt must be after opensAt.'],
        });
      }
    });
    if (issues.length > 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', issues);
    }

    for (let day = 1; day <= 7; day += 1) {
      const dayIntervals = intervals
        .map((interval, index) => ({ interval, index }))
        .filter((entry) => entry.interval.dayOfWeek === day)
        .sort((a, b) => a.interval.opensAt.localeCompare(b.interval.opensAt));
      for (let i = 1; i < dayIntervals.length; i += 1) {
        const previous = dayIntervals[i - 1]!;
        const current = dayIntervals[i]!;
        if (
          localTimeRangesOverlap(
            previous.interval.opensAt,
            previous.interval.closesAt,
            current.interval.opensAt,
            current.interval.closesAt,
          )
        ) {
          throw new ApiError(409, 'SCHEDULE_CONFLICT', 'Opening hours overlap on the same day.', {
            dayOfWeek: day,
            conflicts: [
              {
                index: previous.index,
                withIndex: current.index,
                intervals: [previous.interval, current.interval],
              },
            ],
          });
        }
      }
    }
  }

  private async findBranch(
    client: PrismaService | Prisma.TransactionClient,
    businessId: string,
    branchId: string,
  ): Promise<BranchWithDetails> {
    const branch = await client.branch.findFirst({
      where: { id: branchId, businessId },
      include: branchDetailInclude,
    });
    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    }
    return branch;
  }

  private toResponse(branch: BranchWithDetails): BranchResponseDto {
    return {
      id: branch.id,
      businessId: branch.businessId,
      name: branch.name,
      address: branch.address,
      timezone: branch.timezone,
      isActive: branch.isActive,
      openingHours: branch.openingHours.map((interval) => ({
        id: interval.id,
        dayOfWeek: interval.dayOfWeek,
        opensAt: interval.opensAt,
        closesAt: interval.closesAt,
      })),
      holidays: branch.holidays.map((holiday) => this.toHolidayResponse(holiday)),
      createdAt: branch.createdAt.toISOString(),
      updatedAt: branch.updatedAt.toISOString(),
    };
  }

  private toHolidayResponse(holiday: BranchHoliday): BranchHolidayResponseDto {
    return {
      id: holiday.id,
      date: formatHolidayDate(holiday.date),
      name: holiday.name,
    };
  }
}
