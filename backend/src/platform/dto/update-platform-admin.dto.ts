import { IsArray, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { PlatformPermission, PlatformRole } from '../../generated/prisma/enums.js';

export class UpdatePlatformAdminDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEnum(PlatformRole)
  role?: PlatformRole;

  @IsOptional()
  @IsArray()
  @IsEnum(PlatformPermission, { each: true })
  permissions?: PlatformPermission[];

  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;
}
