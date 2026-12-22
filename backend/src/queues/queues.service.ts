import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { generateOpaqueToken, sha256Hex } from '../common/crypto/tokens.js';
import type { RequestMeta } from '../common/http/request-context.js';
import { Prisma } from '../generated/prisma/client.js';
import { QueueTicketStatus } from '../generated/prisma/enums.js';
import type { CreateQueueTicketDto } from './dto/queue.dto.js';

const GUEST_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
/** Used when a ticket has no service (or the service has no duration). */
const DEFAULT_SERVICE_MINUTES = 15;
const ESTIMATE_NOTE =
  'This is an estimate only, not a guarantee. It uses the customers ahead of you and the duration of their services.';

export interface QueueEstimate {
  position: number | null;
  customersAhead: number | null;
  averageServiceMinutes: number;
  estimatedWaitMinutes: number | null;
  estimateNote: string;
}

@Injectable()
export class QueuesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async create(
    actorUserId: string,
    businessId: string,
    dto: CreateQueueTicketDto,
    meta: RequestMeta,
  ): Promise<{
    ticket: QueueTicketResponse;
    managementToken: string;
    managementTokenExpiresAt: Date;
    position: number;
    estimatedWaitMinutes: number;
    estimateBasis: { customersAhead: number; averageServiceMinutes: number };
    estimateNote: string;
  }> {
    const branch = await this.requireBranch(businessId, dto.branchId);

    if (dto.serviceId) {
      const sb = await this.prisma.serviceBranch.findFirst({
        where: { businessId, branchId: dto.branchId, serviceId: dto.serviceId },
        select: { id: true },
      });
      if (!sb) throw new ApiError(422, 'SERVICE_NOT_ASSIGNED_TO_BRANCH', 'The selected service is not offered at this branch.');
    }
    if (dto.staffId) {
      const sb = await this.prisma.staffBranch.findFirst({
        where: { businessId, staffId: dto.staffId, branchId: dto.branchId },
        select: { id: true },
      });
      if (!sb) throw new ApiError(422, 'STAFF_NOT_ASSIGNED_TO_BRANCH', 'The staff member is not assigned to this branch.');
    }

    // Ticket numbers are unique per branch for all time (not per day), so the
    // counter must not reset at midnight. A transaction-scoped advisory lock
    // serialises concurrent creations on the same branch.
    const lockKey = `queue:${businessId}:${dto.branchId}`;
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      const last = await tx.queueTicket.findFirst({
        where: { businessId, branchId: dto.branchId },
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
          actorUserId,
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

    const estimate = await this.estimateForTicket(created.ticket, branch.id, created.ticket.id);
    return {
      ticket: this.toResponse(created.ticket),
      managementToken: created.managementToken,
      managementTokenExpiresAt: created.managementTokenExpiresAt,
      position: estimate.position ?? 0,
      estimatedWaitMinutes: estimate.estimatedWaitMinutes ?? 0,
      estimateBasis: {
        customersAhead: estimate.customersAhead ?? 0,
        averageServiceMinutes: estimate.averageServiceMinutes,
      },
      estimateNote: ESTIMATE_NOTE,
    };
  }

  /**
   * Queue tickets for the signed-in customer, matched by the ticket contact
   * email. Returns only the caller's own tickets with live position/estimate
   * for active tickets; no management tokens are exposed here.
   */
  async listForCustomer(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user?.email) return { tickets: [] };
    const rows = await this.prisma.queueTicket.findMany({
      where: { customerEmail: { equals: user.email, mode: 'insensitive' } },
      include: queueInclude,
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
    const tickets = [];
    for (const row of rows) {
      const active = row.status === 'WAITING' || row.status === 'CALLED' || row.status === 'SERVING';
      const estimate = active ? await this.estimateForTicket(row, row.branchId, row.id) : null;
      tickets.push({
        ...this.toResponse(row),
        position: estimate ? estimate.position : null,
        estimatedWaitMinutes: estimate ? estimate.estimatedWaitMinutes : null,
        estimateBasis: estimate
          ? {
              customersAhead: estimate.customersAhead,
              averageServiceMinutes: estimate.averageServiceMinutes,
            }
          : null,
        estimateNote: ESTIMATE_NOTE,
      });
    }
    return { tickets };
  }

  async list(businessId: string, query: { branchId?: string; status?: QueueTicketStatus; page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;
    const where: Prisma.QueueTicketWhereInput = { businessId };
    if (query.branchId) where.branchId = query.branchId;
    if (query.status) where.status = query.status;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.queueTicket.findMany({ where, include: queueInclude, orderBy: [{ createdAt: 'asc' }, { ticketNumber: 'asc' }], skip, take: limit }),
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

  async history(businessId: string, id: string) {
    await this.getOne(businessId, id);
    const rows = await this.prisma.queueTicketHistory.findMany({
      where: { businessId, queueTicketId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      history: rows.map((h) => ({
        id: h.id,
        event: h.event,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        actorType: h.actorType,
        actorUserId: h.actorUserId,
        metadata: h.metadata,
        createdAt: h.createdAt.toISOString(),
      })),
    };
  }

  async callNext(actorUserId: string, businessId: string, branchId: string, meta: RequestMeta) {
    await this.requireBranch(businessId, branchId);
    const lockKey = `queue:${businessId}:${branchId}`;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const next = await tx.queueTicket.findFirst({
        where: { businessId, branchId, status: 'WAITING' },
        include: queueInclude,
        orderBy: [{ createdAt: 'asc' }, { ticketNumber: 'asc' }],
      });
      if (!next) throw new ApiError(409, 'QUEUE_EMPTY', 'No waiting tickets.');
      const calledAt = new Date();
      const updated = await tx.queueTicket.updateMany({
        where: { id: next.id, businessId, status: 'WAITING' },
        data: { status: 'CALLED', calledAt },
      });
      if (updated.count === 0) {
        throw new ApiError(409, 'CONCURRENT_UPDATE', 'The queue changed while calling the next ticket. Try again.');
      }
      await tx.queueTicketHistory.create({
        data: {
          businessId,
          queueTicketId: next.id,
          event: 'CALLED',
          fromStatus: 'WAITING',
          toStatus: 'CALLED',
          actorType: 'BUSINESS_MEMBER',
          actorUserId,
          metadata: { calledAt: calledAt.toISOString() },
        },
      });
      await this.audit.record(tx, {
        businessId,
        actorUserId,
        action: 'queue.ticket_called',
        entityType: 'queue_ticket',
        entityId: next.id,
        metadata: { from: 'WAITING', to: 'CALLED', ticketNumber: next.ticketNumber },
        ...meta,
      });
      const ticket = await tx.queueTicket.findFirstOrThrow({ where: { id: next.id }, include: queueInclude });
      return { ticket: this.toResponse(ticket) };
    });
  }

  async startServing(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    return this.transition(actorUserId, businessId, id, 'SERVING', 'STARTED', meta, { startedAt: new Date() }, ['CALLED', 'WAITING']);
  }

  async complete(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    return this.transition(actorUserId, businessId, id, 'COMPLETED', 'COMPLETED', meta, { completedAt: new Date() }, ['SERVING', 'CALLED']);
  }

  async skip(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    return this.transition(actorUserId, businessId, id, 'SKIPPED', 'SKIPPED', meta, { skippedAt: new Date() }, ['WAITING', 'CALLED']);
  }

  async reopen(actorUserId: string, businessId: string, id: string, meta: RequestMeta) {
    return this.transition(actorUserId, businessId, id, 'WAITING', 'REOPENED', meta, {}, ['SKIPPED']);
  }

  async cancel(actorUserId: string, businessId: string, id: string, reason: string | null, meta: RequestMeta) {
    return this.transition(
      actorUserId,
      businessId,
      id,
      'CANCELLED',
      'CANCELLED',
      meta,
      { cancelledAt: new Date(), cancellationReason: reason },
      ['WAITING', 'CALLED', 'SERVING', 'SKIPPED'],
    );
  }

  async getForGuest(reference: string, rawToken: string | undefined) {
    const token = this.requireToken(rawToken);
    const hash = sha256Hex(token);
    const t = await this.prisma.queueTicket.findFirst({ where: { managementTokenHash: hash }, include: queueInclude });
    if (!t || (t.managementTokenExpiresAt && t.managementTokenExpiresAt < new Date())) {
      throw new ApiError(404, 'QUEUE_TICKET_NOT_FOUND', 'Queue ticket not found.');
    }
    if (!this.referenceMatches(reference, t.id, t.ticketNumber)) {
      throw new ApiError(404, 'QUEUE_TICKET_NOT_FOUND', 'Queue ticket not found.');
    }
    const estimate = await this.estimateForTicket(t, t.branchId, t.id);
    return {
      ticket: this.toResponse(t),
      position: estimate.position,
      estimatedWaitMinutes: estimate.estimatedWaitMinutes,
      estimateBasis: {
        customersAhead: estimate.customersAhead,
        averageServiceMinutes: estimate.averageServiceMinutes,
      },
      estimateNote: ESTIMATE_NOTE,
    };
  }

  async overview(businessId: string, branchId: string) {
    await this.requireBranch(businessId, branchId);
    const waiting = await this.prisma.queueTicket.findMany({
      where: { businessId, branchId, status: 'WAITING' },
      include: queueInclude,
      orderBy: [{ createdAt: 'asc' }, { ticketNumber: 'asc' }],
    });
    const serving = await this.prisma.queueTicket.findMany({
      where: { businessId, branchId, status: { in: ['CALLED', 'SERVING'] } },
      include: queueInclude,
      orderBy: [{ updatedAt: 'desc' }],
    });
    const active = [...waiting, ...serving];
    const averageServiceMinutes = this.averageServiceMinutes(active);

    let aheadMinutes = 0;
    const waitingWithEstimates = waiting.map((t, index) => {
      const position = index + 1;
      const customersAhead = index;
      const estimatedWaitMinutes = aheadMinutes;
      aheadMinutes += this.serviceMinutes(t);
      return {
        ...this.toResponse(t),
        position,
        estimatedWaitMinutes,
        estimateBasis: { customersAhead, averageServiceMinutes },
      };
    });

    return {
      branchId,
      waitingCount: waiting.length,
      servingCount: serving.length,
      averageServiceMinutes,
      estimateNote: ESTIMATE_NOTE,
      waiting: waitingWithEstimates,
      serving: serving.map((t) => ({ ...this.toResponse(t), position: 0, estimatedWaitMinutes: 0 })),
    };
  }

  private async requireBranch(businessId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true, isActive: true },
    });
    if (!branch) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    return branch;
  }

  private referenceMatches(reference: string, ticketId: string, ticketNumber: number): boolean {
    const normalized = String(reference || '').trim().toLowerCase();
    if (!normalized) return false;
    return (
      normalized === ticketId.toLowerCase() ||
      normalized === String(ticketNumber) ||
      normalized === `t-${ticketNumber}` ||
      normalized === `ticket-${ticketNumber}`
    );
  }

  /** Duration used for one ticket in an estimate (falls back to the default). */
  private serviceMinutes(ticket: { service?: { durationMinutes?: number | null } | null }): number {
    const duration = ticket.service?.durationMinutes;
    return typeof duration === 'number' && duration > 0 ? duration : DEFAULT_SERVICE_MINUTES;
  }

  private averageServiceMinutes(tickets: Array<{ service?: { durationMinutes?: number | null } | null }>): number {
    if (tickets.length === 0) return DEFAULT_SERVICE_MINUTES;
    const total = tickets.reduce((sum, t) => sum + this.serviceMinutes(t), 0);
    return Math.round(total / tickets.length);
  }

  /**
   * Position and wait estimate for one ticket:
   * - WAITING: position = place in the FIFO waiting list; wait = sum of the
   *   service durations of the waiting customers ahead (default 15 min each).
   * - CALLED / SERVING: position 0 and wait 0 (it is the customer's turn).
   * - Any other status: no position and no wait.
   */
  private async estimateForTicket(
    ticket: { businessId: string; branchId: string; status: string; id?: string },
    branchId: string,
    ticketId?: string,
  ): Promise<QueueEstimate> {
    const waiting = await this.prisma.queueTicket.findMany({
      where: { businessId: ticket.businessId, branchId, status: 'WAITING' },
      include: queueInclude,
      orderBy: [{ createdAt: 'asc' }, { ticketNumber: 'asc' }],
    });
    const current = ticketId
      ? waiting.find((w) => w.id === ticketId)
      : waiting.find((w) => !ticket.id || w.id === ticket.id);
    const averageServiceMinutes = this.averageServiceMinutes(waiting);
    if (ticket.status === 'WAITING' && current) {
      const index = waiting.findIndex((w) => w.id === current.id);
      const ahead = waiting.slice(0, index);
      const estimatedWaitMinutes = ahead.reduce((sum, w) => sum + this.serviceMinutes(w), 0);
      return {
        position: index + 1,
        customersAhead: index,
        averageServiceMinutes,
        estimatedWaitMinutes,
        estimateNote: ESTIMATE_NOTE,
      };
    }
    if (ticket.status === 'CALLED' || ticket.status === 'SERVING') {
      return {
        position: 0,
        customersAhead: 0,
        averageServiceMinutes,
        estimatedWaitMinutes: 0,
        estimateNote: ESTIMATE_NOTE,
      };
    }
    return {
      position: null,
      customersAhead: null,
      averageServiceMinutes,
      estimatedWaitMinutes: null,
      estimateNote: ESTIMATE_NOTE,
    };
  }

  private async transition(
    actorUserId: string,
    businessId: string,
    id: string,
    toStatus: QueueTicketStatus,
    event: 'STARTED' | 'COMPLETED' | 'SKIPPED' | 'REOPENED' | 'CANCELLED',
    meta: RequestMeta,
    data: Prisma.QueueTicketUpdateManyMutationInput,
    allowedFrom: QueueTicketStatus[],
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.queueTicket.findFirst({ where: { id, businessId }, include: queueInclude });
      if (!existing) throw new ApiError(404, 'QUEUE_TICKET_NOT_FOUND', 'Queue ticket not found.');
      if (!allowedFrom.includes(existing.status)) {
        throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Ticket ${existing.status} cannot be changed to ${toStatus}.`);
      }
      const updated = await tx.queueTicket.updateMany({
        where: { id, businessId, status: existing.status },
        data: { status: toStatus, ...data },
      });
      if (updated.count === 0) {
        throw new ApiError(409, 'CONCURRENT_UPDATE', 'Ticket changed by another request. Refresh and try again.');
      }
      await tx.queueTicketHistory.create({
        data: {
          businessId,
          queueTicketId: id,
          event,
          fromStatus: existing.status,
          toStatus,
          actorType: 'BUSINESS_MEMBER',
          actorUserId,
          metadata: JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue,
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
      const ticket = await tx.queueTicket.findFirstOrThrow({ where: { id }, include: queueInclude });
      return { ticket: this.toResponse(ticket) };
    });
  }

  private requireToken(rawToken: string | undefined): string {
    if (!rawToken) throw new ApiError(401, 'UNAUTHENTICATED', 'Management token required.');
    return rawToken;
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
      estimatedWaitMinutes: t.estimatedWaitMinutes ?? null,
      calledAt: t.calledAt ? t.calledAt.toISOString() : null,
      startedAt: t.startedAt ? t.startedAt.toISOString() : null,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      skippedAt: t.skippedAt ? t.skippedAt.toISOString() : null,
      cancelledAt: t.cancelledAt ? t.cancelledAt.toISOString() : null,
      cancellationReason: t.cancellationReason,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      business: t.business ? { id: t.business.id, name: t.business.name } : null,
      service: t.service ? { id: t.service.id, name: t.service.name, durationMinutes: t.service.durationMinutes ?? null } : null,
      staff: t.staff ? { id: t.staff.id, name: t.staff.name } : null,
      branch: t.branch ? { id: t.branch.id, name: t.branch.name, timezone: t.branch.timezone } : null,
    };
  }
}

const queueInclude = {
  business: { select: { id: true, name: true } },
  service: { select: { id: true, name: true, durationMinutes: true } },
  staff: { select: { id: true, name: true } },
  branch: { select: { id: true, name: true, timezone: true } },
};

export type QueueTicketResponse = {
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
  business: { id: string; name: string } | null;
  service: { id: string; name: string; durationMinutes: number | null } | null;
  staff: { id: string; name: string } | null;
  branch: { id: string; name: string; timezone: string } | null;
};
