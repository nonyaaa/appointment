import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';

export class AvailabilityQueryDto {
  @ApiProperty({ format: 'uuid', description: 'Branch to check availability for.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ format: 'uuid', description: 'Service to check availability for.' })
  @IsUUID()
  serviceId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Optional staff filter. Omit to include all eligible staff.' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiProperty({ example: '2026-01-05', description: 'First local date in the branch time zone (YYYY-MM-DD).' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must use YYYY-MM-DD.' })
  from!: string;

  @ApiProperty({
    example: '2026-01-11',
    description: 'Last local date in the branch time zone (YYYY-MM-DD, inclusive). Maximum 31 days.',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must use YYYY-MM-DD.' })
  to!: string;
}

export class AvailabilitySlotResponseDto {
  @ApiProperty({ format: 'date-time', description: 'UTC instant when the service starts.' })
  start!: string;

  @ApiProperty({ format: 'date-time', description: 'UTC instant when the service ends (duration only, no buffers).' })
  end!: string;

  @ApiProperty({ example: '09:00', description: 'Branch-local start time.' })
  localStart!: string;

  @ApiProperty({ example: '09:45', description: 'Branch-local end time.' })
  localEnd!: string;

  @ApiProperty({ example: '2026-01-05', description: 'Branch-local calendar date of the start.' })
  localDate!: string;

  @ApiProperty({ example: '2026-01-05', description: 'Branch-local calendar date of the end.' })
  localEndDate!: string;

  @ApiProperty({ example: '09:00 - 09:45' })
  label!: string;

  @ApiProperty({ type: [String], format: 'uuid', description: 'All eligible staff who can take this start time.' })
  staffIds!: string[];

  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: { id: { type: 'string', format: 'uuid' }, name: { type: 'string' } },
    },
  })
  staff!: Array<{ id: string; name: string }>;
}

export class AvailabilityDayResponseDto {
  @ApiProperty({ example: '2026-01-05' })
  date!: string;

  @ApiProperty({ minimum: 1, maximum: 7 })
  dayOfWeek!: number;

  @ApiProperty({ description: 'True for holidays and days without opening hours.' })
  closed!: boolean;

  @ApiProperty({ nullable: true, type: String, example: 'BRANCH_HOLIDAY' })
  closureReason!: string | null;

  @ApiProperty({ nullable: true, type: String })
  holidayName!: string | null;

  @ApiProperty({ type: [AvailabilitySlotResponseDto] })
  slots!: AvailabilitySlotResponseDto[];

  @ApiProperty({ type: [String], example: ['NO_VALID_SLOTS'] })
  reasonCodes!: string[];
}

export class AvailabilityServiceSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  durationMinutes!: number;

  @ApiProperty()
  preBufferMinutes!: number;

  @ApiProperty()
  postBufferMinutes!: number;

  @ApiProperty({ description: 'Slot step from the business settings.' })
  slotStepMinutes!: number;
}

export class AvailabilitySummaryDto {
  @ApiProperty()
  totalSlots!: number;

  @ApiProperty()
  hasAvailability!: boolean;

  @ApiProperty()
  eligibleStaffCount!: number;

  @ApiProperty({ type: [String], example: [] })
  reasonCodes!: string[];
}

export class AvailabilityResponseDto {
  @ApiProperty({ format: 'uuid' })
  businessId!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ format: 'uuid' })
  serviceId!: string;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  staffId!: string | null;

  @ApiProperty({ example: 'Africa/Addis_Ababa' })
  timezone!: string;

  @ApiProperty({ type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, days: { type: 'number' } } })
  range!: { from: string; to: string; days: number };

  @ApiProperty({ type: AvailabilityServiceSummaryDto })
  service!: AvailabilityServiceSummaryDto;

  @ApiProperty({
    type: 'object',
    properties: { implemented: { type: 'boolean' }, note: { type: 'string' } },
    description: 'Status of appointment and exclusive-resource conflict filtering. Shared-capacity limits are not enforced in Phase 1.',
  })
  appointmentConflictCheck!: { implemented: boolean; note: string };

  @ApiProperty({ type: AvailabilitySummaryDto })
  summary!: AvailabilitySummaryDto;

  @ApiProperty({ type: [String] })
  reasonCodes!: string[];

  @ApiProperty({ type: [AvailabilityDayResponseDto] })
  days!: AvailabilityDayResponseDto[];
}
