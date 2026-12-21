import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({ description: 'One-time token from the password reset email.', minLength: 20, maxLength: 200 })
  @IsString()
  @Length(20, 200)
  token!: string;

  @ApiProperty({ example: 'a-new-correct-horse-42', minLength: 10, maxLength: 128 })
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPassword!: string;
}
