import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { CookieOptions, Response } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/configuration.js';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { ApiError } from '../common/errors/api-error.js';
import { OriginGuard } from '../common/guards/origin.guard.js';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard.js';
import type { AuthenticatedUser, RequestWithContext } from '../common/http/request-context.js';
import { AuthService } from './auth.service.js';
import type { MessageResponse } from './auth.types.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import {
  AuthSessionResponseDto,
  MessageResponseDto,
  RefreshResponseDto,
} from './dto/auth-response.dto.js';

const COOKIE_PATH = '/api/v1/auth';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @Post('register')
  @HttpCode(201)
  @ApiOperation({ summary: 'Register a new account. Always returns the same generic response.' })
  @ApiCreatedResponse({ type: MessageResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded.' })
  register(@Body() dto: RegisterDto): Promise<MessageResponse> {
    return this.auth.register(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Log in. Sets the httpOnly refresh cookie and returns access + CSRF tokens.' })
  @ApiOkResponse({ type: AuthSessionResponseDto })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password.' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded.' })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionResponseDto> {
    const result = await this.auth.login(dto);
    this.setRefreshCookie(response, result.refreshToken, result.refreshExpiresAt);
    return {
      accessToken: result.accessToken,
      csrfToken: result.csrfToken,
      user: result.user,
    };
  }

  @Public()
  @UseGuards(OriginGuard, RateLimitGuard)
  @RateLimit({ limit: 60, windowMs: 60_000 })
  @Post('refresh')
  @HttpCode(200)
  @ApiCookieAuth('refreshCookie')
  @ApiOperation({
    summary: 'Rotate the refresh token. Requires the refresh cookie and matching X-CSRF-Token header.',
  })
  @ApiOkResponse({ type: RefreshResponseDto })
  @ApiUnauthorizedResponse({ description: 'Session is invalid, expired, or reused.' })
  @ApiForbiddenResponse({ description: 'Origin not allowed, or missing/invalid CSRF token.' })
  async refresh(
    @Req() request: RequestWithContext,
    @Headers('x-csrf-token') csrfHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RefreshResponseDto> {
    const rawToken = this.readRefreshCookie(request);
    if (!rawToken) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }
    const result = await this.auth.refresh(rawToken, csrfHeader);
    this.setRefreshCookie(response, result.refreshToken, result.refreshExpiresAt);
    return { accessToken: result.accessToken, csrfToken: result.csrfToken };
  }

  @Public()
  @UseGuards(OriginGuard, RateLimitGuard)
  @RateLimit({ limit: 60, windowMs: 60_000 })
  @Post('logout')
  @HttpCode(204)
  @ApiCookieAuth('refreshCookie')
  @ApiOperation({ summary: 'Revoke the current session and clear the refresh cookie.' })
  @ApiNoContentResponse({ description: 'Logged out.' })
  @ApiForbiddenResponse({ description: 'Origin not allowed, or missing/invalid CSRF token.' })
  async logout(
    @Req() request: RequestWithContext,
    @Headers('x-csrf-token') csrfHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const rawToken = this.readRefreshCookie(request);
    if (rawToken) {
      const result = await this.auth.logout(rawToken, csrfHeader);
      if (result === 'invalid_csrf') {
        throw new ApiError(403, 'CSRF_INVALID', 'Missing or invalid CSRF token.');
      }
    }
    this.clearRefreshCookie(response);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  @Post('logout-all')
  @HttpCode(204)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Revoke every refresh session for the current user.' })
  @ApiNoContentResponse({ description: 'All sessions revoked.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user.id);
    this.clearRefreshCookie(response);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 5, windowMs: 60_000 })
  @Post('password/forgot')
  @HttpCode(202)
  @ApiOperation({ summary: 'Request a password reset link. Always returns the same generic response.' })
  @ApiAcceptedResponse({ type: MessageResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  forgotPassword(@Body() dto: ForgotPasswordDto): Promise<MessageResponse> {
    return this.auth.forgotPassword(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @Post('password/reset')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reset a password with a one-time token. Revokes all refresh sessions.' })
  @ApiOkResponse({ type: MessageResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed or token invalid/expired.' })
  @ApiBody({ type: ResetPasswordDto })
  resetPassword(@Body() dto: ResetPasswordDto): Promise<MessageResponse> {
    return this.auth.resetPassword(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @Post('email/verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Verify an email address with a one-time token.' })
  @ApiOkResponse({ type: MessageResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed or token invalid/expired.' })
  verifyEmail(@Body() dto: VerifyEmailDto): Promise<MessageResponse> {
    return this.auth.verifyEmail(dto);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 5, windowMs: 60_000 })
  @Post('email/resend')
  @HttpCode(202)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Send a new verification email to the current user.' })
  @ApiAcceptedResponse({ type: MessageResponseDto })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  resendVerification(@CurrentUser() user: AuthenticatedUser): Promise<MessageResponse> {
    return this.auth.resendVerification(user.id);
  }

  private readRefreshCookie(request: RequestWithContext): string | undefined {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[this.config.refreshToken.cookieName];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private cookieOptions(): CookieOptions {
    const { cookieSecure, cookieDomain } = this.config.refreshToken;
    return {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'strict',
      path: COOKIE_PATH,
      ...(cookieDomain ? { domain: cookieDomain } : {}),
    };
  }

  private setRefreshCookie(response: Response, token: string, expiresAt: Date): void {
    response.cookie(this.config.refreshToken.cookieName, token, {
      ...this.cookieOptions(),
      expires: expiresAt,
    });
  }

  private clearRefreshCookie(response: Response): void {
    response.clearCookie(this.config.refreshToken.cookieName, this.cookieOptions());
  }
}
