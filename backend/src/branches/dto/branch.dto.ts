import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsTimeZone,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { normalizeOptionalString, trimString } from '../../common/dto/transforms.js';
import { LOCAL_DATE_PATTERN, LOCAL_TIME_PATTERN } from '../../common/time/intervals.js';

const isDefined = (_object: unknown, value: unknown): boolean => value !== undefined;

export class CreateBranchDto {
  @ApiProperty({ example: 'Bole Main Branch', minLength: 1, maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiPropertyOptional({ example: 'Bole Road, near Edna Mall', maxLength: 255, nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(255)
  address?: string | null;

  @ApiPropertyOptional({
    example: 'Africa/Addis_Ababa',
    description: 'IANA time zone. Defaults to the business time zone.',
    maxLength: 64,
  })
  @IsOptional()
  @IsTimeZone()
  @MaxLength(64)
  timezone?: string;
}

export class UpdateBranchDto {
  @ApiPropertyOptional({ example: 'Bole Main Branch', minLength: 1, maxLength: 120 })
  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 255, nullable: true, description: 'Send null to clear the address.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(255)
  address?: string | null;

  @ApiPropertyOptional({ example: 'Africa/Addis_Ababa', maxLength: 64 })
  @ValidateIf(isDefined)
  @IsTimeZone()
  @MaxLength(64)
  timezone?: string;
}

export class OpeningIntervalDto {
  @ApiProperty({ minimum: 1, maximum: 7, description: 'ISO weekday: 1 = Monday, 7 = Sunday.' })
  @IsInt()
  @Min(1)
  @Max(7)
  dayOfWeek!: number;

  @ApiProperty({ example: '09:00', description: 'Local wall-clock opening time in the branch time zone.' })
  @IsString()
  @Matches(LOCAL_TIME_PATTERN, { message: 'opensAt must use HH:mm (00:00 to 23:59).' })
  opensAt!: string;

  @ApiProperty({ example: '12:00', description: 'Local wall-clock closing time in the branch time zone.' })
  @IsString()
  @Matches(LOCAL_TIME_PATTERN, { message: 'closesAt must use HH:mm (00:00 to 23:59).' })
  closesAt!: string;
}

export class SetOpeningHoursDto {
  @ApiProperty({
    type: [OpeningIntervalDto],
    description: 'Replaces all opening intervals for the branch. Multiple intervals per day are allowed.',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => OpeningIntervalDto)
  intervals!: OpeningIntervalDto[];
}

export class CreateBranchHolidayDto {
  @ApiProperty({ example: '2026-01-07', description: 'Local calendar date (YYYY-MM-DD).' })
  @IsString()
  @Matches(LOCAL_DATE_PATTERN, { message: 'date must use YYYY-MM-DD.' })
  date!: string;

  @ApiPropertyOptional({ example: 'Ethiopian Christmas', maxLength: 120 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  name?: string;
}
