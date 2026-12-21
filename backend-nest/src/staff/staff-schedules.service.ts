import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { localTimeRangeIsOrdered, localTimeRangesOverlap } from '../common/time/intervals.js';
import {
  Prisma,
  type StaffBreak,
  type StaffTimeOff,
  type StaffWorkingHour,
} from '../generated/prisma/client.js';
import type {
  CreateBreakDto,
  CreateTimeOffDto,
  CreateWorkingHourDto,
  UpdateBreakDto,
  UpdateTimeOffDto,
  UpdateWorkingHourDto,
} from './dto/staff.dto.js';
import type {
  StaffBreakResponseDto,
  StaffTimeOffResponseDto,
  StaffWorkingHourResponseDto,
} from './dto/staff-response.dto.js';

type ScheduleClient = PrismaService | Prisma.TransactionClient;

@Injectable()
export class StaffSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- working hours

  async listWorkingHours(
    businessId: string,
    staffId: string,
    branchId?: string,
  ): Promise<{ workingHours: StaffWorkingHourResponseDto[] }> {
    await this.assertStaffExists(this.prisma, businessId, staffId);
    const entries = await this.prisma.staffWorkingHour.findMany({
      where: { businessId, staffId, ...(branchId ? { branchId } : {}) },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
    return { workingHours: entries.map((entry) => this.toWorkingHourResponse(entry)) };
  }

  async createWorkingHour(
    actorUserId: string,
    businessId: string,
    staffId: string,
    dto: CreateWorkingHourDto,
    meta: RequestMeta,
  ): Promise<{ workingHour: StaffWorkingHourResponseDto }> {
    this.assertLocalOrder(dto.startTime, dto.endTime, 'endTime');
    const created = await this.prisma.$transaction(async (tx) => {
      await this.assertStaffAndBranch(tx, businessId, staffId, dto.branchId);
      await this.assertNoWorkingHourOverlap(
        tx,
        businessId,
        staffId,
        dto.branchId,
        dto.dayOfWeek,
        dto.startTime,
        dto.endTime,
      );
      const entry = await tx.staffWorkingHour.create({
        data: {
          businessId,
          staffId,
          branchId: dto.branchId,
          dayOfWeek: dto.dayOfWeek,
          startTime: dto.startTime,
          endTime: dto.endTime,
        },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.working_hours_created',
        entityType: 'staff_working_hour',
        entityId: entry.id,
        metadata: {
          staffId,
          branchId: dto.branchId,
          dayOfWeek: dto.dayOfWeek,
          startTime: dto.startTime,
          endTime: dto.endTime,
        },
        ...meta,
      });
      return entry;
    });
    return { workingHour: this.toWorkingHourResponse(created) };
  }

  async updateWorkingHour(
    actorUserId: string,
    businessId: string,
    staffId: string,
    entryId: string,
    dto: UpdateWorkingHourDto,
    meta: RequestMeta,
  ): Promise<{ workingHour: StaffWorkingHourResponseDto }> {
    const providedFields = this.providedFields(dto);
    this.assertNotEmpty(providedFields);

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.staffWorkingHour.findFirst({ where: { id: entryId, businessId, staffId } });
      if (!existing) {
        throw this.scheduleEntryNotFound();
      }
      const branchId = dto.branchId ?? existing.branchId;
      const dayOfWeek = dto.dayOfWeek ?? existing.dayOfWeek;
      const startTime = dto.startTime ?? existing.startTime;
      const endTime = dto.endTime ?? existing.endTime;
      this.assertLocalOrder(startTime, endTime, 'endTime');
      await this.assertStaffAndBranch(tx, businessId, staffId, branchId);
      await this.assertNoWorkingHourOverlap(tx, businessId, staffId, branchId, dayOfWeek, startTime, endTime, entryId);
      const entry = await tx.staffWorkingHour.update({
        where: { id: entryId },
        data: { branchId, dayOfWeek, startTime, endTime },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.working_hours_updated',
        entityType: 'staff_working_hour',
        entityId: entry.id,
        metadata: { staffId, fields: providedFields },
        ...meta,
      });
      return entry;
    });
    return { workingHour: this.toWorkingHourResponse(updated) };
  }

  async deleteWorkingHour(
    actorUserId: string,
    businessId: string,
    staffId: string,
    entryId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.staffWorkingHour.findFirst({ where: { id: entryId, businessId, staffId } });
      if (!existing) {
        throw this.scheduleEntryNotFound();
      }
      await tx.staffWorkingHour.delete({ where: { id: entryId } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.working_hours_deleted',
        entityType: 'staff_working_hour',
        entityId: entryId,
        metadata: { staffId, branchId: existing.branchId },
        ...meta,
      });
    });
  }

  // ---------------------------------------------------------------- recurring breaks

  async listBreaks(
    businessId: string,
    staffId: string,
    branchId?: string,
  ): Promise<{ breaks: StaffBreakResponseDto[] }> {
    await this.assertStaffExists(this.prisma, businessId, staffId);
    const entries = await this.prisma.staffBreak.findMany({
      where: { businessId, staffId, ...(branchId ? { branchId } : {}) },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
    return { breaks: entries.map((entry) => this.toBreakResponse(entry)) };
  }

  async createBreak(
    actorUserId: string,
    businessId: string,
    staffId: string,
    dto: CreateBreakDto,
    meta: RequestMeta,
  ): Promise<{ break: StaffBreakResponseDto }> {
    this.assertLocalOrder(dto.startTime, dto.endTime, 'endTime');
    const created = await this.prisma.$transaction(async (tx) => {
      await this.assertStaffAndBranch(tx, businessId, staffId, dto.branchId);
      await this.assertNoBreakOverlap(tx, businessId, staffId, dto.branchId, dto.dayOfWeek, dto.startTime, dto.endTime);
      const entry = await tx.staffBreak.create({
        data: {
          businessId,
          staffId,
          branchId: dto.branchId,
          dayOfWeek: dto.dayOfWeek,
          startTime: dto.startTime,
          endTime: dto.endTime,
          name: dto.name ?? null,
        },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.break_created',
        entityType: 'staff_break',
        entityId: entry.id,
        metadata: {
          staffId,
          branchId: dto.branchId,
          dayOfWeek: dto.dayOfWeek,
          startTime: dto.startTime,
          endTime: dto.endTime,
        },
        ...meta,
      });
      return entry;
    });
    return { break: this.toBreakResponse(created) };
  }

  async updateBreak(
    actorUserId: string,
    businessId: string,
    staffId: string,
    entryId: string,
    dto: UpdateBreakDto,
    meta: RequestMeta,
  ): Promise<{ break: StaffBreakResponseDto }> {
    const providedFields = this.providedFields(dto);
    this.assertNotEmpty(providedFields);

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.staffBreak.findFirst({ where: { id: entryId, businessId, staffId } });
      if (!existing) {
        throw this.scheduleEntryNotFound();
      }
      const branchId = dto.branchId ?? existing.branchId;
      const dayOfWeek = dto.dayOfWeek ?? existing.dayOfWeek;
      const startTime = dto.startTime ?? existing.startTime;
      const endTime = dto.endTime ?? existing.endTime;
      const name = dto.name !== undefined ? dto.name : existing.name;
      this.assertLocalOrder(startTime, endTime, 'endTime');
      await this.assertStaffAndBranch(tx, businessId, staffId, branchId);
      await this.assertNoBreakOverlap(tx, businessId, staffId, branchId, dayOfWeek, startTime, endTime, entryId);
      const entry = await tx.staffBreak.update({
        where: { id: entryId },
        data: { branchId, dayOfWeek, startTime, endTime, name },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.break_updated',
        entityType: 'staff_break',
        entityId: entry.id,
        metadata: { staffId, fields: providedFields },
        ...meta,
      });
      return entry;
    });
    return { break: this.toBreakResponse(updated) };
  }

  async deleteBreak(
    actorUserId: string,
    businessId: string,
    staffId: string,
    entryId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.staffBreak.findFirst({ where: { id: entryId, businessId, staffId } });
      if (!existing) {
        throw this.scheduleEntryNotFound();
      }
      await tx.staffBreak.delete({ where: { id: entryId } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.break_deleted',
        entityType: 'staff_break',
        entityId: entryId,
        metadata: { staffId, branchId: existing.branchId },
        ...meta,
      });
    });
  }

  // ---------------------------------------------------------------- time off (UTC instants)

  async listTimeOff(
    businessId: string,
    staffId: string,
    branchId?: string,
  ): Promise<{ timeOff: StaffTimeOffResponseDto[] }> {
    await this.assertStaffExists(this.prisma, businessId, staffId);
    const entries = await this.prisma.staffTimeOff.findMany({
      where: { businessId, staffId, ...(branchId ? { branchId } : {}) },
      orderBy: { startsAt: 'asc' },
    });
    return { timeOff: entries.map((entry) => this.toTimeOffResponse(entry)) };
  }

  async createTimeOff(
    actorUserId: string,
    businessId: string,
    staffId: string,
    dto: CreateTimeOffDto,
    meta: RequestMeta,
  ): Promise<{ timeOff: StaffTimeOffResponseDto }> {
    const startsAt = this.parseInstant(dto.startsAt, 'startsAt');
    const endsAt = this.parseInstant(dto.endsAt, 'endsAt');
    this.assertInstantOrder(startsAt, endsAt);

    const created = await this.prisma.$transaction(async (tx) => {
      await this.assertStaffAndBranch(tx, businessId, staffId, dto.branchId);
      await this.assertNoTimeOffOverlap(tx, businessId, staffId, dto.branchId, startsAt, endsAt);
      const entry = await tx.staffTimeOff.create({
        data: {
          businessId,
          staffId,
          branchId: dto.branchId,
          startsAt,
          endsAt,
          reason: dto.reason ?? null,
        },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.time_off_created',
        entityType: 'staff_time_off',
        entityId: entry.id,
        metadata: { staffId, branchId: dto.branchId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
        ...meta,
      });
      return entry;
    });
    return { timeOff: this.toTimeOffResponse(created) };
  }

  async updateTimeOff(
    actorUserId: string,
    businessId: string,
    staffId: string,
    entryId: string,
    dto: UpdateTimeOffDto,
    meta: RequestMeta,
  ): Promise<{ timeOff: StaffTimeOffResponseDto }> {
    const providedFields = this.providedFields(dto);
    this.assertNotEmpty(providedFields);

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.staffTimeOff.findFirst({ where: { id: entryId, businessId, staffId } });
      if (!existing) {
        throw this.scheduleEntryNotFound();
      }
      const branchId = dto.branchId ?? existing.branchId;
      const startsAt = dto.startsAt !== undefined ? this.parseInstant(dto.startsAt, 'startsAt') : existing.startsAt;
      const endsAt = dto.endsAt !== undefined ? this.parseInstant(dto.endsAt, 'endsAt') : existing.endsAt;
      const reason = dto.reason !== undefined ? dto.reason : existing.reason;
      this.assertInstantOrder(startsAt, endsAt);
      await this.assertStaffAndBranch(tx, businessId, staffId, branchId);
      await this.assertNoTimeOffOverlap(tx, businessId, staffId, branchId, startsAt, endsAt, entryId);
      const entry = await tx.staffTimeOff.update({
        where: { id: entryId },
        data: { branchId, startsAt, endsAt, reason },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.time_off_updated',
        entityType: 'staff_time_off',
        entityId: entry.id,
        metadata: { staffId, fields: providedFields },
        ...meta,
      });
      return entry;
    });
    return { timeOff: this.toTimeOffResponse(updated) };
  }

  async deleteTimeOff(
    actorUserId: string,
    businessId: string,
    staffId: string,
    entryId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.staffTimeOff.findFirst({ where: { id: entryId, businessId, staffId } });
      if (!existing) {
        throw this.scheduleEntryNotFound();
      }
      await tx.staffTimeOff.delete({ where: { id: entryId } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.time_off_deleted',
        entityType: 'staff_time_off',
        entityId: entryId,
        metadata: { staffId, branchId: existing.branchId },
        ...meta,
      });
    });
  }

  // ---------------------------------------------------------------- validation helpers

  private async assertStaffExists(client: ScheduleClient, businessId: string, staffId: string): Promise<void> {
    const staff = await client.staffProfile.findFirst({
      where: { id: staffId, businessId },
      select: { id: true },
    });
    if (!staff) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found.');
    }
  }

  private async assertStaffAndBranch(
    tx: Prisma.TransactionClient,
    businessId: string,
    staffId: string,
    branchId: string,
  ): Promise<void> {
    await this.assertStaffExists(tx, businessId, staffId);
    const branch = await tx.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    }
    const assignment = await tx.staffBranch.findFirst({
      where: { businessId, staffId, branchId },
      select: { id: true },
    });
    if (!assignment) {
      throw new ApiError(
        422,
        'STAFF_NOT_ASSIGNED_TO_BRANCH',
        'The staff member is not assigned to this branch.',
        [{ field: 'branchId', messages: ['Staff member is not assigned to this branch.'] }],
      );
    }
  }

  private assertLocalOrder(startTime: string, endTime: string, endField: string): void {
    if (!localTimeRangeIsOrdered(startTime, endTime)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: endField, messages: [`${endField} must be after startTime.`] },
      ]);
    }
  }

  private parseInstant(value: string, field: string): Date {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field, messages: [`${field} must be a valid ISO 8601 instant.`] },
      ]);
    }
    return date;
  }

  private assertInstantOrder(startsAt: Date, endsAt: Date): void {
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'endsAt', messages: ['endsAt must be after startsAt.'] },
      ]);
    }
  }

  private async assertNoWorkingHourOverlap(
    tx: Prisma.TransactionClient,
    businessId: string,
    staffId: string,
    branchId: string,
    dayOfWeek: number,
    startTime: string,
    endTime: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await tx.staffWorkingHour.findMany({
      where: {
        businessId,
        staffId,
        branchId,
        dayOfWeek,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    const conflict = existing.find((entry) =>
      localTimeRangesOverlap(entry.startTime, entry.endTime, startTime, endTime),
    );
    if (conflict) {
      throw new ApiError(409, 'SCHEDULE_CONFLICT', 'Working hours overlap an existing interval for this staff member and branch.', {
        conflictingId: conflict.id,
        dayOfWeek,
        startTime,
        endTime,
      });
    }
  }

  private async assertNoBreakOverlap(
    tx: Prisma.TransactionClient,
    businessId: string,
    staffId: string,
    branchId: string,
    dayOfWeek: number,
    startTime: string,
    endTime: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await tx.staffBreak.findMany({
      where: {
        businessId,
        staffId,
        branchId,
        dayOfWeek,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    const conflict = existing.find((entry) =>
      localTimeRangesOverlap(entry.startTime, entry.endTime, startTime, endTime),
    );
    if (conflict) {
      throw new ApiError(409, 'SCHEDULE_CONFLICT', 'Break overlaps an existing break for this staff member and branch.', {
        conflictingId: conflict.id,
        dayOfWeek,
        startTime,
        endTime,
      });
    }
  }

  private async assertNoTimeOffOverlap(
    tx: Prisma.TransactionClient,
    businessId: string,
    staffId: string,
    branchId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ): Promise<void> {
    const conflict = await tx.staffTimeOff.findFirst({
      where: {
        businessId,
        staffId,
        branchId,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
    });
    if (conflict) {
      throw new ApiError(409, 'TIME_OFF_CONFLICT', 'Time off overlaps an existing time-off record for this staff member and branch.', {
        conflictingId: conflict.id,
        startsAt: conflict.startsAt.toISOString(),
        endsAt: conflict.endsAt.toISOString(),
      });
    }
  }

  private providedFields(dto: object): string[] {
    return Object.entries(dto as Record<string, unknown>)
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field)
      .sort();
  }

  private assertNotEmpty(fields: string[]): void {
    if (fields.length === 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'body', messages: ['Provide at least one field to update.'] },
      ]);
    }
  }

  private scheduleEntryNotFound(): ApiError {
    return new ApiError(404, 'SCHEDULE_ENTRY_NOT_FOUND', 'Schedule entry not found.');
  }

  private toWorkingHourResponse(entry: StaffWorkingHour): StaffWorkingHourResponseDto {
    return {
      id: entry.id,
      branchId: entry.branchId,
      dayOfWeek: entry.dayOfWeek,
      startTime: entry.startTime,
      endTime: entry.endTime,
    };
  }

  private toBreakResponse(entry: StaffBreak): StaffBreakResponseDto {
    return {
      id: entry.id,
      branchId: entry.branchId,
      dayOfWeek: entry.dayOfWeek,
      startTime: entry.startTime,
      endTime: entry.endTime,
      name: entry.name,
    };
  }

  private toTimeOffResponse(entry: StaffTimeOff): StaffTimeOffResponseDto {
    return {
      id: entry.id,
      branchId: entry.branchId,
      startsAt: entry.startsAt.toISOString(),
      endsAt: entry.endsAt.toISOString(),
      reason: entry.reason,
    };
  }
}
