import { IsArray, IsEmail, IsEnum, IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PlatformPermission, PlatformRole } from '../../generated/prisma/enums.js';

export class CreatePlatformAdminDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsEnum(PlatformRole)
  role!: PlatformRole;

  @IsOptional()
  @IsArray()
  @IsEnum(PlatformPermission, { each: true })
  permissions?: PlatformPermission[];
}
