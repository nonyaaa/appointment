import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

export class VerifyEmailDto {
  @ApiProperty({ description: 'One-time token from the verification email.', minLength: 20, maxLength: 200 })
  @IsString()
  @Length(20, 200)
  token!: string;
}
