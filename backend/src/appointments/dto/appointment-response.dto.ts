import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AppointmentActorType,
  AppointmentHistoryEvent,
  AppointmentStatus,
} from '../../generated/prisma/enums.js';

export class AppointmentResourceResponseDto {
  @ApiProperty({ format: 'uuid' })
  resourceId!: string;

  @ApiProperty()
  resourceName!: string;

  @ApiProperty({ format: 'date-time' })
  occupiedStartsAt!: string;

  @ApiProperty({ format: 'date-time' })
  occupiedEndsAt!: string;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  releasedAt!: string | null;
}

export class AppointmentCustomerDto {
  @ApiProperty({ nullable: true, type: String })
  name!: string | null;

  @ApiProperty({ nullable: true, type: String })
  email!: string | null;

  @ApiProperty({ nullable: true, type: String })
  phone!: string | null;

  @ApiProperty({ nullable: true, type: String })
  notes!: string | null;
}

export class AppointmentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'APT-7K3M-9QX2' })
  bookingReference!: string;

  @ApiProperty({ enum: Object.values(AppointmentStatus) })
  status!: AppointmentStatus;

  @ApiProperty({ format: 'uuid' })
  businessId!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ format: 'uuid' })
  serviceId!: string;

  @ApiProperty({ format: 'uuid' })
  staffId!: string;

  @ApiProperty({ format: 'uuid', nullable: true, type: String, description: 'Customer user id for authenticated bookings.' })
  customerUserId!: string | null;

  @ApiProperty({ description: 'True for guest bookings that use a management token.' })
  isGuest!: boolean;

  @ApiProperty({ format: 'date-time', description: 'UTC start instant.' })
  startsAt!: string;

  @ApiProperty({ format: 'date-time', description: 'UTC end instant (service duration, no buffers).' })
  endsAt!: string;

  @ApiProperty({ format: 'date-time', description: 'UTC start of the buffered occupied interval.' })
  occupiedStartsAt!: string;

  @ApiProperty({ format: 'date-time', description: 'UTC end of the buffered occupied interval.' })
  occupiedEndsAt!: string;

  @ApiProperty({ example: 'Africa/Addis_Ababa', description: 'Branch timezone snapshot for local display.' })
  timezone!: string;

  @ApiProperty({ example: '2026-12-28' })
  localStartDate!: string;

  @ApiProperty({ example: '09:00' })
  localStartTime!: string;

  @ApiProperty({ example: '10:00' })
  localEndTime!: string;

  @ApiProperty({ type: 'object', properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } } })
  branch!: { id: string; name: string };

  @ApiProperty({
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string' },
      durationMinutes: { type: 'number' },
      preBufferMinutes: { type: 'number' },
      postBufferMinutes: { type: 'number' },
      priceAmount: { type: 'number' },
      currency: { type: 'string' },
    },
    description: 'Service snapshot taken at booking time.',
  })
  service!: {
    id: string;
    name: string;
    durationMinutes: number;
    preBufferMinutes: number;
    postBufferMinutes: number;
    priceAmount: number;
    currency: string;
  };

  @ApiProperty({ type: 'object', properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } } })
  staff!: { id: string; name: string };

  @ApiProperty({ type: AppointmentCustomerDto })
  customer!: AppointmentCustomerDto;

  @ApiProperty({ type: [AppointmentResourceResponseDto], description: 'Resource allocations, including released ones.' })
  resources!: AppointmentResourceResponseDto[];

  @ApiProperty({ nullable: true, type: String })
  cancellationReason!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  cancelledAt!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  completedAt!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  noShowAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class AppointmentEnvelopeDto {
  @ApiProperty({ type: AppointmentResponseDto })
  appointment!: AppointmentResponseDto;
}

export class GuestAppointmentEnvelopeDto extends AppointmentEnvelopeDto {
  @ApiPropertyOptional({
    description:
      'Plaintext guest management token. Returned only in the initial creation response; store it securely. Never returned again.',
  })
  managementToken?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'Guest management access expires 30 days after the appointment ends.' })
  managementTokenExpiresAt?: string;
}

export class AppointmentListResponseDto {
  @ApiProperty({ type: [AppointmentResponseDto] })
  appointments!: AppointmentResponseDto[];

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class AppointmentHistoryEntryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: Object.values(AppointmentHistoryEvent) })
  event!: AppointmentHistoryEvent;

  @ApiProperty({ enum: Object.values(AppointmentStatus), nullable: true, type: String })
  fromStatus!: AppointmentStatus | null;

  @ApiProperty({ enum: Object.values(AppointmentStatus) })
  toStatus!: AppointmentStatus;

  @ApiProperty({ enum: Object.values(AppointmentActorType) })
  actorType!: AppointmentActorType;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  actorUserId!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  actorStaffId!: string | null;

  @ApiProperty({ nullable: true, type: 'object', additionalProperties: true })
  metadata!: unknown;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class AppointmentHistoryResponseDto {
  @ApiProperty({ type: [AppointmentHistoryEntryDto] })
  history!: AppointmentHistoryEntryDto[];
}
