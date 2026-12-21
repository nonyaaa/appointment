import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { normalizeOptionalEmail, normalizeOptionalString, trimString } from '../../common/dto/transforms.js';

const isDefined = (_object: unknown, value: unknown): boolean => value !== undefined;

export class CreateStaffDto {
  @ApiProperty({ example: 'Sara Bekele', minLength: 1, maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiPropertyOptional({ example: 'sara@example.com', maxLength: 320, nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalEmail)
  @IsEmail()
  @MaxLength(320)
  email?: string | null;

  @ApiPropertyOptional({ example: '+251911234567', maxLength: 32, nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({ example: 'Senior Stylist', maxLength: 120, nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(120)
  title?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Optional existing user account to link to this staff profile.',
  })
  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class UpdateStaffDto {
  @ApiPropertyOptional({ example: 'Sara Bekele', minLength: 1, maxLength: 120 })
  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 320, nullable: true, description: 'Send null to clear the email.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(normalizeOptionalEmail)
  @IsEmail()
  @MaxLength(320)
  email?: string | null;

  @ApiPropertyOptional({ maxLength: 32, nullable: true, description: 'Send null to clear the phone.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({ maxLength: 120, nullable: true, description: 'Send null to clear the title.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(120)
  title?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Link an existing user account, or send null to remove the link.',
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsUUID()
  userId?: string | null;
}

export class AssignStaffBranchDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;
}

export class AssignStaffServiceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  serviceId!: string;
}

export class StaffScheduleQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Filter schedule entries by branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class CreateWorkingHourDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ minimum: 1, maximum: 7, description: 'ISO weekday: 1 = Monday, 7 = Sunday.' })
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek!: number;

  @ApiProperty({ example: '09:00', description: 'Local wall-clock start time in the branch time zone.' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'startTime must use HH:mm (00:00 to 23:59).' })
  startTime!: string;

  @ApiProperty({ example: '17:00', description: 'Local wall-clock end time in the branch time zone.' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'endTime must use HH:mm (00:00 to 23:59).' })
  endTime!: string;
}

export class UpdateWorkingHourDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf(isDefined)
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 7 })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek?: number;

  @ApiPropertyOptional({ example: '09:00' })
  @ValidateIf(isDefined)
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'startTime must use HH:mm (00:00 to 23:59).' })
  startTime?: string;

  @ApiPropertyOptional({ example: '17:00' })
  @ValidateIf(isDefined)
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'endTime must use HH:mm (00:00 to 23:59).' })
  endTime?: string;
}

export class CreateBreakDto extends CreateWorkingHourDto {
  @ApiPropertyOptional({ example: 'Lunch', maxLength: 80 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  name?: string;
}

export class UpdateBreakDto extends UpdateWorkingHourDto {
  @ApiPropertyOptional({ maxLength: 80, nullable: true, description: 'Send null to clear the break name.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(80)
  name?: string | null;
}

export class CreateTimeOffDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    example: '2026-01-05T08:00:00.000Z',
    description: 'UTC instant in ISO 8601 format with Z or a numeric offset.',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/, {
    message: 'startsAt must be an ISO 8601 instant with a timezone designator.',
  })
  startsAt!: string;

  @ApiProperty({
    example: '2026-01-05T12:00:00.000Z',
    description: 'UTC instant in ISO 8601 format with Z or a numeric offset.',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/, {
    message: 'endsAt must be an ISO 8601 instant with a timezone designator.',
  })
  endsAt!: string;

  @ApiPropertyOptional({ example: 'Annual leave', maxLength: 255 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  reason?: string;
}

export class UpdateTimeOffDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf(isDefined)
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2026-01-05T08:00:00.000Z' })
  @ValidateIf(isDefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/, {
    message: 'startsAt must be an ISO 8601 instant with a timezone designator.',
  })
  startsAt?: string;

  @ApiPropertyOptional({ example: '2026-01-05T12:00:00.000Z' })
  @ValidateIf(isDefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/, {
    message: 'endsAt must be an ISO 8601 instant with a timezone designator.',
  })
  endsAt?: string;

  @ApiPropertyOptional({ maxLength: 255, nullable: true, description: 'Send null to clear the reason.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(255)
  reason?: string | null;
}
