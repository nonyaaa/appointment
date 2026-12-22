import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { sha256Hex } from '../common/crypto/tokens.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { Prisma, type Business } from '../generated/prisma/client.js';
import { BusinessRole } from '../generated/prisma/enums.js';
import type { CreateBusinessDto } from './dto/create-business.dto.js';
import type { UpdateBusinessDto } from './dto/update-business.dto.js';
import type { BusinessResponseDto } from './dto/business-response.dto.js';
import { BusinessReadinessService } from './business-readiness.service.js';

const IDEMPOTENCY_SCOPE = 'businesses.create';
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export interface CreateBusinessResponse {
  business: BusinessResponseDto;
}

export interface BusinessListResponse {
  businesses: BusinessResponseDto[];
}

export interface CreateBusinessResult {
  statusCode: number;
  body: CreateBusinessResponse;
  replayed: boolean;
}

interface IdempotencyRecord {
  id: string;
  requestHash: string;
  responseStatus: number | null;
  responseBody: unknown;
  expiresAt: Date;
}

interface ActingUser {
  id: string;
  email: string;
}

function generateBusinessSlug(name: string): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '') || 'business';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

@Injectable()
export class BusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly readiness: BusinessReadinessService,
  ) {}

  async create(
    user: ActingUser,
    dto: CreateBusinessDto,
    rawIdempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<CreateBusinessResult> {
    const key = this.normalizeIdempotencyKey(rawIdempotencyKey);
    if (!key) {
      const business = await this.prisma.$transaction((tx) => this.createInTransaction(tx, user, dto, meta));
      return { statusCode: 201, body: { business }, replayed: false };
    }

    const requestHash = sha256Hex(
      JSON.stringify({
        name: dto.name,
        categoryId: dto.categoryId ?? null,
        timezone: dto.timezone ?? null,
      }),
    );

    const existing = await this.findIdempotencyRecord(user.id, key);
    if (existing) {
      if (existing.expiresAt.getTime() > Date.now()) {
        return this.replay(existing, requestHash);
      }
      await this.prisma.idempotencyKey.deleteMany({
        where: { id: existing.id, expiresAt: { lte: new Date() } },
      });
    }

    try {
      const body = await this.prisma.$transaction(async (tx) => {
        await tx.idempotencyKey.create({
          data: {
            userId: user.id,
            scope: IDEMPOTENCY_SCOPE,
            key,
            requestHash,
            expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
          },
        });
        const business = await this.createInTransaction(tx, user, dto, meta);
        const responseBody: CreateBusinessResponse = { business };
        await tx.idempotencyKey.update({
          where: { userId_scope_key: { userId: user.id, scope: IDEMPOTENCY_SCOPE, key } },
          data: {
            responseStatus: 201,
            responseBody: responseBody as unknown as Prisma.InputJsonValue,
            resourceId: business.id,
          },
        });
        return responseBody;
      });
      return { statusCode: 201, body, replayed: false };
    } catch (error) {
      // A concurrent request with the same key committed first. Prisma raises P2002
      // on the idempotency key. Fetch the stored response and replay it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const record = await this.findIdempotencyRecord(user.id, key);
        if (record) {
          if (record.expiresAt.getTime() <= Date.now()) {
            await this.prisma.idempotencyKey.deleteMany({
              where: { id: record.id, expiresAt: { lte: new Date() } },
            });
            return this.create(user, dto, key, meta);
          }
          return this.replay(record, requestHash);
        }
      }
      throw error;
    }
  }

  async list(userId: string): Promise<BusinessListResponse> {
    const memberships = await this.prisma.businessMember.findMany({
      where: { userId },
      include: { business: true },
      orderBy: { createdAt: 'asc' },
    });
    return { businesses: memberships.map((membership) => this.toResponse(membership.business, membership.role)) };
  }

  async getOne(businessId: string, role: BusinessRole): Promise<CreateBusinessResponse> {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) {
      throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
    }
    return { business: this.toResponse(business, role) };
  }

  async update(
    actorUserId: string,
    businessId: string,
    role: BusinessRole,
    dto: UpdateBusinessDto,
    meta: RequestMeta,
  ): Promise<CreateBusinessResponse> {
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
      if (dto.categoryId !== undefined && dto.categoryId !== null) {
        await this.assertCategoryExists(tx, dto.categoryId);
      }

      const data: Prisma.BusinessUncheckedUpdateInput = {};
      if (dto.name !== undefined) data.name = dto.name;
      if (dto.categoryId !== undefined) data.categoryId = dto.categoryId;
      if (dto.timezone !== undefined) data.timezone = dto.timezone;
      if (dto.slotStepMinutes !== undefined) data.slotStepMinutes = dto.slotStepMinutes;
      if (dto.minNoticeMinutes !== undefined) data.minNoticeMinutes = dto.minNoticeMinutes;
      if (dto.maxAdvanceDays !== undefined) data.maxAdvanceDays = dto.maxAdvanceDays;
      if (dto.cancelCutoffMinutes !== undefined) data.cancelCutoffMinutes = dto.cancelCutoffMinutes;
      if (dto.rescheduleCutoffMinutes !== undefined) data.rescheduleCutoffMinutes = dto.rescheduleCutoffMinutes;
      if (dto.emailNotificationsEnabled !== undefined) data.emailNotificationsEnabled = dto.emailNotificationsEnabled;
      if (dto.appointmentReminderMinutes !== undefined) data.appointmentReminderMinutes = dto.appointmentReminderMinutes;

      const business = await tx.business.update({ where: { id: businessId }, data });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'business.updated',
        entityType: 'business',
        entityId: businessId,
        metadata: { fields: providedFields },
        ...meta,
      });
      return business;
    });

    return { business: this.toResponse(updated, role) };
  }

  async publish(
    actorUserId: string,
    businessId: string,
    role: BusinessRole,
    meta: RequestMeta,
  ): Promise<CreateBusinessResponse> {
    const readiness = await this.readiness.getReadiness(businessId);
    if (!readiness.ready) {
      throw new ApiError(422, 'BUSINESS_NOT_READY', 'The business is not ready to publish.', {
        missing: readiness.missing,
        checks: readiness.checks,
        branches: readiness.branches,
      });
    }

    const business = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.business.findUniqueOrThrow({ where: { id: businessId } });
      if (existing.publishedAt) {
        return existing;
      }
      const updated = await tx.business.update({
        where: { id: businessId },
        data: { publishedAt: new Date() },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'business.published',
        entityType: 'business',
        entityId: businessId,
        ...meta,
      });
      return updated;
    });
    return { business: this.toResponse(business, role) };
  }

  async unpublish(
    actorUserId: string,
    businessId: string,
    role: BusinessRole,
    meta: RequestMeta,
  ): Promise<CreateBusinessResponse> {
    const business = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.business.findUniqueOrThrow({ where: { id: businessId } });
      if (!existing.publishedAt) {
        return existing;
      }
      const updated = await tx.business.update({
        where: { id: businessId },
        data: { publishedAt: null },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'business.unpublished',
        entityType: 'business',
        entityId: businessId,
        ...meta,
      });
      return updated;
    });
    return { business: this.toResponse(business, role) };
  }

  private async createInTransaction(
    tx: Prisma.TransactionClient,
    user: ActingUser,
    dto: CreateBusinessDto,
    meta: RequestMeta,
  ): Promise<BusinessResponseDto> {
    if (dto.categoryId !== undefined) {
      await this.assertCategoryExists(tx, dto.categoryId);
    }

    // 1. Business
    const business = await tx.business.create({
      data: {
        name: dto.name,
        slug: generateBusinessSlug(dto.name),
        categoryId: dto.categoryId ?? null,
        ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
        createdByUserId: user.id,
      },
    });

    // 2. Server-assigned OWNER membership. Client input is never used for the role.
    await tx.businessMember.create({
      data: { businessId: business.id, userId: user.id, role: BusinessRole.OWNER },
    });

    // 3. Audit entry, inside the same transaction.
    await this.audit.record(tx, {
      businessId: business.id,
      actorUserId: user.id,
      action: 'business.created',
      entityType: 'business',
      entityId: business.id,
      metadata: { slug: business.slug, timezone: business.timezone },
      ...meta,
    });

    return this.toResponse(business, BusinessRole.OWNER);
  }

  private async assertCategoryExists(tx: Prisma.TransactionClient, categoryId: string): Promise<void> {
    const category = await tx.category.findUnique({ where: { id: categoryId }, select: { id: true } });
    if (!category) {
      throw new ApiError(422, 'INVALID_CATEGORY', 'The selected category does not exist.', [
        { field: 'categoryId', messages: ['Category does not exist.'] },
      ]);
    }
  }

  private normalizeIdempotencyKey(rawKey: string | undefined): string | undefined {
    if (rawKey === undefined) {
      return undefined;
    }
    const key = rawKey.trim();
    if (key.length < 1 || key.length > 200 || !/^[\x21-\x7E]+$/.test(key)) {
      throw new ApiError(
        400,
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key must be 1 to 200 printable ASCII characters.',
      );
    }
    return key;
  }

  private async findIdempotencyRecord(userId: string, key: string): Promise<IdempotencyRecord | null> {
    const record = await this.prisma.idempotencyKey.findUnique({
      where: { userId_scope_key: { userId, scope: IDEMPOTENCY_SCOPE, key } },
      select: { id: true, requestHash: true, responseStatus: true, responseBody: true, expiresAt: true },
    });
    return record;
  }

  private replay(record: IdempotencyRecord, requestHash: string): CreateBusinessResult {
    if (record.requestHash !== requestHash) {
      throw new ApiError(
        422,
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used with a different request.',
      );
    }
    if (record.responseStatus === null || record.responseBody === null) {
      throw new ApiError(
        409,
        'IDEMPOTENCY_IN_PROGRESS',
        'A request with this Idempotency-Key is still in progress. Retry shortly.',
      );
    }
    return {
      statusCode: record.responseStatus,
      body: record.responseBody as CreateBusinessResponse,
      replayed: true,
    };
  }

  private toResponse(business: Business, role: BusinessRole): BusinessResponseDto {
    return {
      id: business.id,
      name: business.name,
      slug: business.slug,
      categoryId: business.categoryId,
      timezone: business.timezone,
      bookingConfirmationMode: business.bookingConfirmationMode,
      pendingHoldMinutes: business.pendingHoldMinutes,
      slotStepMinutes: business.slotStepMinutes,
      minNoticeMinutes: business.minNoticeMinutes,
      maxAdvanceDays: business.maxAdvanceDays,
      cancelCutoffMinutes: business.cancelCutoffMinutes,
      rescheduleCutoffMinutes: business.rescheduleCutoffMinutes,
      emailNotificationsEnabled: business.emailNotificationsEnabled,
      appointmentReminderMinutes: business.appointmentReminderMinutes,
      publishedAt: business.publishedAt ? business.publishedAt.toISOString() : null,
      isPublished: business.publishedAt !== null,
      rejectedAt: business.rejectedAt ? business.rejectedAt.toISOString() : null,
      rejectedReason: business.rejectedReason ?? null,
      role,
      createdAt: business.createdAt.toISOString(),
      updatedAt: business.updatedAt.toISOString(),
    };
  }
}
