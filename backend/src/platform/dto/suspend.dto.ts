import { IsOptional, IsString, MaxLength } from 'class-validator';

export class SuspendDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}