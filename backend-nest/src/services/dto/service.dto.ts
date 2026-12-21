import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { normalizeOptionalString, trimString } from '../../common/dto/transforms.js';

const isDefined = (_object: unknown, value: unknown): boolean => value !== undefined;

export class CreateServiceDto {
  @ApiProperty({ example: 'Haircut', minLength: 1, maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiPropertyOptional({ example: 'Wash, cut, and style.', maxLength: 2000, nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ example: 45, minimum: 5, maximum: 1440, description: 'Service duration in minutes.' })
  @IsInt()
  @Min(5)
  @Max(1440)
  durationMinutes!: number;

  @ApiPropertyOptional({ example: 5, minimum: 0, maximum: 1440, description: 'Required time before the service.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  preBufferMinutes?: number;

  @ApiPropertyOptional({ example: 10, minimum: 0, maximum: 1440, description: 'Required time after the service.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  postBufferMinutes?: number;

  @ApiPropertyOptional({ example: 25000, minimum: 0, description: 'Price in minor currency units (for example cents).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  priceAmount?: number;

  @ApiPropertyOptional({ example: 'ETB', description: 'Three-letter ISO 4217 currency code. Defaults to ETB.' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a three-letter ISO currency code.' })
  currency?: string;
}

export class UpdateServiceDto {
  @ApiPropertyOptional({ example: 'Haircut', minLength: 1, maxLength: 120 })
  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 2000, nullable: true, description: 'Send null to clear the description.' })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ minimum: 5, maximum: 1440 })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(5)
  @Max(1440)
  durationMinutes?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 1440 })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(1440)
  preBufferMinutes?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 1440 })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(1440)
  postBufferMinutes?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  priceAmount?: number;

  @ApiPropertyOptional({ example: 'ETB' })
  @ValidateIf(isDefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a three-letter ISO currency code.' })
  currency?: string;
}

export class AssignServiceBranchDto {
  @ApiProperty({ format: 'uuid' })
  @IsString()
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, { message: 'branchId must be a UUID.' })
  branchId!: string;
}
