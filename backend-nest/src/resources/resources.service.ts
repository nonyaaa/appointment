import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { Prisma, type Resource } from '../generated/prisma/client.js';
import { ResourceCapacityMode } from '../generated/prisma/enums.js';
import type {
  AssignResourceServiceBranchDto,
  CreateResourceDto,
  UpdateResourceDto,
} from './dto/resource.dto.js';
import type { ResourceResponseDto } from './dto/resource-response.dto.js';

const resourceInclude = {
  serviceBranches: {
    select: { serviceId: true, branchId: true },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.ResourceInclude;

type ResourceWithAssignments = Prisma.ResourceGetPayload<{ include: typeof resourceInclude }>;

@Injectable()
export class ResourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(businessId: string): Promise<{ resources: ResourceResponseDto[] }> {
    const resources = await this.prisma.resource.findMany({
      where: { businessId },
      include: resourceInclude,
      orderBy: { createdAt: 'asc' },
    });
    return { resources: resources.map((resource) => this.toResponse(resource)) };
  }

  async create(
    actorUserId: string,
    businessId: string,
    dto: CreateResourceDto,
    meta: RequestMeta,
  ): Promise<{ resource: ResourceResponseDto }> {
    const capacityMode = dto.capacityMode ?? ResourceCapacityMode.EXCLUSIVE;
    const capacity = dto.capacity ?? 1;
    this.assertCapacity(capacityMode, capacity);

    const created = await this.prisma.$transaction(async (tx) => {
      await this.assertBranchExists(tx, businessId, dto.branchId);
      const resource = await tx.resource.create({
        data: {
          businessId,
          branchId: dto.branchId,
          name: dto.name,
          type: dto.type,
          capacityMode,
          capacity,
        },
        include: resourceInclude,
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'resource.created',
        entityType: 'resource',
        entityId: resource.id,
        metadata: {
          name: resource.name,
          type: resource.type,
          branchId: resource.branchId,
          capacityMode: resource.capacityMode,
          capacity: resource.capacity,
        },
        ...meta,
      });
      return resource;
    });
    return { resource: this.toResponse(created) };
  }

  async getOne(businessId: string, resourceId: string): Promise<{ resource: ResourceResponseDto }> {
    const resource = await this.findResource(this.prisma, businessId, resourceId);
    return { resource: this.toResponse(resource) };
  }

  async update(
    actorUserId: string,
    businessId: string,
    resourceId: string,
    dto: UpdateResourceDto,
    meta: RequestMeta,
  ): Promise<{ resource: ResourceResponseDto }> {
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
      const existing = await this.findResource(tx, businessId, resourceId);
      const branchId = dto.branchId ?? existing.branchId;
      if (branchId !== existing.branchId) {
        await this.assertBranchExists(tx, businessId, branchId);
        const assignmentCount = await tx.resourceServiceBranch.count({ where: { businessId, resourceId } });
        if (assignmentCount > 0) {
          throw new ApiError(
            409,
            'RESOURCE_HAS_SERVICE_ASSIGNMENTS',
            'Remove the resource service-branch assignments before moving it to another branch.',
          );
        }
      }

      const capacityMode = dto.capacityMode ?? existing.capacityMode;
      const capacity = dto.capacity ?? existing.capacity;
      this.assertCapacity(capacityMode, capacity);

      const resource = await tx.resource.update({
        where: { id: resourceId },
        data: {
          name: dto.name ?? existing.name,
          type: dto.type ?? existing.type,
          branchId,
          capacityMode,
          capacity,
        },
        include: resourceInclude,
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'resource.updated',
        entityType: 'resource',
        entityId: resourceId,
        metadata: { fields: providedFields },
        ...meta,
      });
      return resource;
    });
    return { resource: this.toResponse(updated) };
  }

  async setActive(
    actorUserId: string,
    businessId: string,
    resourceId: string,
    isActive: boolean,
    meta: RequestMeta,
  ): Promise<{ resource: ResourceResponseDto }> {
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.findResource(tx, businessId, resourceId);
      const resource = await tx.resource.update({
        where: { id: resourceId },
        data: { isActive },
        include: resourceInclude,
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: isActive ? 'resource.activated' : 'resource.deactivated',
        entityType: 'resource',
        entityId: resourceId,
        ...meta,
      });
      return resource;
    });
    return { resource: this.toResponse(updated) };
  }

  async listServiceBranches(
    businessId: string,
    resourceId: string,
  ): Promise<{ assignments: Array<{ resourceId: string; serviceId: string; branchId: string }> }> {
    await this.findResource(this.prisma, businessId, resourceId);
    const assignments = await this.prisma.resourceServiceBranch.findMany({
      where: { businessId, resourceId },
      orderBy: { createdAt: 'asc' },
    });
    return {
      assignments: assignments.map((assignment) => ({
        resourceId: assignment.resourceId,
        serviceId: assignment.serviceId,
        branchId: assignment.branchId,
      })),
    };
  }

  async assignServiceBranch(
    actorUserId: string,
    businessId: string,
    resourceId: string,
    dto: AssignResourceServiceBranchDto,
    meta: RequestMeta,
  ): Promise<{ assignment: { resourceId: string; serviceId: string; branchId: string } }> {
    const assignment = await this.prisma.$transaction(async (tx) => {
      const resource = await this.findResource(tx, businessId, resourceId);
      await this.assertBranchExists(tx, businessId, dto.branchId);
      if (resource.branchId !== dto.branchId) {
        throw new ApiError(
          422,
          'RESOURCE_BRANCH_MISMATCH',
          'The resource belongs to a different branch than the requested service-branch combination.',
          [{ field: 'branchId', messages: ['Resource branch does not match branchId.'] }],
        );
      }
      const service = await tx.service.findFirst({
        where: { id: dto.serviceId, businessId },
        select: { id: true },
      });
      if (!service) {
        throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
      }
      const serviceBranch = await tx.serviceBranch.findFirst({
        where: { businessId, serviceId: dto.serviceId, branchId: dto.branchId },
        select: { id: true },
      });
      if (!serviceBranch) {
        throw new ApiError(
          422,
          'SERVICE_NOT_ASSIGNED_TO_BRANCH',
          'Assign the service to the branch before assigning resources to that service-branch combination.',
          [{ field: 'serviceId', messages: ['Service is not assigned to the branch.'] }],
        );
      }
      const existing = await tx.resourceServiceBranch.findFirst({
        where: { businessId, resourceId, serviceId: dto.serviceId, branchId: dto.branchId },
      });
      if (existing) {
        return existing;
      }
      const created = await tx.resourceServiceBranch.create({
        data: {
          businessId,
          resourceId,
          serviceId: dto.serviceId,
          branchId: dto.branchId,
        },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'resource.service_branch_assigned',
        entityType: 'resource',
        entityId: resourceId,
        metadata: { serviceId: dto.serviceId, branchId: dto.branchId },
        ...meta,
      });
      return created;
    });
    return {
      assignment: {
        resourceId: assignment.resourceId,
        serviceId: assignment.serviceId,
        branchId: assignment.branchId,
      },
    };
  }

  async removeServiceBranch(
    actorUserId: string,
    businessId: string,
    resourceId: string,
    serviceId: string,
    branchId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.findResource(tx, businessId, resourceId);
      const assignment = await tx.resourceServiceBranch.findFirst({
        where: { businessId, resourceId, serviceId, branchId },
      });
      if (!assignment) {
        throw new ApiError(
          404,
          'RESOURCE_SERVICE_ASSIGNMENT_NOT_FOUND',
          'Resource is not assigned to that service-branch combination.',
        );
      }
      await tx.resourceServiceBranch.delete({ where: { id: assignment.id } });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'resource.service_branch_removed',
        entityType: 'resource',
        entityId: resourceId,
        metadata: { serviceId, branchId },
        ...meta,
      });
    });
  }

  private assertCapacity(capacityMode: ResourceCapacityMode, capacity: number): void {
    if (capacity < 1 || capacity > 1000) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'capacity', messages: ['capacity must be between 1 and 1000.'] },
      ]);
    }
    if (capacityMode === ResourceCapacityMode.EXCLUSIVE && capacity !== 1) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'capacity', messages: ['EXCLUSIVE resources must have capacity 1.'] },
      ]);
    }
  }

  private async assertBranchExists(
    client: PrismaService | Prisma.TransactionClient,
    businessId: string,
    branchId: string,
  ): Promise<void> {
    const branch = await client.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    }
  }

  private async findResource(
    client: PrismaService | Prisma.TransactionClient,
    businessId: string,
    resourceId: string,
  ): Promise<ResourceWithAssignments> {
    const resource = await client.resource.findFirst({
      where: { id: resourceId, businessId },
      include: resourceInclude,
    });
    if (!resource) {
      throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
    }
    return resource;
  }

  private toResponse(resource: Resource & ResourceWithAssignments): ResourceResponseDto {
    return {
      id: resource.id,
      businessId: resource.businessId,
      branchId: resource.branchId,
      name: resource.name,
      type: resource.type,
      capacityMode: resource.capacityMode,
      capacity: resource.capacity,
      isActive: resource.isActive,
      serviceBranches: resource.serviceBranches.map((assignment) => ({
        serviceId: assignment.serviceId,
        branchId: assignment.branchId,
      })),
      createdAt: resource.createdAt.toISOString(),
      updatedAt: resource.updatedAt.toISOString(),
    };
  }
}
