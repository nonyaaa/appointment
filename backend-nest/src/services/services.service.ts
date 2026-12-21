import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { Prisma, type Service } from '../generated/prisma/client.js';
import type { AssignServiceBranchDto, CreateServiceDto, UpdateServiceDto } from './dto/service.dto.js';
import type {
  ServiceBranchesResponseDto,
  ServiceResponseDto,
} from './dto/service-response.dto.js';

type ServiceWithBranches = Service & { branchAssignments: Array<{ branchId: string }> };

@Injectable()
export class ServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(businessId: string): Promise<{ services: ServiceResponseDto[] }> {
    const services = await this.prisma.service.findMany({
      where: { businessId },
      include: { branchAssignments: { select: { branchId: true }, orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
    return { services: services.map((service) => this.toResponse(service)) };
  }

  async create(
    actorUserId: string,
    businessId: string,
    dto: CreateServiceDto,
    meta: RequestMeta,
  ): Promise<{ service: ServiceResponseDto }> {
    const service = await this.prisma.$transaction(async (tx) => {
      const created = await tx.service.create({
        data: {
          businessId,
          name: dto.name,
          description: dto.description ?? null,
          durationMinutes: dto.durationMinutes,
          preBufferMinutes: dto.preBufferMinutes ?? 0,
          postBufferMinutes: dto.postBufferMinutes ?? 0,
          priceAmount: dto.priceAmount ?? 0,
          currency: dto.currency ?? 'ETB',
        },
        include: { branchAssignments: { select: { branchId: true } } },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'service.created',
        entityType: 'service',
        entityId: created.id,
        metadata: { name: created.name, durationMinutes: created.durationMinutes },
        ...meta,
      });
      return created;
    });
    return { service: this.toResponse(service) };
  }

  async getOne(businessId: string, serviceId: string): Promise<{ service: ServiceResponseDto }> {
    const service = await this.findService(this.prisma, businessId, serviceId);
    return { service: this.toResponse(service) };
  }

  async update(
    actorUserId: string,
    businessId: string,
    serviceId: string,
    dto: UpdateServiceDto,
    meta: RequestMeta,
  ): Promise<{ service: ServiceResponseDto }> {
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
      await this.findService(tx, businessId, serviceId);
      const data: Prisma.ServiceUncheckedUpdateInput = {};
      if (dto.name !== undefined) data.name = dto.name;
      if (dto.description !== undefined) data.description = dto.description;
      if (dto.durationMinutes !== undefined) data.durationMinutes = dto.durationMinutes;
      if (dto.preBufferMinutes !== undefined) data.preBufferMinutes = dto.preBufferMinutes;
      if (dto.postBufferMinutes !== undefined) data.postBufferMinutes = dto.postBufferMinutes;
      if (dto.priceAmount !== undefined) data.priceAmount = dto.priceAmount;
      if (dto.currency !== undefined) data.currency = dto.currency;
      const service = await tx.service.update({
        where: { id: serviceId },
        data,
        include: { branchAssignments: { select: { branchId: true }, orderBy: { createdAt: 'asc' } } },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'service.updated',
        entityType: 'service',
        entityId: serviceId,
        metadata: { fields: providedFields },
        ...meta,
      });
      return service;
    });
    return { service: this.toResponse(updated) };
  }

  async setActive(
    actorUserId: string,
    businessId: string,
    serviceId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<{ service: ServiceResponseDto }> {
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.findService(tx, businessId, serviceId);
      const service = await tx.service.update({
        where: { id: serviceId },
        data: { isActive },
        include: { branchAssignments: { select: { branchId: true }, orderBy: { createdAt: 'asc' } } },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: isActive ? 'service.activated' : 'service.deactivated',
        entityType: 'service',
        entityId: serviceId,
        ...meta,
      });
      return service;
    });
    return { service: this.toResponse(updated) };
  }

  async assignBranch(
    actorUserId: string,
    businessId: string,
    serviceId: string,
    dto: AssignServiceBranchDto,
    meta: RequestMeta,
  ): Promise<{ serviceId: string; branchIds: string[] }> {
    const result = await this.prisma.$transaction(async (tx) => {
      await this.findService(tx, businessId, serviceId);
      const branch = await tx.branch.findFirst({
        where: { id: dto.branchId, businessId },
        select: { id: true },
      });
      if (!branch) {
        throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
      }
      const existing = await tx.serviceBranch.findFirst({
        where: { businessId, serviceId, branchId: dto.branchId },
        select: { id: true },
      });
      if (!existing) {
        await tx.serviceBranch.create({
          data: { businessId, serviceId, branchId: dto.branchId },
        });
        await this.audit.record(tx, {
          businessId,
          actorUserId,
          action: 'service.branch_assigned',
          entityType: 'service',
          entityId: serviceId,
          metadata: { branchId: dto.branchId },
          ...meta,
        });
      }
      const assignments = await tx.serviceBranch.findMany({
        where: { businessId, serviceId },
        select: { branchId: true },
        orderBy: { createdAt: 'asc' },
      });
      return assignments.map((item) => item.branchId);
    });
    return { serviceId, branchIds: result };
  }

  async removeBranch(
    actorUserId: string,
    businessId: string,
    serviceId: string,
    branchId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.findService(tx, businessId, serviceId);
      const assignment = await tx.serviceBranch.findFirst({
        where: { businessId, serviceId, branchId },
      });
      if (!assignment) {
        throw new ApiError(404, 'SERVICE_BRANCH_ASSIGNMENT_NOT_FOUND', 'Service is not assigned to that branch.');
      }
      await tx.serviceBranch.delete({ where: { id: assignment.id } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'service.branch_removed',
        entityType: 'service',
        entityId: serviceId,
        metadata: { branchId },
        ...meta,
      });
    });
  }

  async listBranches(businessId: string, serviceId: string): Promise<ServiceBranchesResponseDto> {
    await this.findService(this.prisma, businessId, serviceId);
    const assignments = await this.prisma.serviceBranch.findMany({
      where: { businessId, serviceId },
      include: { branch: { select: { id: true, name: true, isActive: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const branches = assignments.map((assignment) => assignment.branch);
    return { branches, branchIds: branches.map((branch) => branch.id) };
  }

  private async findService(
    client: PrismaService | Prisma.TransactionClient,
    businessId: string,
    serviceId: string,
  ): Promise<ServiceWithBranches> {
    const service = await client.service.findFirst({
      where: { id: serviceId, businessId },
      include: { branchAssignments: { select: { branchId: true }, orderBy: { createdAt: 'asc' } } },
    });
    if (!service) {
      throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
    }
    return service;
  }

  private toResponse(service: ServiceWithBranches): ServiceResponseDto {
    return {
      id: service.id,
      businessId: service.businessId,
      name: service.name,
      description: service.description,
      durationMinutes: service.durationMinutes,
      preBufferMinutes: service.preBufferMinutes,
      postBufferMinutes: service.postBufferMinutes,
      priceAmount: service.priceAmount,
      currency: service.currency,
      isActive: service.isActive,
      branchIds: service.branchAssignments.map((assignment) => assignment.branchId),
      createdAt: service.createdAt.toISOString(),
      updatedAt: service.updatedAt.toISOString(),
    };
  }
}
