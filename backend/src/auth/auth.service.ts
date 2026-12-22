import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { APP_CONFIG, type AppConfig } from '../config/configuration.js';
import { ApiError } from '../common/errors/api-error.js';
import { Prisma, type User } from '../generated/prisma/client.js';
import { OneTimeTokenPurpose } from '../generated/prisma/enums.js';
import { MailService } from '../mail/mail.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';
import type { VerifyEmailDto } from './dto/verify-email.dto.js';
import type {
  LoginResult,
  LogoutResult,
  MessageResponse,
  SessionResult,
  UserResponse,
} from './auth.types.js';

function invalidCredentials(): ApiError {
  return new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
}

function invalidToken(): ApiError {
  return new ApiError(400, 'INVALID_TOKEN', 'This link is invalid or has expired.');
}

export function toUserResponse(user: User): UserResponse {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async register(dto: RegisterDto): Promise<MessageResponse> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });

    if (!existing) {
      const passwordHash = await this.passwords.hash(dto.password);
      try {
        const user = await this.prisma.user.create({
          data: { email: dto.email, passwordHash, name: dto.name ?? null, phone: dto.phone },
          select: { id: true, email: true },
        });
        await this.sendVerificationEmail(user);
      } catch (error) {
        // A concurrent registration took this email. Return the same generic response.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
          throw error;
        }
      }
    }

    return { message: 'Registration received. If this email can be registered, a verification email has been sent.' };
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      await this.passwords.verifyAgainstDummy(dto.password);
      throw invalidCredentials();
    }

    const valid = await this.passwords.verify(user.passwordHash, dto.password);
    if (!valid) {
      throw invalidCredentials();
    }

    const session = await this.tokens.createSession({ id: user.id, email: user.email });
    return { ...session, user: toUserResponse(user) };
  }

  async refresh(refreshTokenRaw: string, csrfHeader: string | undefined): Promise<SessionResult> {
    return this.tokens.rotate(refreshTokenRaw, csrfHeader);
  }

  async logout(refreshTokenRaw: string, csrfHeader: string | undefined): Promise<LogoutResult> {
    return this.tokens.revokeSession(refreshTokenRaw, csrfHeader);
  }

  async logoutAll(userId: string): Promise<void> {
    await this.tokens.revokeAllForUser(userId);
  }

  async getMe(userId: string): Promise<UserResponse> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }
    return toUserResponse(user);
  }

  async updateMe(userId: string, dto: { name?: string | null; phone?: string | null }): Promise<UserResponse> {
    const data: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) {
      data.name = dto.name ?? null;
    }
    if (dto.phone !== undefined) {
      data.phone = dto.phone ?? null;
    }
    if (Object.keys(data).length > 0) {
      try {
        await this.prisma.user.update({ where: { id: userId }, data });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
        }
        throw error;
      }
    }
    return this.getMe(userId);
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<MessageResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, email: true },
    });

    if (user) {
      const { token } = await this.tokens.issueOneTimeToken(user.id, OneTimeTokenPurpose.PASSWORD_RESET);
      const link = `${this.config.frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;
      const minutes = this.config.oneTimeTokens.passwordResetTtlMinutes;
      await this.mail.send({
        to: user.email,
        subject: 'Reset your Slotwise password',
        text: `Reset your password by opening this link:\n\n${link}\n\nThis link expires in ${minutes} minutes. If you did not ask for a reset, ignore this email.`,
        html: `<p>Reset your password by opening this link:</p><p><a href="${link}">Reset password</a></p><p>This link expires in ${minutes} minutes. If you did not ask for a reset, ignore this email.</p>`,
      });
    }

    return { message: 'If an account exists for that email, a password reset link has been sent.' };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<MessageResponse> {
    const tokenRow = await this.tokens.findValidOneTimeToken(dto.token, OneTimeTokenPurpose.PASSWORD_RESET);
    if (!tokenRow) {
      throw invalidToken();
    }

    const passwordHash = await this.passwords.hash(dto.newPassword);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const consumed = await this.tokens.consumeOneTimeToken(tx, tokenRow.id);
      if (!consumed) {
        throw invalidToken();
      }
      await tx.user.update({
        where: { id: tokenRow.userId },
        data: { passwordHash },
      });
      // A password reset ends every existing session.
      await tx.refreshToken.updateMany({
        where: { userId: tokenRow.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.oneTimeToken.updateMany({
        where: { userId: tokenRow.userId, purpose: OneTimeTokenPurpose.PASSWORD_RESET, usedAt: null },
        data: { usedAt: now },
      });
    });

    return { message: 'Password has been reset. Sign in with your new password.' };
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<MessageResponse> {
    const tokenRow = await this.tokens.findValidOneTimeToken(dto.token, OneTimeTokenPurpose.EMAIL_VERIFICATION);
    if (!tokenRow) {
      throw invalidToken();
    }

    await this.prisma.$transaction(async (tx) => {
      const consumed = await this.tokens.consumeOneTimeToken(tx, tokenRow.id);
      if (!consumed) {
        throw invalidToken();
      }
      await tx.user.updateMany({
        where: { id: tokenRow.userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
    });

    return { message: 'Email verified successfully.' };
  }

  async resendVerification(userId: string): Promise<MessageResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    if (!user) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }
    if (!user.emailVerifiedAt) {
      await this.sendVerificationEmail(user);
    }
    return { message: 'If your email is not verified, a new verification email has been sent.' };
  }

  private async sendVerificationEmail(user: { id: string; email: string }): Promise<void> {
    const { token } = await this.tokens.issueOneTimeToken(user.id, OneTimeTokenPurpose.EMAIL_VERIFICATION);
    const link = `${this.config.frontendUrl}/verify-email?token=${encodeURIComponent(token)}`;
    const hours = this.config.oneTimeTokens.emailVerificationTtlHours;
    await this.mail.send({
      to: user.email,
      subject: 'Verify your Slotwise email address',
      text: `Verify your email address by opening this link:\n\n${link}\n\nThis link expires in ${hours} hour(s). If you did not create an account, ignore this email.`,
      html: `<p>Verify your email address by opening this link:</p><p><a href="${link}">Verify email</a></p><p>This link expires in ${hours} hour(s). If you did not create an account, ignore this email.</p>`,
    });
  }
}
