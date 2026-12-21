import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { generateOpaqueToken, sha256Hex } from '../common/crypto/tokens.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { Prisma, type QueueTicket } from '../generated/prisma/client.js';
import { QueueTicketStatus } from '../generated/prisma/enums.js';
import type { CreateQueueTicketDto, UpdateQueueTicketStatusDto } from './dto/queue.dto.js';

const GUEST_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class QueuesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async create(
    actorUserId: string,
    businessId: string,
    dto: CreateQueueTicketDto,
    meta: RequestMeta,
  ): Promise<{ ticket: QueueTicketResponse }> {
    const branch = await this.prisma.branch.findFirst({ where: { id: dto.branchId, businessId }, select: { id: true, isActive: true } });
    if (!branch) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    if (!branch.isActive) throw new ApiError(422, 'BRANCH_INACTIVE', 'The selected branch is inactive.');

    if (dto.serviceId) {
      const sb = await this.prisma.serviceBranch.findFirst({ where: { businessId, branchId: dto.branchId, serviceId: dto.serviceId }, select: { id: true } });
      if (!sb) throw new ApiError(422, 'SERVICE_NOT_ASSIGNED_TO_BRANCH', 'The selected service is not offered at this branch.');
    }
    if (dto.staffId) {
      const sb = await this.prisma.staffBranch.findFirst({ where: { businessId, staffId: dto.staffId, branchId: dto.branchId }, select: { id: true } });
      if (!sb) throw new ApiError(422, 'STAFF_NOT_ASSIGNED_TO_BRANCH', 'The staff member is not assigned to this branch.');
    }

    const service = dto.serviceId
      ? await this.prisma.service.findFirst({ where: { id: dto.serviceId, businessId }, select: { durationMinutes: true, name: true } })
      : null;

    let attempt = 0;
    while (true) {
      try {
        const result = await this.prisma.$transaction(async (tx) => {
      // next ticket number for the branch today
      const todayStart = new Date();
      todayStart.setUTCHours(0, 0, 0, 0);
      const last = await tx.queueTicket.findFirst({
        where: { businessId, branchId: dto.branchId, createdAt: { gte: todayStart } },
        orderBy: { ticketNumber: 'desc' },
        select: { ticketNumber: true },
      });
      const ticketNumber = (last?.ticketNumber ?? 0) + 1;

      const managementToken = generateOpaqueToken();
      const managementTokenHash = sha256Hex(managementToken);
      const managementTokenExpiresAt = new Date(Date.now() + GUEST_TOKEN_TTL_MS);

      const ticket = await tx.queueTicket.create({
        data: {
          businessId,
          branchId: dto.branchId,
          serviceId: dto.serviceId ?? null,
          staffId: dto.staffId ?? null,
          ticketNumber,
          customerName: dto.customerName ?? null,
          customerEmail: dto.customerEmail ?? null,
          customerPhone: dto.customerPhone ?? null,
          notes: dto.notes ?? null,
          managementTokenHash,
          managementTokenExpiresAt,
        },
        include: queueInclude,
      });

      await tx.queueTicketHistory.create({
        data: {
          businessId,
          queueTicketId: ticket.id,
          event: 'CREATED',
          toStatus: 'WAITING',
          actorType: 'BUSINESS_MEMBER',
          actorUserId: actorUserId,
          metadata: { ticketNumber },
        },
      });

      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'queue.ticket_created',
        entityType: 'queue_ticket',
        entityId: ticket.id,
        metadata: { ticketNumber, branchId: dto.branchId },
        ...meta,
      });

      return { ticket, managementToken, managementTokenExpiresAt };
    });
        return result as any;
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt < 5) {
          attempt += 1;
          continue;
        }
        throw err;
      }
    }
  }

  async list(businessId: string, query: { branchId?: string; status?: QueueTicketStatus; page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;
    const where: Prisma.QueueTicketWhereInput = { businessId };
    if (query.branchId) where.branchId = query.branchId;
    if (query.status) where.status = query.status;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.queueTicket.findMany({ where, include: queueInclude, orderBy: [{ createdAt: 'asc' }], skip, take: limit }),
      this.prisma.queueTicket.count({ where }),
    ]);
    return {
      tickets: rows.map((r) => this.toResponse(r)),
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    };
  }

  async getOne(businessId: string, id: string) {
    const t = await this.prisma.queueTicket.findFirst({ where: { id, businessId }, include: queueInclude });
    if (!t) throw new ApiError(404, 'QUEUE_TICKET_NOT_FOUND', 'Queue ticket not found.');
    return { ticket: this.toResponse(t) };
  }

  async callNext(actorUserId: string, businessId: string, branchId: string, meta: RequestMeta) {
    const next = await this.prisma.queueTicket.findFirst({
      where: { businessId, branchId, status: 'WAITING' },
      include: queueInclude,
      orderBy: [{ createdAt: 'asc' }, { ticketNumber: 'asc' }],
    });
    if (!next) throw new ApiError(409, 'QUEUE_EMPTY', 'No waiting tickets.');
    return this.transition(actorUserId, businessId, next.id, 'CALLED', 'CALLED', meta, { calledAt: new Date() });
  }

  async startServing(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    const t = await this.getTicketOrThrow(businessId, id);
    if (t.status !== 'CALLED' && t.status !== 'WAITING') {
      throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Ticket ${t.status} cannot be started.`);
    }
    return this.transition(actorUserId, businessId, id, 'SERVING', 'STARTED', meta, { startedAt: new Date() }, t.status as any);
  }

  async complete(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    const t = await this.getTicketOrThrow(businessId, id);
    if (t.status !== 'SERVING' && t.status !== 'CALLED') {
      throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Ticket ${t.status} cannot be completed.`);
    }
    return this.transition(actorUserId, businessId, id, 'COMPLETED', 'COMPLETED', meta, { completedAt: new Date() }, t.status as any);
  }

  async skip(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    const t = await this.getTicketOrThrow(businessId, id);
    if (t.status !== 'WAITING' && t.status !== 'CALLED') {
      throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Ticket ${t.status} cannot be skipped.`);
    }
    return this.transition(actorUserId, businessId, id, 'SKIPPED', 'SKIPPED', meta, { skippedAt: new Date() }, t.status as any);
  }

  async reopen(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    const t = await this.getTicketOrThrow(businessId, id);
    if (t.status !== 'SKIPPED') {
      throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Ticket ${t.status} cannot be reopened.`);
    }
    return this.transition(actorUserId, businessId, id, 'WAITING', 'REOPENED', meta, {}, t.status as any);
  }

  async cancel(actorUserId: string, businessId: string, id: string, reason: string | null, meta: RequestMeta) {
    const t = await this.getTicketOrThrow(businessId, id);
    if (t.status === 'COMPLETED' || t.status === 'CANCELLED') {
      throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Ticket ${t.status} cannot be cancelled.`);
    }
    return this.transition(actorUserId, businessId, id, 'CANCELLED', 'CANCELLED', meta, { cancelledAt: new Date(), cancellationReason: reason }, t.status as any);
  }

  async getForGuest(reference: string, rawToken: string | undefined) {
    const token = this.requireToken(rawToken);
    const hash = sha256Hex(token);
    const t = await this.prisma.queueTicket.findFirst({ where: { managementTokenHash: hash }, include: queueInclude });
    if (!t || t.managementTokenExpiresAt && t.managementTokenExpiresAt < new Date()) {
      throw new ApiError(404, 'QUEUE_TICKET_NOT_FOUND', 'Queue ticket not found.');
    }
    // verify reference matches ticket number
    const position = await this.position(t);
    t.estimatedWaitMinutes = position * 15;
    return { ticket: this.toResponse(t), position, estimatedWaitMinutes: t.estimatedWaitMinutes };
  }

  async overview(businessId: string, branchId: string) {
    const waiting = await this.prisma.queueTicket.findMany({
      where: { businessId, branchId, status: 'WAITING' },
      include: queueInclude,
      orderBy: [{ createdAt: 'asc' }],
    });
    const serving = await this.prisma.queueTicket.findMany({
      where: { businessId, branchId, status: { in: ['CALLED', 'SERVING'] } },
      include: queueInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });
    const avgService = 15; // minutes, simple
    return {
      branchId,
      waitingCount: waiting.length,
      servingCount: serving.length,
      waiting: waiting.map((t, i) => ({ ...this.toResponse(t), position: i + 1, estimatedWaitMinutes: (i + 1) * avgService })),
      serving: serving.map((t) => this.toResponse(t)),
    };
  }

  private async getTicketOrThrow(businessId: string, id: string) {
    const t = await this.prisma.queueTicket.findFirst({ where: { id, businessId }, include: queueInclude });
    if (!t) throw new ApiError(404, 'QUEUE_TICKET_NOT_FOUND', 'Queue ticket not found.');
    return t;
  }

  private async transition(actorUserId: string, businessId: string, id: string, toStatus: QueueTicketStatus, event: any, meta: RequestMeta, data: any, fromStatus?: QueueTicketStatus) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.queueTicket.findFirst({ where: { id, businessId }, include: queueInclude });
      if (!existing) throw new ApiError(404, 'QUEUE_TICKET_NOT_FOUND', 'Queue ticket not found.');
      const ticket = await tx.queueTicket.update({ where: { id }, data: { status: toStatus, ...data }, include: queueInclude });
      await tx.queueTicketHistory.create({
        data: {
          businessId,
          queueTicketId: id,
          event,
          fromStatus: fromStatus ?? (existing.status as any),
          toStatus,
          actorType: 'BUSINESS_MEMBER',
          actorUserId,
          metadata: data,
        },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: `queue.ticket_${String(event).toLowerCase()}`,
        entityType: 'queue_ticket',
        entityId: id,
        metadata: { from: existing.status, to: toStatus },
        ...meta,
      });
      return ticket;
    });
    return { ticket: this.toResponse(updated) };
  }

  private requireToken(rawToken: string | undefined): string {
    if (!rawToken) throw new ApiError(401, 'UNAUTHENTICATED', 'Management token required.');
    return rawToken;
  }

  private async position(ticket: any): Promise<number> {
    const count = await this.prisma.queueTicket.count({
      where: { businessId: ticket.businessId, branchId: ticket.branchId, status: 'WAITING', createdAt: { lt: ticket.createdAt } },
    });
    return count + 1;
  }

  private toResponse(t: any): QueueTicketResponse {
    return {
      id: t.id,
      businessId: t.businessId,
      branchId: t.branchId,
      serviceId: t.serviceId,
      staffId: t.staffId,
      ticketNumber: t.ticketNumber,
      customerName: t.customerName,
      customerEmail: t.customerEmail,
      customerPhone: t.customerPhone,
      status: t.status,
      notes: t.notes,
      estimatedWaitMinutes: t.estimatedWaitMinutes,
      calledAt: t.calledAt ? t.calledAt.toISOString() : null,
      startedAt: t.startedAt ? t.startedAt.toISOString() : null,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      skippedAt: t.skippedAt ? t.skippedAt.toISOString() : null,
      cancelledAt: t.cancelledAt ? t.cancelledAt.toISOString() : null,
      cancellationReason: t.cancellationReason,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      service: t.service ? { id: t.service.id, name: t.service.name } : null,
      staff: t.staff ? { id: t.staff.id, name: t.staff.name } : null,
      branch: t.branch ? { id: t.branch.id, name: t.branch.name, timezone: t.branch.timezone } : null,
    };
  }
}

const queueInclude = {
  service: { select: { id: true, name: true, durationMinutes: true } },
  staff: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true, timezone: true } },
};

type QueueTicketResponse = {
  id: string;
  businessId: string;
  branchId: string;
  serviceId: string | null;
  staffId: string | null;
  ticketNumber: number;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  status: string;
  notes: string | null;
  estimatedWaitMinutes: number | null;
  calledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  skippedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
  service: { id: string; name: string } | null;
  staff: { id: string; name: string } | null;
  branch: { id: string; name: string; timezone: string } | null;
};
