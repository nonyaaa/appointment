import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { normalizeEmail, normalizeOptionalString, trimString } from '../../common/dto/transforms.js';
import { ISO_INSTANT_PATTERN } from '../../common/time/intervals.js';
import { AppointmentStatus } from '../../generated/prisma/enums.js';

const ISO_INSTANT_MESSAGE = 'must be an ISO 8601 instant with a timezone designator (Z or numeric offset).';

export class CreateAppointmentDto {
  @ApiProperty({ format: 'uuid', description: 'Business that offers the service.' })
  @IsUUID()
  businessId!: string;

  @ApiProperty({ format: 'uuid', description: 'Branch where the appointment takes place.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ format: 'uuid', description: 'Service to book.' })
  @IsUUID()
  serviceId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Staff member to book. Omit to let the server pick the first available eligible staff member.',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiProperty({
    example: '2026-12-28T06:00:00.000Z',
    description: 'Requested start instant in UTC ISO 8601 format with Z or a numeric offset.',
  })
  @IsString()
  @Matches(ISO_INSTANT_PATTERN, { message: `startsAt ${ISO_INSTANT_MESSAGE}` })
  startsAt!: string;

  @ApiPropertyOptional({ maxLength: 2000, nullable: true, example: 'Please call on arrival.' })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(2000)
  customerNotes?: string | null;

  @ApiPropertyOptional({ maxLength: 120, description: 'Guest name. Required for guest bookings (no Authorization header).' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  guestName?: string;

  @ApiPropertyOptional({ maxLength: 320, description: 'Guest email. Required for guest bookings.' })
  @IsOptional()
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(320)
  guestEmail?: string;

  @ApiPropertyOptional({ maxLength: 32, description: 'Optional guest phone number.', nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(32)
  guestPhone?: string | null;
}

export class RescheduleAppointmentDto {
  @ApiProperty({
    example: '2026-12-28T07:00:00.000Z',
    description: 'New start instant in UTC ISO 8601 format with Z or a numeric offset.',
  })
  @IsString()
  @Matches(ISO_INSTANT_PATTERN, { message: `startsAt ${ISO_INSTANT_MESSAGE}` })
  startsAt!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'New branch. Defaults to the current branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'New service. Defaults to the current service.' })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'New staff member. Defaults to the current staff member.' })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}

export class CancelAppointmentDto {
  @ApiPropertyOptional({ maxLength: 500, nullable: true, example: 'Schedule changed.' })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

export type BusinessStatusTarget = 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';

export class UpdateAppointmentStatusDto {
  @ApiProperty({
    enum: ['CANCELLED', 'COMPLETED', 'NO_SHOW'],
    description: 'Target status. OWNER/MANAGER may set any of them; assigned staff may only complete or mark no-show.',
  })
  @IsIn(['CANCELLED', 'COMPLETED', 'NO_SHOW'])
  status!: BusinessStatusTarget;

  @ApiPropertyOptional({ maxLength: 500, nullable: true, description: 'Optional reason, used when cancelling.' })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

export class ListBusinessAppointmentsQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ format: 'date-time', description: 'Include appointments starting at or after this instant.' })
  @IsOptional()
  @IsString()
  @Matches(ISO_INSTANT_PATTERN, { message: `from ${ISO_INSTANT_MESSAGE}` })
  from?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'Include appointments starting at or before this instant.' })
  @IsOptional()
  @IsString()
  @Matches(ISO_INSTANT_PATTERN, { message: `to ${ISO_INSTANT_MESSAGE}` })
  to?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiPropertyOptional({ enum: Object.values(AppointmentStatus) })
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;
}

export class ListMyAppointmentsQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ enum: Object.values(AppointmentStatus) })
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;
}
