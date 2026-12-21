import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { Prisma, type StaffProfile } from '../generated/prisma/client.js';
import type {
  AssignStaffBranchDto,
  AssignStaffServiceDto,
  CreateStaffDto,
  UpdateStaffDto,
} from './dto/staff.dto.js';
import type { StaffResponseDto } from './dto/staff-response.dto.js';

const staffInclude = {
  branchAssignments: { select: { branchId: true }, orderBy: { createdAt: 'asc' } },
  qualifications: { select: { serviceId: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.StaffProfileInclude;

type StaffWithAssignments = Prisma.StaffProfileGetPayload<{ include: typeof staffInclude }>;

function staffConflict(message: string): ApiError {
  return new ApiError(409, 'USER_ALREADY_LINKED_TO_STAFF', message, [
    { field: 'userId', messages: [message] },
  ]);
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(businessId: string): Promise<{ staff: StaffResponseDto[] }> {
    const staff = await this.prisma.staffProfile.findMany({
      where: { businessId },
      include: staffInclude,
      orderBy: { createdAt: 'asc' },
    });
    return { staff: staff.map((profile) => this.toResponse(profile)) };
  }

  async create(
    actorUserId: string,
    businessId: string,
    dto: CreateStaffDto,
    meta: RequestMeta,
  ): Promise<{ staff: StaffResponseDto }> {
    try {
      const profile = await this.prisma.$transaction(async (tx) => {
        if (dto.userId !== undefined) {
          await this.assertUserExists(tx, dto.userId);
          await this.assertUserNotLinked(tx, businessId, dto.userId);
        }
        const created = await tx.staffProfile.create({
          data: {
            businessId,
            userId: dto.userId ?? null,
            name: dto.name,
            email: dto.email ?? null,
            phone: dto.phone ?? null,
            title: dto.title ?? null,
          },
          include: staffInclude,
        });
        await this.audit.record(tx, {
          businessId,
          actorUserId,
          action: 'staff.created',
          entityType: 'staff',
          entityId: created.id,
          metadata: { name: created.name, linkedUserId: created.userId },
          ...meta,
        });
        return created;
      });
      return { staff: this.toResponse(profile) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw staffConflict('This user account is already linked to a staff profile in this business.');
      }
      throw error;
    }
  }

  async getOne(businessId: string, staffId: string): Promise<{ staff: StaffResponseDto }> {
    const staff = await this.findStaff(this.prisma, businessId, staffId);
    return { staff: this.toResponse(staff) };
  }

  async update(
    actorUserId: string,
    businessId: string,
    staffId: string,
    dto: UpdateStaffDto,
    meta: RequestMeta,
  ): Promise<{ staff: StaffResponseDto }> {
    const providedFields = Object.entries(dto as Record<string, unknown>)
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field)
      .sort();
    if (providedFields.length === 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'body', messages: ['Provide at least one field to update.'] },
      ]);
    }

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await this.findStaff(tx, businessId, staffId);
        if (dto.userId !== undefined && dto.userId !== null) {
          await this.assertUserExists(tx, dto.userId);
          await this.assertUserNotLinked(tx, businessId, dto.userId, staffId);
        }
        const data: Prisma.StaffProfileUncheckedUpdateInput = {};
        if (dto.name !== undefined) data.name = dto.name;
        if (dto.email !== undefined) data.email = dto.email;
        if (dto.phone !== undefined) data.phone = dto.phone;
        if (dto.title !== undefined) data.title = dto.title;
        if (dto.userId !== undefined) data.userId = dto.userId;
        const profile = await tx.staffProfile.update({
          where: { id: staffId },
          data,
          include: staffInclude,
        });
        await this.audit.record(tx, {
          businessId,
          actorUserId,
          action: 'staff.updated',
          entityType: 'staff',
          entityId: staffId,
          metadata: { fields: providedFields },
          ...meta,
        });
        return profile;
      });
      return { staff: this.toResponse(updated) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw staffConflict('This user account is already linked to a staff profile in this business.');
      }
      throw error;
    }
  }

  async setActive(
    actorUserId: string,
    businessId: string,
    staffId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<{ staff: StaffResponseDto }> {
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.findStaff(tx, businessId, staffId);
      const profile = await tx.staffProfile.update({
        where: { id: staffId },
        data: { isActive },
        include: staffInclude,
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: isActive ? 'staff.activated' : 'staff.deactivated',
        entityType: 'staff',
        entityId: staffId,
        ...meta,
      });
      return profile;
    });
    return { staff: this.toResponse(updated) };
  }

  async assignBranch(
    actorUserId: string,
    businessId: string,
    staffId: string,
    dto: AssignStaffBranchDto,
    meta: RequestMeta,
  ): Promise<{ staffId: string; branchIds: string[] }> {
    const branchIds = await this.prisma.$transaction(async (tx) => {
      await this.findStaff(tx, businessId, staffId);
      const branch = await tx.branch.findFirst({
        where: { id: dto.branchId, businessId },
        select: { id: true },
      });
      if (!branch) {
        throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
      }
      const existing = await tx.staffBranch.findFirst({
        where: { businessId, staffId, branchId: dto.branchId },
        select: { id: true },
      });
      if (!existing) {
        await tx.staffBranch.create({ data: { businessId, staffId, branchId: dto.branchId } });
        await this.audit.record(tx, {
          businessId,
          actorUserId,
          action: 'staff.branch_assigned',
          entityType: 'staff',
          entityId: staffId,
          metadata: { branchId: dto.branchId },
          ...meta,
        });
      }
      const assignments = await tx.staffBranch.findMany({
        where: { businessId, staffId },
        select: { branchId: true },
        orderBy: { createdAt: 'asc' },
      });
      return assignments.map((item) => item.branchId);
    });
    return { staffId, branchIds };
  }

  async removeBranch(
    actorUserId: string,
    businessId: string,
    staffId: string,
    branchId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.findStaff(tx, businessId, staffId);
      const assignment = await tx.staffBranch.findFirst({
        where: { businessId, staffId, branchId },
      });
      if (!assignment) {
        throw new ApiError(404, 'STAFF_BRANCH_ASSIGNMENT_NOT_FOUND', 'Staff member is not assigned to that branch.');
      }
      const [workingHours, breaks, timeOff] = await Promise.all([
        tx.staffWorkingHour.count({ where: { businessId, staffId, branchId } }),
        tx.staffBreak.count({ where: { businessId, staffId, branchId } }),
        tx.staffTimeOff.count({ where: { businessId, staffId, branchId } }),
      ]);
      if (workingHours + breaks + timeOff > 0) {
        throw new ApiError(
          409,
          'STAFF_BRANCH_IN_USE',
          'Remove the branch schedule entries before removing this staff member from the branch.',
          { branchId },
        );
      }
      await tx.staffBranch.delete({ where: { id: assignment.id } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.branch_removed',
        entityType: 'staff',
        entityId: staffId,
        metadata: { branchId },
        ...meta,
      });
    });
  }

  async assignService(
    actorUserId: string,
    businessId: string,
    staffId: string,
    dto: AssignStaffServiceDto,
    meta: RequestMeta,
  ): Promise<{ staffId: string; serviceIds: string[] }> {
    const serviceIds = await this.prisma.$transaction(async (tx) => {
      await this.findStaff(tx, businessId, staffId);
      const service = await tx.service.findFirst({
        where: { id: dto.serviceId, businessId },
        select: { id: true },
      });
      if (!service) {
        throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
      }
      const existing = await tx.staffService.findFirst({
        where: { businessId, staffId, serviceId: dto.serviceId },
        select: { id: true },
      });
      if (!existing) {
        await tx.staffService.create({ data: { businessId, staffId, serviceId: dto.serviceId } });
        await this.audit.record(tx, {
          businessId,
          actorUserId,
          action: 'staff.service_assigned',
          entityType: 'staff',
          entityId: staffId,
          metadata: { serviceId: dto.serviceId },
          ...meta,
        });
      }
      const qualifications = await tx.staffService.findMany({
        where: { businessId, staffId },
        select: { serviceId: true },
        orderBy: { createdAt: 'asc' },
      });
      return qualifications.map((item) => item.serviceId);
    });
    return { staffId, serviceIds };
  }

  async removeService(
    actorUserId: string,
    businessId: string,
    staffId: string,
    serviceId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.findStaff(tx, businessId, staffId);
      const qualification = await tx.staffService.findFirst({
        where: { businessId, staffId, serviceId },
      });
      if (!qualification) {
        throw new ApiError(404, 'STAFF_SERVICE_ASSIGNMENT_NOT_FOUND', 'Staff member is not qualified for that service.');
      }
      await tx.staffService.delete({ where: { id: qualification.id } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'staff.service_removed',
        entityType: 'staff',
        entityId: staffId,
        metadata: { serviceId },
        ...meta,
      });
    });
  }

  private async assertUserExists(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) {
      throw new ApiError(422, 'INVALID_USER', 'The selected user account does not exist.', [
        { field: 'userId', messages: ['User does not exist.'] },
      ]);
    }
  }

  private async assertUserNotLinked(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    excludeStaffId?: string,
  ): Promise<void> {
    const existing = await tx.staffProfile.findFirst({
      where: {
        businessId,
        userId,
        ...(excludeStaffId ? { id: { not: excludeStaffId } } : {}),
      },
      select: { id: true },
    });
    if (existing) {
      throw staffConflict('This user account is already linked to a staff profile in this business.');
    }
  }

  private async findStaff(
    client: PrismaService | Prisma.TransactionClient,
    businessId: string,
    staffId: string,
  ): Promise<StaffWithAssignments> {
    const staff = await client.staffProfile.findFirst({
      where: { id: staffId, businessId },
      include: staffInclude,
    });
    if (!staff) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found.');
    }
    return staff;
  }

  private toResponse(profile: StaffProfile & StaffWithAssignments): StaffResponseDto {
    return {
      id: profile.id,
      businessId: profile.businessId,
      userId: profile.userId,
      name: profile.name,
      email: profile.email,
      phone: profile.phone,
      title: profile.title,
      isActive: profile.isActive,
      branchIds: profile.branchAssignments.map((item) => item.branchId),
      serviceIds: profile.qualifications.map((item) => item.serviceId),
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }
}
