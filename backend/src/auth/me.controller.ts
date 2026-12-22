import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/http/request-context.js';
import { AuthService } from './auth.service.js';
import type { UserResponse } from './auth.types.js';
import { UserResponseDto } from './dto/auth-response.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

@ApiTags('Users')
@ApiBearerAuth('access-token')
@Controller('me')
export class MeController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  @ApiOkResponse({ type: UserResponseDto, description: 'The authenticated user.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  me(@CurrentUser() user: AuthenticatedUser): Promise<UserResponse> {
    return this.auth.getMe(user.id);
  }

  @Patch()
  @ApiOperation({ summary: 'Update the authenticated user profile (display name).' })
  @ApiOkResponse({ type: UserResponseDto, description: 'The updated user.' })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<UserResponse> {
    return this.auth.updateMe(user.id, dto);
  }
}
