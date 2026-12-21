import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { trimString } from '../../common/dto/transforms.js';
import { ResourceCapacityMode } from '../../generated/prisma/enums.js';

const isDefined = (_object: unknown, value: unknown): boolean => value !== undefined;

export class CreateResourceDto {
  @ApiProperty({ example: 'Treatment Room 1', minLength: 1, maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiProperty({ example: 'room', minLength: 1, maxLength: 40, description: 'Resource type, for example room or chair.' })
  @Transform(trimString)
  @IsString()
  @Length(1, 40)
  type!: string;

  @ApiProperty({ format: 'uuid', description: 'Branch that owns the resource.' })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({
    enum: Object.values(ResourceCapacityMode),
    default: ResourceCapacityMode.EXCLUSIVE,
    description:
      'EXCLUSIVE means one appointment at a time. SHARED_CAPACITY is modeled but not enforced in Phase 1.',
  })
  @IsOptional()
  @IsEnum(ResourceCapacityMode)
  capacityMode?: ResourceCapacityMode;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 1000,
    default: 1,
    description: 'Must be 1 for EXCLUSIVE resources. Shared-capacity enforcement is Phase 2.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  capacity?: number;
}

export class UpdateResourceDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 120 })
  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 40 })
  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @Length(1, 40)
  type?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf(isDefined)
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: Object.values(ResourceCapacityMode) })
  @ValidateIf(isDefined)
  @IsEnum(ResourceCapacityMode)
  capacityMode?: ResourceCapacityMode;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000 })
  @ValidateIf(isDefined)
  @IsInt()
  @Min(1)
  @Max(1000)
  capacity?: number;
}

export class AssignResourceServiceBranchDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  serviceId!: string;

  @ApiProperty({ format: 'uuid', description: 'Must match the resource branch and a branch assigned to the service.' })
  @IsUUID()
  branchId!: string;
}
