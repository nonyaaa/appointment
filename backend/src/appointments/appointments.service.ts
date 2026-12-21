import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationOutboxService } from '../notifications/notification-outbox.service.js';
import { ApiError } from '../common/errors/api-error.js';
import { generateOpaqueToken, sha256Hex } from '../common/crypto/tokens.js';
import type { AuthenticatedUser, RequestMeta } from '../common/http/request-context.js';
import { Prisma, type AppointmentHistory } from '../generated/prisma/client.js';
import type { AppointmentStatus } from '../generated/prisma/enums.js';
import {
  DAY_MS,
  GUEST_MANAGEMENT_TTL_MS,
  MINUTE_MS,
  bookingStaffInclude,
  findExclusiveResourcesForServiceBranch,
  lockResourceRows,
  lockStaffRows,
  resolveBookingSlot,
  staffIneligibilityReasons,
  type BookingStaffRow,
  type ExclusiveResourceInfo,
} from './booking-engine.js';
import {
  appointmentInclude,
  toAppointmentResponse,
  type AppointmentWithRelations,
} from './appointment.mapper.js';
import { generateBookingReference } from './booking-reference.js';
import { buildAppointmentNotification } from './appointment-notifications.js';
import type {
  CancelAppointmentDto,
  CreateAppointmentDto,
  ListBusinessAppointmentsQueryDto,
  ListMyAppointmentsQueryDto,
  RescheduleAppointmentDto,
  UpdateAppointmentStatusDto,
} from './dto/appointment.dto.js';
import type {
  AppointmentEnvelopeDto,
  AppointmentHistoryEntryDto,
  AppointmentHistoryResponseDto,
  AppointmentListResponseDto,
  AppointmentResponseDto,
  GuestAppointmentEnvelopeDto,
} from './dto/appointment-response.dto.js';

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;
const GUEST_TOKEN_MAX_LENGTH = 512;

interface BookingActor {
  isGuest: boolean;
  userId: string | null;
  guestName: string | null;
  guestEmail: string | null;
  guestPhone: string | null;
}

interface LifecycleActor {
  actorType: 'CUSTOMER' | 'GUEST' | 'BUSINESS_MEMBER' | 'STAFF';
  actorUserId: string | null;
  actorStaffId: string | null;
  isBusinessMember: boolean;
}

interface BookingBusinessSettings {
  id: string;
  slotStepMinutes: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  cancelCutoffMinutes: number;
  rescheduleCutoffMinutes: number;
  bookingConfirmationMode: string;
}

interface IdempotencyRecord {
  id: string;
  requestHash: string;
  responseStatus: number | null;
  responseBody: unknown;
  expiresAt: Date;
}

export interface CreateAppointmentResult {
  statusCode: number;
  body: GuestAppointmentEnvelopeDto;
  replayed: boolean;
}

function validationError(field: string, message: string): ApiError {
  return new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', [
    { field, messages: [message] },
  ]);
}

function appointmentNotFound(): ApiError {
  return new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found.');
}

@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: NotificationOutboxService,
  ) {}

  // ---------------------------------------------------------------------------
  // Booking creation
  // ---------------------------------------------------------------------------

  async create(
    user: AuthenticatedUser | null,
    dto: CreateAppointmentDto,
    rawIdempotencyKey: string | undefined,
    meta: RequestMeta,
  ): Promise<CreateAppointmentResult> {
    const key = this.normalizeIdempotencyKey(rawIdempotencyKey);
    const startsAt = this.parseInstant(dto.startsAt, 'startsAt');
    const actor = this.resolveBookingActor(user, dto);
    const scope = actor.isGuest
      ? `guest:${dto.businessId}:${sha256Hex((actor.guestEmail ?? '').toLowerCase())}`
      : `user:${actor.userId}`;
    const requestHash = sha256Hex(
      JSON.stringify({
        businessId: dto.businessId,
        branchId: dto.branchId,
        serviceId: dto.serviceId,
        staffId: dto.staffId ?? null,
        startsAt: startsAt.toISOString(),
        customerNotes: dto.customerNotes ?? null,
        actorType: actor.isGuest ? 'GUEST' : 'CUSTOMER',
        userId: actor.userId,
        guestName: actor.isGuest ? dto.guestName ?? null : null,
        guestEmail: actor.isGuest ? dto.guestEmail ?? null : null,
        guestPhone: actor.isGuest ? dto.guestPhone ?? null : null,
      }),
    );

    if (key) {
      const existing = await this.findIdempotencyRecord(scope, key);
      if (existing) {
        if (existing.expiresAt.getTime() > Date.now()) {
          return this.replayIdempotent(existing, requestHash);
        }
        await this.prisma.bookingIdempotency.deleteMany({
          where: { id: existing.id, expiresAt: { lte: new Date() } },
        });
      }
    }

    try {
      const result = await this.createWithReferenceRetry(actor, dto, startsAt, key ? { scope, key, requestHash } : null, meta);
      await this.dispatchNotificationsSafely(dto.businessId);
      return result;
    } catch (error) {
      if (key && this.isIdempotencyCollision(error)) {
        const record = await this.findIdempotencyRecord(scope, key);
        if (record) {
          if (record.expiresAt.getTime() <= Date.now()) {
            await this.prisma.bookingIdempotency.deleteMany({
              where: { id: record.id, expiresAt: { lte: new Date() } },
            });
            return this.create(user, dto, key, meta);
          }
          return this.replayIdempotent(record, requestHash);
        }
      }
      throw this.mapConcurrencyError(error);
    }
  }

  private async createWithReferenceRetry(
    actor: BookingActor,
    dto: CreateAppointmentDto,
    startsAt: Date,
    idempotency: { scope: string; key: string; requestHash: string } | null,
    meta: RequestMeta,
  ): Promise<CreateAppointmentResult> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const bookingReference = generateBookingReference();
      try {
        return await this.prisma.$transaction(
          (tx) => this.createInTransaction(tx, actor, dto, startsAt, bookingReference, idempotency, meta),
          TRANSACTION_OPTIONS,
        );
      } catch (error) {
        lastError = error;
        if (this.isBookingReferenceCollision(error) && attempt < 2) {
          continue;
        }
        throw error;
      }
    }
    throw lastError;
  }

  private async createInTransaction(
    tx: Prisma.TransactionClient,
    actor: BookingActor,
    dto: CreateAppointmentDto,
    startsAt: Date,
    bookingReference: string,
    idempotency: { scope: string; key: string; requestHash: string } | null,
    meta: RequestMeta,
  ): Promise<CreateAppointmentResult> {
    const now = new Date();
    if (idempotency) {
      // Unique (scope, key) serializes concurrent requests with the same key.
      await tx.bookingIdempotency.create({
        data: {
          scope: idempotency.scope,
          key: idempotency.key,
          requestHash: idempotency.requestHash,
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });
    }

    let customerUser: { id: string; email: string; name: string | null } | null = null;
    if (!actor.isGuest) {
      customerUser = await tx.user.findUnique({
        where: { id: actor.userId ?? '' },
        select: { id: true, email: true, name: true },
      });
      if (!customerUser) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
    }

    const business = await tx.business.findUnique({
      where: { id: dto.businessId },
      select: {
        id: true,
        slotStepMinutes: true,
        minNoticeMinutes: true,
        maxAdvanceDays: true,
        cancelCutoffMinutes: true,
        rescheduleCutoffMinutes: true,
        bookingConfirmationMode: true,
        emailNotificationsEnabled: true,
        appointmentReminderMinutes: true,
      },
    });
    if (!business) {
      throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
    }
    if (business.bookingConfirmationMode !== 'AUTO_CONFIRM') {
      throw new ApiError(
        422,
        'MANUAL_APPROVAL_NOT_SUPPORTED',
        'Manual approval bookings are not supported in this phase.',
      );
    }

    const branch = await tx.branch.findFirst({
      where: { id: dto.branchId, businessId: dto.businessId },
      select: { id: true, name: true, timezone: true, isActive: true },
    });
    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    }
    if (!branch.isActive) {
      throw new ApiError(422, 'BRANCH_INACTIVE', 'The selected branch is inactive.');
    }

    const service = await tx.service.findFirst({
      where: { id: dto.serviceId, businessId: dto.businessId },
      select: {
        id: true,
        name: true,
        durationMinutes: true,
        preBufferMinutes: true,
        postBufferMinutes: true,
        priceAmount: true,
        currency: true,
        isActive: true,
      },
    });
    if (!service) {
      throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
    }
    if (!service.isActive) {
      throw new ApiError(422, 'SERVICE_INACTIVE', 'The selected service is inactive.');
    }

    const serviceBranch = await tx.serviceBranch.findFirst({
      where: { businessId: dto.businessId, branchId: dto.branchId, serviceId: dto.serviceId },
      select: { id: true },
    });
    if (!serviceBranch) {
      throw new ApiError(
        422,
        'SERVICE_NOT_ASSIGNED_TO_BRANCH',
        'The selected service is not offered at the selected branch.',
      );
    }

    this.assertBookingTimeWindow(startsAt, now, business);

    const staffRows = await this.loadEligibleStaff(tx, dto.businessId, branch.id, service.id, dto.staffId);
    await lockStaffRows(tx, dto.businessId, staffRows.map((row) => row.id));
    const exclusiveResources = await findExclusiveResourcesForServiceBranch(
      tx,
      dto.businessId,
      branch.id,
      service.id,
    );
    await lockResourceRows(tx, dto.businessId, exclusiveResources.map((resource) => resource.id));

    const resolution = await resolveBookingSlot({
      tx,
      businessId: dto.businessId,
      branch: { id: branch.id, timezone: branch.timezone },
      service: {
        id: service.id,
        durationMinutes: service.durationMinutes,
        preBufferMinutes: service.preBufferMinutes,
        postBufferMinutes: service.postBufferMinutes,
      },
      slotStepMinutes: business.slotStepMinutes,
      staffRows,
      startsAtMs: startsAt.getTime(),
      exclusiveResources,
    });
    if (!resolution.ok) {
      throw new ApiError(409, 'SLOT_UNAVAILABLE', resolution.failure.message, {
        reason: resolution.failure.reason,
      });
    }

    const { staff, candidate, resource } = resolution.slot;
    const startsAtDate = new Date(candidate.startMs);
    const endsAtDate = new Date(candidate.endMs);
    const occupiedStartsAt = new Date(candidate.occupiedStartMs);
    const occupiedEndsAt = new Date(candidate.occupiedEndMs);

    const managementToken = actor.isGuest ? generateOpaqueToken() : null;
    const managementTokenHash = managementToken ? sha256Hex(managementToken) : null;
    const managementTokenExpiresAt = managementToken
      ? new Date(endsAtDate.getTime() + GUEST_MANAGEMENT_TTL_MS)
      : null;

    const customerName = actor.isGuest ? actor.guestName : customerUser?.name ?? null;
    const customerEmail = actor.isGuest ? actor.guestEmail : customerUser?.email ?? null;
    const customerPhone = actor.isGuest ? actor.guestPhone : null;

    const appointment = await tx.appointment.create({
      data: {
        businessId: dto.businessId,
        branchId: branch.id,
        serviceId: service.id,
        staffId: staff.id,
        customerUserId: customerUser?.id ?? null,
        bookingReference,
        status: 'CONFIRMED',
        startsAt: startsAtDate,
        endsAt: endsAtDate,
        occupiedStartsAt,
        occupiedEndsAt,
        timezone: branch.timezone,
        branchName: branch.name,
        serviceName: service.name,
        staffName: staff.name,
        serviceDurationMinutes: service.durationMinutes,
        preBufferMinutes: service.preBufferMinutes,
        postBufferMinutes: service.postBufferMinutes,
        priceAmount: service.priceAmount,
        currency: service.currency,
        customerName,
        customerEmail,
        customerPhone,
        customerNotes: dto.customerNotes ?? null,
        isGuest: actor.isGuest,
        managementTokenHash,
        managementTokenExpiresAt,
        resources: resource
          ? {
              create: {
                resourceId: resource.id,
                occupiedStartsAt,
                occupiedEndsAt,
              },
            }
          : undefined,
        history: {
          create: {
            event: 'CREATED',
            toStatus: 'CONFIRMED',
            actorType: actor.isGuest ? 'GUEST' : 'CUSTOMER',
            actorUserId: actor.isGuest ? null : customerUser?.id ?? null,
            metadata: {
              bookingReference,
              startsAt: startsAtDate.toISOString(),
              endsAt: endsAtDate.toISOString(),
              staffId: staff.id,
              resourceId: resource?.id ?? null,
            },
          },
        },
      },
      include: appointmentInclude,
    });

    await this.audit.record(tx, {
      businessId: dto.businessId,
      actorUserId: actor.isGuest ? undefined : customerUser?.id,
      action: 'appointment.created',
      entityType: 'appointment',
      entityId: appointment.id,
      metadata: {
        bookingReference,
        branchId: branch.id,
        serviceId: service.id,
        staffId: staff.id,
        resourceId: resource?.id ?? null,
        startsAt: startsAtDate.toISOString(),
        isGuest: actor.isGuest,
      },
      ...meta,
    });

    if (customerEmail && business.emailNotificationsEnabled) {
      const notification = buildAppointmentNotification('APPOINTMENT_CONFIRMED', {
        bookingReference,
        serviceName: service.name,
        branchName: branch.name,
        staffName: staff.name,
        startsAt: startsAtDate,
        endsAt: endsAtDate,
        timezone: branch.timezone,
        customerName,
      });
      await this.outbox.enqueue(tx, {
        businessId: dto.businessId,
        appointmentId: appointment.id,
        eventType: 'APPOINTMENT_CONFIRMED',
        recipientEmail: customerEmail,
        recipientName: customerName,
        subject: notification.subject,
        bodyText: notification.bodyText,
        bodyHtml: notification.bodyHtml,
        payload: { ...notification.payload, appointmentId: appointment.id } as Prisma.InputJsonValue,
      });

      // Schedule a reminder (deduplicated per appointment).
      const reminderAt = new Date(startsAtDate.getTime() - business.appointmentReminderMinutes * 60_000);
      if (reminderAt.getTime() > Date.now()) {
        const existingReminder = await tx.notificationOutbox.findFirst({
          where: { appointmentId: appointment.id, eventType: 'APPOINTMENT_REMINDER' },
          select: { id: true },
        });
        if (!existingReminder) {
          const reminderNotification = buildAppointmentNotification('APPOINTMENT_CONFIRMED', {
            bookingReference,
            serviceName: service.name,
            branchName: branch.name,
            staffName: staff.name,
            startsAt: startsAtDate,
            endsAt: endsAtDate,
            timezone: branch.timezone,
            customerName,
          });
          await this.outbox.enqueue(tx, {
            businessId: dto.businessId,
            appointmentId: appointment.id,
            eventType: 'APPOINTMENT_REMINDER',
            recipientEmail: customerEmail,
            recipientName: customerName,
            subject: `Reminder: ${reminderNotification.subject}`,
            bodyText: reminderNotification.bodyText,
            bodyHtml: reminderNotification.bodyHtml,
            payload: { ...reminderNotification.payload, appointmentId: appointment.id } as Prisma.InputJsonValue,
            availableAt: reminderAt,
          });
        }
      }
    }

    const appointmentResponse = toAppointmentResponse(appointment);
    const storedBody: AppointmentEnvelopeDto = { appointment: appointmentResponse };

    if (idempotency) {
      await tx.bookingIdempotency.update({
        where: { scope_key: { scope: idempotency.scope, key: idempotency.key } },
        data: {
          responseStatus: 201,
          // Stored body never contains the plaintext guest management token.
          responseBody: storedBody as unknown as Prisma.InputJsonValue,
          appointmentId: appointment.id,
        },
      });
    }

    if (managementToken && managementTokenExpiresAt) {
      return {
        statusCode: 201,
        body: {
          appointment: appointmentResponse,
          managementToken,
          managementTokenExpiresAt: managementTokenExpiresAt.toISOString(),
        },
        replayed: false,
      };
    }
    return { statusCode: 201, body: storedBody, replayed: false };
  }

  // ---------------------------------------------------------------------------
  // Rescheduling
  // ---------------------------------------------------------------------------

  async rescheduleForCustomer(
    userId: string,
    appointmentId: string,
    dto: RescheduleAppointmentDto,
    meta: RequestMeta,
  ): Promise<AppointmentEnvelopeDto> {
    const startsAt = this.parseInstant(dto.startsAt, 'startsAt');
    const actor: LifecycleActor = {
      actorType: 'CUSTOMER',
      actorUserId: userId,
      actorStaffId: null,
      isBusinessMember: false,
    };
    const updated = await this.withBookingErrors(() =>
      this.prisma.$transaction(async (tx) => {
        const appointment = await tx.appointment.findFirst({
          where: { id: appointmentId, customerUserId: userId },
          include: appointmentInclude,
        });
        if (!appointment) {
          throw appointmentNotFound();
        }
        return this.rescheduleInTransaction(tx, appointment, actor, dto, startsAt, meta);
      }, TRANSACTION_OPTIONS),
    );
    await this.dispatchNotificationsSafely(updated.businessId);
    return { appointment: toAppointmentResponse(updated) };
  }

  async rescheduleForGuest(
    bookingReference: string,
    rawToken: string | undefined,
    dto: RescheduleAppointmentDto,
    meta: RequestMeta,
  ): Promise<AppointmentEnvelopeDto> {
    const startsAt = this.parseInstant(dto.startsAt, 'startsAt');
    const token = this.requireGuestToken(rawToken);
    const actor: LifecycleActor = {
      actorType: 'GUEST',
      actorUserId: null,
      actorStaffId: null,
      isBusinessMember: false,
    };
    const updated = await this.withBookingErrors(() =>
      this.prisma.$transaction(async (tx) => {
        const appointment = await this.findGuestAppointment(tx, bookingReference, token);
        return this.rescheduleInTransaction(tx, appointment, actor, dto, startsAt, meta);
      }, TRANSACTION_OPTIONS),
    );
    await this.dispatchNotificationsSafely(updated.businessId);
    return { appointment: toAppointmentResponse(updated) };
  }

  async rescheduleForBusiness(
    businessId: string,
    userId: string,
    appointmentId: string,
    dto: RescheduleAppointmentDto,
    meta: RequestMeta,
  ): Promise<AppointmentEnvelopeDto> {
    const startsAt = this.parseInstant(dto.startsAt, 'startsAt');
    const actor: LifecycleActor = {
      actorType: 'BUSINESS_MEMBER',
      actorUserId: userId,
      actorStaffId: null,
      isBusinessMember: true,
    };
    const updated = await this.withBookingErrors(() =>
      this.prisma.$transaction(async (tx) => {
        const appointment = await tx.appointment.findFirst({
          where: { id: appointmentId, businessId },
          include: appointmentInclude,
        });
        if (!appointment) {
          throw appointmentNotFound();
        }
        return this.rescheduleInTransaction(tx, appointment, actor, dto, startsAt, meta);
      }, TRANSACTION_OPTIONS),
    );
    await this.dispatchNotificationsSafely(updated.businessId);
    return { appointment: toAppointmentResponse(updated) };
  }

  private async rescheduleInTransaction(
    tx: Prisma.TransactionClient,
    appointment: AppointmentWithRelations,
    actor: LifecycleActor,
    dto: RescheduleAppointmentDto,
    startsAt: Date,
    meta: RequestMeta,
  ): Promise<AppointmentWithRelations> {
    const now = new Date();
    if (appointment.status !== 'CONFIRMED') {
      throw new ApiError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Appointments with status ${appointment.status} cannot be rescheduled.`,
      );
    }

    const business = await tx.business.findUniqueOrThrow({
      where: { id: appointment.businessId },
      select: {
        id: true,
        slotStepMinutes: true,
        minNoticeMinutes: true,
        maxAdvanceDays: true,
        cancelCutoffMinutes: true,
        rescheduleCutoffMinutes: true,
        bookingConfirmationMode: true,
        emailNotificationsEnabled: true,
        appointmentReminderMinutes: true,
      },
    });
    if (!actor.isBusinessMember) {
      const cutoffMs = business.rescheduleCutoffMinutes * MINUTE_MS;
      if (now.getTime() > appointment.startsAt.getTime() - cutoffMs) {
        throw new ApiError(
          422,
          'RESCHEDULE_NOT_ALLOWED',
          `Appointments cannot be rescheduled within ${business.rescheduleCutoffMinutes} minutes of the start time.`,
        );
      }
    }

    const branchId = dto.branchId ?? appointment.branchId;
    const serviceId = dto.serviceId ?? appointment.serviceId;
    const staffId = dto.staffId ?? appointment.staffId;

    const branch = await tx.branch.findFirst({
      where: { id: branchId, businessId: appointment.businessId },
      select: { id: true, name: true, timezone: true, isActive: true },
    });
    if (!branch) {
      throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found.');
    }
    if (!branch.isActive) {
      throw new ApiError(422, 'BRANCH_INACTIVE', 'The selected branch is inactive.');
    }

    const service = await tx.service.findFirst({
      where: { id: serviceId, businessId: appointment.businessId },
      select: {
        id: true,
        name: true,
        durationMinutes: true,
        preBufferMinutes: true,
        postBufferMinutes: true,
        priceAmount: true,
        currency: true,
        isActive: true,
      },
    });
    if (!service) {
      throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Service not found.');
    }
    if (!service.isActive) {
      throw new ApiError(422, 'SERVICE_INACTIVE', 'The selected service is inactive.');
    }

    const serviceBranch = await tx.serviceBranch.findFirst({
      where: { businessId: appointment.businessId, branchId, serviceId },
      select: { id: true },
    });
    if (!serviceBranch) {
      throw new ApiError(
        422,
        'SERVICE_NOT_ASSIGNED_TO_BRANCH',
        'The selected service is not offered at the selected branch.',
      );
    }

    this.assertBookingTimeWindow(startsAt, now, business);

    const staffRows = await this.loadEligibleStaff(tx, appointment.businessId, branch.id, service.id, staffId);
    await lockStaffRows(tx, appointment.businessId, [
      appointment.staffId,
      ...staffRows.map((row) => row.id),
    ]);
    const exclusiveResources = await findExclusiveResourcesForServiceBranch(
      tx,
      appointment.businessId,
      branch.id,
      service.id,
    );
    await lockResourceRows(tx, appointment.businessId, exclusiveResources.map((resource) => resource.id));

    const resolution = await resolveBookingSlot({
      tx,
      businessId: appointment.businessId,
      branch: { id: branch.id, timezone: branch.timezone },
      service: {
        id: service.id,
        durationMinutes: service.durationMinutes,
        preBufferMinutes: service.preBufferMinutes,
        postBufferMinutes: service.postBufferMinutes,
      },
      slotStepMinutes: business.slotStepMinutes,
      staffRows,
      startsAtMs: startsAt.getTime(),
      excludeAppointmentId: appointment.id,
      exclusiveResources,
    });
    if (!resolution.ok) {
      throw new ApiError(409, 'SLOT_UNAVAILABLE', resolution.failure.message, {
        reason: resolution.failure.reason,
      });
    }

    const { staff, candidate, resource } = resolution.slot;
    const startsAtDate = new Date(candidate.startMs);
    const endsAtDate = new Date(candidate.endMs);
    const occupiedStartsAt = new Date(candidate.occupiedStartMs);
    const occupiedEndsAt = new Date(candidate.occupiedEndMs);

    const previous = {
      branchId: appointment.branchId,
      branchName: appointment.branchName,
      serviceId: appointment.serviceId,
      serviceName: appointment.serviceName,
      staffId: appointment.staffId,
      staffName: appointment.staffName,
      startsAt: appointment.startsAt.toISOString(),
      endsAt: appointment.endsAt.toISOString(),
    };
    const next = {
      branchId: branch.id,
      branchName: branch.name,
      serviceId: service.id,
      serviceName: service.name,
      staffId: staff.id,
      staffName: staff.name,
      startsAt: startsAtDate.toISOString(),
      endsAt: endsAtDate.toISOString(),
    };

    // Release or reuse existing active allocations. The appointment's own
    // allocation is excluded from conflict checks, so moving within its own
    // interval is allowed.
    const activeAllocations = await tx.appointmentResource.findMany({
      where: { businessId: appointment.businessId, appointmentId: appointment.id, releasedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    const kept = resource ? activeAllocations.find((allocation) => allocation.resourceId === resource.id) : undefined;
    const toRelease = activeAllocations.filter((allocation) => allocation.id !== kept?.id);
    if (toRelease.length > 0) {
      await tx.appointmentResource.updateMany({
        where: { id: { in: toRelease.map((allocation) => allocation.id) } },
        data: { releasedAt: now },
      });
    }
    if (resource) {
      if (kept) {
        await tx.appointmentResource.update({
          where: { id: kept.id },
          data: { occupiedStartsAt, occupiedEndsAt },
        });
      } else {
        await tx.appointmentResource.create({
          data: {
            businessId: appointment.businessId,
            appointmentId: appointment.id,
            resourceId: resource.id,
            occupiedStartsAt,
            occupiedEndsAt,
          },
        });
      }
    }

    const updated = await tx.appointment.update({
      where: { id: appointment.id },
      data: {
        branchId: branch.id,
        serviceId: service.id,
        staffId: staff.id,
        startsAt: startsAtDate,
        endsAt: endsAtDate,
        occupiedStartsAt,
        occupiedEndsAt,
        timezone: branch.timezone,
        branchName: branch.name,
        serviceName: service.name,
        staffName: staff.name,
        serviceDurationMinutes: service.durationMinutes,
        preBufferMinutes: service.preBufferMinutes,
        postBufferMinutes: service.postBufferMinutes,
        priceAmount: service.priceAmount,
        currency: service.currency,
        ...(appointment.isGuest
          ? { managementTokenExpiresAt: new Date(endsAtDate.getTime() + GUEST_MANAGEMENT_TTL_MS) }
          : {}),
      },
      include: appointmentInclude,
    });

    await tx.appointmentHistory.create({
      data: {
        businessId: appointment.businessId,
        appointmentId: appointment.id,
        event: 'RESCHEDULED',
        fromStatus: 'CONFIRMED',
        toStatus: 'CONFIRMED',
        actorType: actor.actorType,
        actorUserId: actor.actorUserId,
        actorStaffId: actor.actorStaffId,
        metadata: {
          previous,
          next,
          releasedResourceIds: toRelease.map((allocation) => allocation.resourceId),
          resourceId: resource?.id ?? null,
        },
      },
    });

    await this.audit.record(tx, {
      businessId: appointment.businessId,
      actorUserId: actor.actorUserId ?? undefined,
      action: 'appointment.rescheduled',
      entityType: 'appointment',
      entityId: appointment.id,
      metadata: { bookingReference: appointment.bookingReference, previous, next },
      ...meta,
    });

    // Cancel any pending reminder from the previous time.
    await tx.notificationOutbox.updateMany({
      where: { appointmentId: appointment.id, status: 'PENDING' },
      data: { status: 'CANCELLED', lastError: 'Appointment rescheduled.' },
    });

    if (appointment.customerEmail && business.emailNotificationsEnabled) {
      const notification = buildAppointmentNotification('APPOINTMENT_RESCHEDULED', {
        bookingReference: appointment.bookingReference,
        serviceName: service.name,
        branchName: branch.name,
        staffName: staff.name,
        startsAt: startsAtDate,
        endsAt: endsAtDate,
        timezone: branch.timezone,
        customerName: appointment.customerName,
        previous: {
          serviceName: appointment.serviceName,
          branchName: appointment.branchName,
          staffName: appointment.staffName,
          startsAt: appointment.startsAt,
          endsAt: appointment.endsAt,
        },
      });
      await this.outbox.enqueue(tx, {
        businessId: appointment.businessId,
        appointmentId: appointment.id,
        eventType: 'APPOINTMENT_RESCHEDULED',
        recipientEmail: appointment.customerEmail,
        recipientName: appointment.customerName,
        subject: notification.subject,
        bodyText: notification.bodyText,
        bodyHtml: notification.bodyHtml,
        payload: { ...notification.payload, appointmentId: appointment.id } as Prisma.InputJsonValue,
      });

      // Schedule a new reminder for the new time.
      const reminderAt = new Date(startsAtDate.getTime() - business.appointmentReminderMinutes * 60_000);
      if (reminderAt.getTime() > Date.now()) {
        const reminderNotification = buildAppointmentNotification('APPOINTMENT_CONFIRMED', {
          bookingReference: appointment.bookingReference,
          serviceName: service.name,
          branchName: branch.name,
          staffName: staff.name,
          startsAt: startsAtDate,
          endsAt: endsAtDate,
          timezone: branch.timezone,
          customerName: appointment.customerName,
        });
        await this.outbox.enqueue(tx, {
          businessId: appointment.businessId,
          appointmentId: appointment.id,
          eventType: 'APPOINTMENT_REMINDER',
          recipientEmail: appointment.customerEmail,
          recipientName: appointment.customerName,
          subject: `Reminder: ${reminderNotification.subject}`,
          bodyText: reminderNotification.bodyText,
          bodyHtml: reminderNotification.bodyHtml,
          payload: { ...reminderNotification.payload, appointmentId: appointment.id } as Prisma.InputJsonValue,
          availableAt: reminderAt,
        });
      }
    }

    return updated;
  }

  // ---------------------------------------------------------------------------
  // Cancellation and lifecycle
  // ---------------------------------------------------------------------------

  async cancelForCustomer(
    userId: string,
    appointmentId: string,
    dto: CancelAppointmentDto,
    meta: RequestMeta,
  ): Promise<AppointmentEnvelopeDto> {
    const actor: LifecycleActor = {
      actorType: 'CUSTOMER',
      actorUserId: userId,
      actorStaffId: null,
      isBusinessMember: false,
    };
    const updated = await this.withBookingErrors(() =>
      this.prisma.$transaction(async (tx) => {
        const appointment = await tx.appointment.findFirst({
          where: { id: appointmentId, customerUserId: userId },
          include: appointmentInclude,
        });
        if (!appointment) {
          throw appointmentNotFound();
        }
        return this.cancelInTransaction(tx, appointment, actor, dto.reason ?? null, meta);
      }, TRANSACTION_OPTIONS),
    );
    await this.dispatchNotificationsSafely(updated.businessId);
    return { appointment: toAppointmentResponse(updated) };
  }

  async cancelForGuest(
    bookingReference: string,
    rawToken: string | undefined,
    dto: CancelAppointmentDto,
    meta: RequestMeta,
  ): Promise<AppointmentEnvelopeDto> {
    const token = this.requireGuestToken(rawToken);
    const actor: LifecycleActor = {
      actorType: 'GUEST',
      actorUserId: null,
      actorStaffId: null,
      isBusinessMember: false,
    };
    const updated = await this.withBookingErrors(() =>
      this.prisma.$transaction(async (tx) => {
        const appointment = await this.findGuestAppointment(tx, bookingReference, token);
        return this.cancelInTransaction(tx, appointment, actor, dto.reason ?? null, meta);
      }, TRANSACTION_OPTIONS),
    );
    await this.dispatchNotificationsSafely(updated.businessId);
    return { appointment: toAppointmentResponse(updated) };
  }

  async cancelForBusiness(
    businessId: string,
    userId: string,
    appointmentId: string,
    dto: CancelAppointmentDto,
    meta: RequestMeta,
  ): Promise<AppointmentEnvelopeDto> {
    const actor: LifecycleActor = {
      actorType: 'BUSINESS_MEMBER',
      actorUserId: userId,
      actorStaffId: null,
      isBusinessMember: true,
    };
    const updated = await this.withBookingErrors(() =>
      this.prisma.$transaction(async (tx) => {
        const appointment = await tx.appointment.findFirst({
          where: { id: appointmentId, businessId },
          include: appointmentInclude,
        });
        if (!appointment) {
          throw appointmentNotFound();
        }
        return this.cancelInTransaction(tx, appointment, actor, dto.reason ?? null, meta);
      }, TRANSACTION_OPTIONS),
    );
    await this.dispatchNotificationsSafely(updated.businessId);
    return { appointment: toAppointmentResponse(updated) };
  }

  private async cancelInTransaction(
    tx: Prisma.TransactionClient,
    appointment: AppointmentWithRelations,
    actor: LifecycleActor,
    reason: string | null,
    meta: RequestMeta,
  ): Promise<AppointmentWithRelations> {
    const now = new Date();
    if (appointment.status !== 'CONFIRMED') {
      throw new ApiError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Appointments with status ${appointment.status} cannot be cancelled.`,
      );
    }
    if (!actor.isBusinessMember) {
      const business = await tx.business.findUniqueOrThrow({
        where: { id: appointment.businessId },
        select: { cancelCutoffMinutes: true },
      });
      const cutoffMs = business.cancelCutoffMinutes * MINUTE_MS;
      if (now.getTime() > appointment.startsAt.getTime() - cutoffMs) {
        throw new ApiError(
          422,
          'CANCELLATION_NOT_ALLOWED',
          `Appointments cannot be cancelled within ${business.cancelCutoffMinutes} minutes of the start time.`,
        );
      }
    }

    await tx.appointmentResource.updateMany({
      where: { businessId: appointment.businessId, appointmentId: appointment.id, releasedAt: null },
      data: { releasedAt: now },
    });

    const updated = await tx.appointment.update({
      where: { id: appointment.id },
      data: { status: 'CANCELLED', cancelledAt: now, cancellationReason: reason },
      include: appointmentInclude,
    });

    await tx.appointmentHistory.create({
      data: {
        businessId: appointment.businessId,
        appointmentId: appointment.id,
        event: 'STATUS_CHANGED',
        fromStatus: 'CONFIRMED',
        toStatus: 'CANCELLED',
        actorType: actor.actorType,
        actorUserId: actor.actorUserId,
        actorStaffId: actor.actorStaffId,
        metadata: { reason },
      },
    });

    await this.audit.record(tx, {
      businessId: appointment.businessId,
      actorUserId: actor.actorUserId ?? undefined,
      action: 'appointment.cancelled',
      entityType: 'appointment',
      entityId: appointment.id,
      metadata: { bookingReference: appointment.bookingReference, reason },
      ...meta,
    });

    // Cancel any pending reminder for this appointment.
    await tx.notificationOutbox.updateMany({
      where: { appointmentId: appointment.id, status: 'PENDING' },
      data: { status: 'CANCELLED', lastError: 'Appointment cancelled.' },
    });

    if (appointment.customerEmail) {
      const notification = buildAppointmentNotification('APPOINTMENT_CANCELLED', {
        bookingReference: appointment.bookingReference,
        serviceName: appointment.serviceName,
        branchName: appointment.branchName,
        staffName: appointment.staffName,
        startsAt: appointment.startsAt,
        endsAt: appointment.endsAt,
        timezone: appointment.timezone,
        customerName: appointment.customerName,
        cancellationReason: reason,
      });
      await this.outbox.enqueue(tx, {
        businessId: appointment.businessId,
        appointmentId: appointment.id,
        eventType: 'APPOINTMENT_CANCELLED',
        recipientEmail: appointment.customerEmail,
        recipientName: appointment.customerName,
        subject: notification.subject,
        bodyText: notification.bodyText,
        bodyHtml: notification.bodyHtml,
        payload: { ...notification.payload, appointmentId: appointment.id } as Prisma.InputJsonValue,
      });
    }

    return updated;
  }

  /**
   * Business-side status change. OWNER/MANAGER may set CANCELLED, COMPLETED, or
   * NO_SHOW. A staff profile linked to the caller's user account may COMPLETE or
   * set NO_SHOW on its own assigned appointments only.
   */
  async updateStatusForBusiness(
    businessId: string,
    userId: string,
    appointmentId: string,
    dto: UpdateAppointmentStatusDto,
    meta: RequestMeta,
  ): Promise<AppointmentEnvelopeDto> {
    const updated = await this.withBookingErrors(() =>
      this.prisma.$transaction(async (tx) => {
        const membership = await tx.businessMember.findUnique({
          where: { businessId_userId: { businessId, userId } },
          select: { role: true },
        });
        const staffProfile = await tx.staffProfile.findFirst({
          where: { businessId, userId },
          select: { id: true },
        });
        if (!membership && !staffProfile) {
          throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
        }

        const appointment = await tx.appointment.findFirst({
          where: { id: appointmentId, businessId },
          include: appointmentInclude,
        });
        if (!appointment) {
          throw appointmentNotFound();
        }

        const isManager = membership?.role === 'OWNER' || membership?.role === 'MANAGER';
        const isAssignedStaff = staffProfile !== null && staffProfile.id === appointment.staffId;

        let actor: LifecycleActor;
        if (isManager) {
          actor = {
            actorType: 'BUSINESS_MEMBER',
            actorUserId: userId,
            actorStaffId: null,
            isBusinessMember: true,
          };
        } else if (isAssignedStaff) {
          if (dto.status === 'CANCELLED') {
            throw new ApiError(
              403,
              'FORBIDDEN',
              'Assigned staff can only complete or mark their own appointments as no-show.',
            );
          }
          actor = {
            actorType: 'STAFF',
            actorUserId: userId,
            actorStaffId: staffProfile.id,
            isBusinessMember: false,
          };
        } else {
          throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
        }

        if (appointment.status !== 'CONFIRMED') {
          throw new ApiError(
            409,
            'INVALID_STATUS_TRANSITION',
            `Appointments with status ${appointment.status} cannot be changed to ${dto.status}.`,
          );
        }

        if (dto.status === 'CANCELLED') {
          return this.cancelInTransaction(tx, appointment, actor, dto.reason ?? null, meta);
        }
        return this.completeOrNoShowInTransaction(tx, appointment, actor, dto.status, meta);
      }, TRANSACTION_OPTIONS),
    );
    await this.dispatchNotificationsSafely(businessId);
    return { appointment: toAppointmentResponse(updated) };
  }

  private async completeOrNoShowInTransaction(
    tx: Prisma.TransactionClient,
    appointment: AppointmentWithRelations,
    actor: LifecycleActor,
    status: 'COMPLETED' | 'NO_SHOW',
    meta: RequestMeta,
  ): Promise<AppointmentWithRelations> {
    const now = new Date();
    await tx.appointmentResource.updateMany({
      where: { businessId: appointment.businessId, appointmentId: appointment.id, releasedAt: null },
      data: { releasedAt: now },
    });

    const updated = await tx.appointment.update({
      where: { id: appointment.id },
      data:
        status === 'COMPLETED'
          ? { status: 'COMPLETED', completedAt: now }
          : { status: 'NO_SHOW', noShowAt: now },
      include: appointmentInclude,
    });

    await tx.appointmentHistory.create({
      data: {
        businessId: appointment.businessId,
        appointmentId: appointment.id,
        event: 'STATUS_CHANGED',
        fromStatus: 'CONFIRMED',
        toStatus: status,
        actorType: actor.actorType,
        actorUserId: actor.actorUserId,
        actorStaffId: actor.actorStaffId,
        metadata: {},
      },
    });

    await this.audit.record(tx, {
      businessId: appointment.businessId,
      actorUserId: actor.actorUserId ?? undefined,
      action: status === 'COMPLETED' ? 'appointment.completed' : 'appointment.no_show',
      entityType: 'appointment',
      entityId: appointment.id,
      metadata: { bookingReference: appointment.bookingReference },
      ...meta,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  async getByReference(userId: string, bookingReference: string): Promise<AppointmentEnvelopeDto> {
    if (!bookingReference || bookingReference.length > 32) {
      throw appointmentNotFound();
    }
    const appointment = await this.prisma.appointment.findUnique({
      where: { bookingReference },
      include: appointmentInclude,
    });
    if (!appointment) {
      throw appointmentNotFound();
    }
    let authorized = appointment.customerUserId === userId;
    if (!authorized) {
      const membership = await this.prisma.businessMember.findUnique({
        where: { businessId_userId: { businessId: appointment.businessId, userId } },
        select: { id: true },
      });
      authorized = membership !== null;
    }
    if (!authorized) {
      throw appointmentNotFound();
    }
    return { appointment: toAppointmentResponse(appointment) };
  }

  async listForCustomer(
    userId: string,
    query: ListMyAppointmentsQueryDto,
  ): Promise<AppointmentListResponseDto> {
    const { page, limit, skip } = this.pagination(query);
    const where: Prisma.AppointmentWhereInput = {
      customerUserId: userId,
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.appointment.findMany({
        where,
        include: appointmentInclude,
        orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.appointment.count({ where }),
    ]);
    return {
      appointments: rows.map(toAppointmentResponse),
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    };
  }

  async getForCustomer(userId: string, appointmentId: string): Promise<AppointmentEnvelopeDto> {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, customerUserId: userId },
      include: appointmentInclude,
    });
    if (!appointment) {
      throw appointmentNotFound();
    }
    return { appointment: toAppointmentResponse(appointment) };
  }

  async historyForCustomer(userId: string, appointmentId: string): Promise<AppointmentHistoryResponseDto> {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, customerUserId: userId },
      select: { id: true, businessId: true },
    });
    if (!appointment) {
      throw appointmentNotFound();
    }
    return this.loadHistory(this.prisma, appointment.businessId, appointment.id);
  }

  async listForBusiness(
    businessId: string,
    query: ListBusinessAppointmentsQueryDto,
  ): Promise<AppointmentListResponseDto> {
    const { page, limit, skip } = this.pagination(query);
    const where: Prisma.AppointmentWhereInput = { businessId };
    if (query.branchId) where.branchId = query.branchId;
    if (query.staffId) where.staffId = query.staffId;
    if (query.serviceId) where.serviceId = query.serviceId;
    if (query.status) where.status = query.status;

    const from = query.from ? this.parseInstant(query.from, 'from') : undefined;
    const to = query.to ? this.parseInstant(query.to, 'to') : undefined;
    if (from && to && from.getTime() > to.getTime()) {
      throw validationError('from', 'from must be on or before to.');
    }
    if (from || to) {
      where.startsAt = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.appointment.findMany({
        where,
        include: appointmentInclude,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.appointment.count({ where }),
    ]);
    return {
      appointments: rows.map(toAppointmentResponse),
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    };
  }

  async getForBusiness(businessId: string, appointmentId: string): Promise<AppointmentEnvelopeDto> {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, businessId },
      include: appointmentInclude,
    });
    if (!appointment) {
      throw appointmentNotFound();
    }
    return { appointment: toAppointmentResponse(appointment) };
  }

  async historyForBusiness(businessId: string, appointmentId: string): Promise<AppointmentHistoryResponseDto> {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, businessId },
      select: { id: true },
    });
    if (!appointment) {
      throw appointmentNotFound();
    }
    return this.loadHistory(this.prisma, businessId, appointment.id);
  }

  async getStatsForBusiness(businessId: string): Promise<{
    total: number;
    confirmed: number;
    completed: number;
    cancelled: number;
    noShow: number;
    today: number;
    upcoming: number;
    recentBookings: AppointmentResponseDto[];
    trends: { date: string; count: number }[];
  }> {
    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
    const fourteenDaysAgo = new Date(startOfToday.getTime() - 13 * 24 * 60 * 60 * 1000);

    const [total, confirmed, completed, cancelled, noShow, today, upcoming, recentRows, trendRows] =
      await this.prisma.$transaction([
        this.prisma.appointment.count({ where: { businessId } }),
        this.prisma.appointment.count({ where: { businessId, status: 'CONFIRMED' } }),
        this.prisma.appointment.count({ where: { businessId, status: 'COMPLETED' } }),
        this.prisma.appointment.count({ where: { businessId, status: 'CANCELLED' } }),
        this.prisma.appointment.count({ where: { businessId, status: 'NO_SHOW' } }),
        this.prisma.appointment.count({ where: { businessId, startsAt: { gte: startOfToday, lt: endOfToday } } }),
        this.prisma.appointment.count({ where: { businessId, status: 'CONFIRMED', startsAt: { gt: now } } }),
        this.prisma.appointment.findMany({
          where: { businessId },
          include: appointmentInclude,
          orderBy: { createdAt: 'desc' },
          take: 10,
        }),
        this.prisma.appointment.findMany({
          where: { businessId, startsAt: { gte: fourteenDaysAgo } },
          select: { startsAt: true },
        }),
      ]);

    const trendMap = new Map<string, number>();
    for (let i = 0; i < 14; i += 1) {
      const d = new Date(startOfToday.getTime() - (13 - i) * 24 * 60 * 60 * 1000);
      trendMap.set(d.toISOString().slice(0, 10), 0);
    }
    for (const row of trendRows) {
      const key = row.startsAt.toISOString().slice(0, 10);
      if (trendMap.has(key)) {
        trendMap.set(key, (trendMap.get(key) ?? 0) + 1);
      }
    }
    const trends = Array.from(trendMap.entries()).map(([date, count]) => ({ date, count }));

    return {
      total,
      confirmed,
      completed,
      cancelled,
      noShow,
      today,
      upcoming,
      recentBookings: recentRows.map(toAppointmentResponse),
      trends,
    };
  }

  async getForGuest(
    bookingReference: string,
    rawToken: string | undefined,
  ): Promise<AppointmentEnvelopeDto> {
    const token = this.requireGuestToken(rawToken);
    const appointment = await this.findGuestAppointment(this.prisma, bookingReference, token);
    return { appointment: toAppointmentResponse(appointment) };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private resolveBookingActor(user: AuthenticatedUser | null, dto: CreateAppointmentDto): BookingActor {
    if (user) {
      if (dto.guestName !== undefined || dto.guestEmail !== undefined || dto.guestPhone !== undefined) {
        throw validationError('guestName', 'Guest fields are not allowed for an authenticated booking.');
      }
      return {
        isGuest: false,
        userId: user.id,
        guestName: null,
        guestEmail: null,
        guestPhone: null,
      };
    }
    const missing: Array<{ field: string; messages: string[] }> = [];
    if (!dto.guestName) {
      missing.push({ field: 'guestName', messages: ['guestName is required for guest bookings.'] });
    }
    if (!dto.guestEmail) {
      missing.push({ field: 'guestEmail', messages: ['guestEmail is required for guest bookings.'] });
    }
    if (missing.length > 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed.', missing);
    }
    return {
      isGuest: true,
      userId: null,
      guestName: dto.guestName ?? null,
      guestEmail: dto.guestEmail ?? null,
      guestPhone: dto.guestPhone ?? null,
    };
  }

  private parseInstant(value: string, field: string): Date {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw validationError(field, `${field} must be a valid ISO 8601 instant.`);
    }
    return date;
  }

  private assertBookingTimeWindow(
    startsAt: Date,
    now: Date,
    business: { minNoticeMinutes: number; maxAdvanceDays: number },
  ): void {
    const startMs = startsAt.getTime();
    if (startMs <= now.getTime()) {
      throw new ApiError(422, 'APPOINTMENT_IN_PAST', 'Appointments cannot be booked in the past.');
    }
    if (startMs < now.getTime() + business.minNoticeMinutes * MINUTE_MS) {
      throw new ApiError(
        422,
        'MIN_NOTICE_NOT_MET',
        `Appointments require at least ${business.minNoticeMinutes} minutes of notice.`,
      );
    }
    if (startMs > now.getTime() + business.maxAdvanceDays * DAY_MS) {
      throw new ApiError(
        422,
        'BEYOND_BOOKING_WINDOW',
        `Appointments can be booked at most ${business.maxAdvanceDays} days in advance.`,
      );
    }
  }

  private async loadEligibleStaff(
    tx: Prisma.TransactionClient,
    businessId: string,
    branchId: string,
    serviceId: string,
    staffId?: string,
  ): Promise<BookingStaffRow[]> {
    const include = bookingStaffInclude(branchId, serviceId);
    if (staffId) {
      const row = await tx.staffProfile.findFirst({ where: { id: staffId, businessId }, include });
      if (!row) {
        throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found.');
      }
      const reasons = staffIneligibilityReasons(row);
      if (reasons.length > 0) {
        throw new ApiError(
          422,
          reasons[0]!,
          'The selected staff member is not eligible for this booking.',
          { reasons },
        );
      }
      return [row];
    }
    const rows = await tx.staffProfile.findMany({
      where: { businessId },
      include,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const eligible = rows.filter((row) => staffIneligibilityReasons(row).length === 0);
    if (eligible.length === 0) {
      throw new ApiError(
        422,
        'NO_ELIGIBLE_STAFF',
        'No eligible staff member is available for this service at this branch.',
      );
    }
    return eligible;
  }

  private requireGuestToken(rawToken: string | undefined): string {
    if (typeof rawToken !== 'string') {
      throw appointmentNotFound();
    }
    const token = rawToken.trim();
    if (token.length === 0 || token.length > GUEST_TOKEN_MAX_LENGTH) {
      throw appointmentNotFound();
    }
    return token;
  }

  private async findGuestAppointment(
    client: PrismaService | Prisma.TransactionClient,
    bookingReference: string,
    rawToken: string,
  ): Promise<AppointmentWithRelations> {
    if (!bookingReference || bookingReference.length > 32) {
      throw appointmentNotFound();
    }
    const appointment = await client.appointment.findFirst({
      where: {
        bookingReference,
        isGuest: true,
        managementTokenHash: sha256Hex(rawToken),
        managementTokenExpiresAt: { gt: new Date() },
      },
      include: appointmentInclude,
    });
    if (!appointment) {
      throw appointmentNotFound();
    }
    return appointment;
  }

  private pagination(query: { page?: number; limit?: number }): {
    page: number;
    limit: number;
    skip: number;
  } {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return { page, limit, skip: (page - 1) * limit };
  }

  private async loadHistory(
    client: PrismaService | Prisma.TransactionClient,
    businessId: string,
    appointmentId: string,
  ): Promise<AppointmentHistoryResponseDto> {
    const rows = await client.appointmentHistory.findMany({
      where: { businessId, appointmentId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return { history: rows.map((row) => this.toHistoryEntry(row)) };
  }

  private toHistoryEntry(entry: AppointmentHistory): AppointmentHistoryEntryDto {
    return {
      id: entry.id,
      event: entry.event,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      actorType: entry.actorType,
      actorUserId: entry.actorUserId,
      actorStaffId: entry.actorStaffId,
      metadata: entry.metadata ?? null,
      createdAt: entry.createdAt.toISOString(),
    };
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

  private async findIdempotencyRecord(scope: string, key: string): Promise<IdempotencyRecord | null> {
    return this.prisma.bookingIdempotency.findUnique({
      where: { scope_key: { scope, key } },
      select: {
        id: true,
        requestHash: true,
        responseStatus: true,
        responseBody: true,
        expiresAt: true,
      },
    });
  }

  private replayIdempotent(record: IdempotencyRecord, requestHash: string): CreateAppointmentResult {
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
      body: record.responseBody as unknown as GuestAppointmentEnvelopeDto,
      replayed: true,
    };
  }

  private isPrismaUniqueViolation(error: unknown): error is Prisma.PrismaClientKnownRequestError {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private isBookingReferenceCollision(error: unknown): boolean {
    if (!this.isPrismaUniqueViolation(error)) {
      return false;
    }
    const text = `${error.message} ${JSON.stringify(error.meta ?? {})}`;
    return text.includes('booking_reference') || text.includes('bookingReference');
  }

  private isIdempotencyCollision(error: unknown): boolean {
    if (!this.isPrismaUniqueViolation(error)) {
      return false;
    }
    const text = `${error.message} ${JSON.stringify(error.meta ?? {})}`;
    return (
      text.includes('booking_idempotency') ||
      text.includes('scope_key') ||
      (text.includes('scope') && text.includes('key'))
    );
  }

  private isExclusionViolation(error: unknown): boolean {
    if (!(error instanceof Error)) {
      return false;
    }
    const meta = (error as { meta?: unknown }).meta;
    const text = `${error.message} ${meta === undefined ? '' : JSON.stringify(meta)}`;
    return (
      text.includes('23P01') ||
      text.includes('appointments_staff_occupied_no_overlap') ||
      text.includes('appointment_resources_resource_occupied_no_overlap') ||
      text.includes('appointment_resources_active_appointment_resource_key')
    );
  }

  private mapConcurrencyError(error: unknown): unknown {
    if (error instanceof ApiError) {
      return error;
    }
    if (
      this.isExclusionViolation(error) ||
      (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')
    ) {
      return new ApiError(
        409,
        'SLOT_UNAVAILABLE',
        'The selected time is no longer available. Please choose another time.',
        { reason: 'CONCURRENT_BOOKING' },
      );
    }
    return error;
  }

  private async withBookingErrors<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw this.mapConcurrencyError(error);
    }
  }

  private async dispatchNotificationsSafely(businessId: string): Promise<void> {
    try {
      await this.outbox.dispatchPending();
    } catch (error) {
      this.logger.error(
        `Notification dispatch failed after commit for business ${businessId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }
}
