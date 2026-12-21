import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsString,
  IsTimeZone,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { trimString } from '../../common/dto/transforms.js';

const isDefined = (_object: unknown, value: unknown): boolean => value !== undefined;

export class UpdateBusinessDto {
  @ApiPropertyOptional({ example: 'Glow Salon and Spa', minLength: 2, maxLength: 120 })
  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @Length(2, 120)
  name?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Category id. Send null to clear the category.',
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({ example: 'Africa/Addis_Ababa', maxLength: 64 })
  @ValidateIf(isDefined)
  @IsTimeZone()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ minimum: 5, maximum: 120, description: 'Availability slot step in minutes.' })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(5)
  @Max(120)
  slotStepMinutes?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10080, description: 'Minimum notice before a booking, in minutes.' })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(10080)
  minNoticeMinutes?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 365, description: 'How far ahead customers may book, in days.' })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(1)
  @Max(365)
  maxAdvanceDays?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10080, description: 'Customer cancellation cutoff, in minutes before start.' })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(10080)
  cancelCutoffMinutes?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10080, description: 'Customer reschedule cutoff, in minutes before start.' })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(10080)
  rescheduleCutoffMinutes?: number;

  @ApiPropertyOptional({ description: 'Enable email notifications for this business.' })
  @ValidateIf(isDefined)
  @IsBoolean()
  emailNotificationsEnabled?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: 10080, description: 'Minutes before an appointment to send a reminder.' })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(10080)
  appointmentReminderMinutes?: number;
}
