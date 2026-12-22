import { ApiProperty } from '@nestjs/swagger';
import { BookingConfirmationMode, BusinessRole } from '../../generated/prisma/enums.js';

export class BusinessResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Glow Salon' })
  name!: string;

  @ApiProperty({ example: 'glow-salon-1a2b3c' })
  slug!: string;

  @ApiProperty({ nullable: true, type: String, format: 'uuid' })
  categoryId!: string | null;

  @ApiProperty({ example: 'Africa/Addis_Ababa' })
  timezone!: string;

  @ApiProperty({ enum: Object.values(BookingConfirmationMode) })
  bookingConfirmationMode!: BookingConfirmationMode;

  @ApiProperty({ example: 120 })
  pendingHoldMinutes!: number;

  @ApiProperty({ example: 15 })
  slotStepMinutes!: number;

  @ApiProperty({ example: 0 })
  minNoticeMinutes!: number;

  @ApiProperty({ example: 60 })
  maxAdvanceDays!: number;

  @ApiProperty({ example: 120 })
  cancelCutoffMinutes!: number;

  @ApiProperty({ example: 120 })
  rescheduleCutoffMinutes!: number;

  @ApiProperty({ description: 'Whether email notifications are enabled for this business.' })
  emailNotificationsEnabled!: boolean;

  @ApiProperty({ example: 1440, description: 'Minutes before an appointment to send a reminder.' })
  appointmentReminderMinutes!: number;

  @ApiProperty({ format: 'date-time', nullable: true, type: String, description: 'Null until the business is published.' })
  publishedAt!: string | null;

  @ApiProperty({ description: 'True when publishedAt is set.' })
  isPublished!: boolean;

  @ApiProperty({ format: 'date-time', nullable: true, type: String, description: 'Null unless the business was rejected for publishing.' })
  rejectedAt!: string | null;

  @ApiProperty({ nullable: true, type: String, description: 'Reason given when publishing was rejected.' })
  rejectedReason!: string | null;

  @ApiProperty({ enum: Object.values(BusinessRole), description: 'Role of the authenticated user in this business.' })
  role!: BusinessRole;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class BusinessEnvelopeDto {
  @ApiProperty({ type: BusinessResponseDto })
  business!: BusinessResponseDto;
}

export class BusinessListResponseDto {
  @ApiProperty({ type: [BusinessResponseDto] })
  businesses!: BusinessResponseDto[];
}
