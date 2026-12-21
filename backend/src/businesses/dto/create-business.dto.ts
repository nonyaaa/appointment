import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsTimeZone, IsUUID, Length, MaxLength } from 'class-validator';
import { trimString } from '../../common/dto/transforms.js';

export class CreateBusinessDto {
  @ApiProperty({ example: 'Glow Salon', minLength: 2, maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @Length(2, 120)
  name!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Optional category id from GET /api/v1/categories.',
  })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({
    example: 'Africa/Addis_Ababa',
    description: 'IANA time zone. Defaults to Africa/Addis_Ababa.',
    maxLength: 64,
  })
  @IsOptional()
  @IsTimeZone()
  @MaxLength(64)
  timezone?: string;
}
