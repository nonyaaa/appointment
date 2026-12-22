import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, MaxLength, MinLength } from 'class-validator';
import { normalizeEmail, trimString } from '../../common/dto/transforms.js';

export class RegisterDto {
  @ApiProperty({ example: 'owner@example.com', maxLength: 320 })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty({ example: 'correct-horse-battery-9', minLength: 10, maxLength: 128 })
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional({ example: 'Hanna Tesfaye', maxLength: 120 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiProperty({ example: '+1 555 123 4567', maxLength: 32 })
  @Transform(trimString)
  @IsString()
  @Length(5, 32)
  phone!: string;
}
