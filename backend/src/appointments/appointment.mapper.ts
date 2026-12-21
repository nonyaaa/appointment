import { Prisma } from '../generated/prisma/client.js';
import { formatZonedDate, formatZonedTime } from '../common/time/timezone.js';
import type { AppointmentResponseDto } from './dto/appointment-response.dto.js';

export const appointmentInclude = {
  resources: {
    orderBy: { createdAt: 'asc' as const },
    include: { resource: { select: { id: true, name: true } } },
  },
} satisfies Prisma.AppointmentInclude;

export type AppointmentWithRelations = Prisma.AppointmentGetPayload<{
  include: typeof appointmentInclude;
}>;

/**
 * Maps an appointment row to the public API shape.
 * It intentionally never reads or returns managementTokenHash or any plaintext
 * guest management token.
 */
export function toAppointmentResponse(appointment: AppointmentWithRelations): AppointmentResponseDto {
  return {
    id: appointment.id,
    bookingReference: appointment.bookingReference,
    status: appointment.status,
    businessId: appointment.businessId,
    branchId: appointment.branchId,
    serviceId: appointment.serviceId,
    staffId: appointment.staffId,
    customerUserId: appointment.customerUserId,
    isGuest: appointment.isGuest,
    startsAt: appointment.startsAt.toISOString(),
    endsAt: appointment.endsAt.toISOString(),
    occupiedStartsAt: appointment.occupiedStartsAt.toISOString(),
    occupiedEndsAt: appointment.occupiedEndsAt.toISOString(),
    timezone: appointment.timezone,
    localStartDate: formatZonedDate(appointment.startsAt, appointment.timezone),
    localStartTime: formatZonedTime(appointment.startsAt, appointment.timezone),
    localEndTime: formatZonedTime(appointment.endsAt, appointment.timezone),
    branch: { id: appointment.branchId, name: appointment.branchName },
    service: {
      id: appointment.serviceId,
      name: appointment.serviceName,
      durationMinutes: appointment.serviceDurationMinutes,
      preBufferMinutes: appointment.preBufferMinutes,
      postBufferMinutes: appointment.postBufferMinutes,
      priceAmount: appointment.priceAmount,
      currency: appointment.currency,
    },
    staff: { id: appointment.staffId, name: appointment.staffName },
    customer: {
      name: appointment.customerName,
      email: appointment.customerEmail,
      phone: appointment.customerPhone,
      notes: appointment.customerNotes,
    },
    resources: appointment.resources.map((allocation) => ({
      resourceId: allocation.resourceId,
      resourceName: allocation.resource.name,
      occupiedStartsAt: allocation.occupiedStartsAt.toISOString(),
      occupiedEndsAt: allocation.occupiedEndsAt.toISOString(),
      releasedAt: allocation.releasedAt ? allocation.releasedAt.toISOString() : null,
    })),
    cancellationReason: appointment.cancellationReason,
    cancelledAt: appointment.cancelledAt ? appointment.cancelledAt.toISOString() : null,
    completedAt: appointment.completedAt ? appointment.completedAt.toISOString() : null,
    noShowAt: appointment.noShowAt ? appointment.noShowAt.toISOString() : null,
    createdAt: appointment.createdAt.toISOString(),
    updatedAt: appointment.updatedAt.toISOString(),
  };
}
