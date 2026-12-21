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
import { normalizeOptionalString, trimString } from '../../common/dto/transforms.js';
import { QueueTicketStatus } from '../../generated/prisma/enums.js';

export class CreateQueueTicketDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  customerName?: string;

  @ApiPropertyOptional({ maxLength: 320 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(320)
  customerEmail?: string;

  @ApiPropertyOptional({ maxLength: 32 })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(32)
  customerPhone?: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class UpdateQueueTicketStatusDto {
  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

export class ListQueueTicketsQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: Object.values(QueueTicketStatus) })
  @IsOptional()
  @IsEnum(QueueTicketStatus)
  status?: QueueTicketStatus;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 50 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class QueueOverviewQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;
}
