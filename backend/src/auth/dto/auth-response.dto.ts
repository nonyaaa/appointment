import { ApiProperty } from '@nestjs/swagger';

export class MessageResponseDto {
  @ApiProperty({ example: 'Registration received.' })
  message!: string;
}

export class UserResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'owner@example.com' })
  email!: string;

  @ApiProperty({ nullable: true, type: String, example: 'Hanna Tesfaye' })
  name!: string | null;

  @ApiProperty({ nullable: true, type: String, example: '+1 555 123 4567' })
  phone!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  emailVerifiedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class AuthSessionResponseDto {
  @ApiProperty({ description: 'Short-lived JWT access token. Send as Authorization: Bearer.' })
  accessToken!: string;

  @ApiProperty({ description: 'CSRF token for cookie-authenticated auth endpoints. Send in X-CSRF-Token.' })
  csrfToken!: string;

  @ApiProperty({ type: UserResponseDto })
  user!: UserResponseDto;
}

export class RefreshResponseDto {
  @ApiProperty({ description: 'New short-lived JWT access token.' })
  accessToken!: string;

  @ApiProperty({ description: 'New CSRF token for the rotated refresh session.' })
  csrfToken!: string;
}
