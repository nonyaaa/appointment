import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';
import { normalizeOptionalString } from '../../common/dto/transforms.js';

export class UpdateProfileDto {
  @ApiPropertyOptional({ maxLength: 120, nullable: true, example: 'Hanna Tesfaye' })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @Length(1, 120)
  name?: string | null;

  @ApiPropertyOptional({ maxLength: 32, nullable: true, example: '+1 555 123 4567' })
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @Length(5, 32)
  phone?: string | null;
}
