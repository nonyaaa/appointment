import { Inject, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';
import { APP_CONFIG, type AppConfig } from '../config/configuration.js';
import { ApiError } from '../common/errors/api-error.js';
import { generateOpaqueToken, newUuid, safeEqualHex, sha256Hex } from '../common/crypto/tokens.js';
import type { Prisma } from '../generated/prisma/client.js';
import { OneTimeTokenPurpose } from '../generated/prisma/enums.js';
import type { LogoutResult, SessionResult } from './auth.types.js';

const DAY_MS = 86_400_000;

function invalidSession(): ApiError {
  return new ApiError(401, 'SESSION_INVALID', 'Your session is invalid or has expired. Sign in again.');
}

function invalidCsrf(): ApiError {
  return new ApiError(403, 'CSRF_INVALID', 'Missing or invalid CSRF token.');
}

@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Starts a new refresh token family (one login session). */
  async createSession(user: { id: string; email: string }): Promise<SessionResult> {
    const familyId = newUuid();
    const refreshToken = generateOpaqueToken();
    const csrfToken = generateOpaqueToken();
    const refreshExpiresAt = new Date(Date.now() + this.config.refreshToken.ttlDays * DAY_MS);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: sha256Hex(refreshToken),
        csrfTokenHash: sha256Hex(csrfToken),
        expiresAt: refreshExpiresAt,
      },
    });

    const accessToken = await this.signAccessToken(user.id, user.email, familyId);
    return { accessToken, csrfToken, refreshToken, refreshExpiresAt };
  }

  /**
   * Rotates a refresh token. Reuse of an already-rotated token revokes the whole
   * session family. The CSRF token is checked before a valid token is consumed.
   */
  async rotate(refreshTokenRaw: string, csrfHeader: string | undefined): Promise<SessionResult> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(refreshTokenRaw) },
    });
    if (!existing) {
      throw invalidSession();
    }

    const now = new Date();

    // A token that was already used means replay. Revoke the family immediately.
    if (existing.usedAt !== null) {
      await this.revokeFamily(existing.familyId);
      this.logger.warn('Refresh token reuse detected; session family revoked');
      throw invalidSession();
    }

    if (existing.revokedAt !== null || existing.expiresAt.getTime() <= now.getTime()) {
      throw invalidSession();
    }

    if (!csrfHeader || !safeEqualHex(sha256Hex(csrfHeader), existing.csrfTokenHash)) {
      throw invalidCsrf();
    }

    const user = await this.prisma.user.findUnique({
      where: { id: existing.userId },
      select: { id: true, email: true },
    });
    if (!user) {
      await this.revokeFamily(existing.familyId);
      throw invalidSession();
    }

    const newRefreshToken = generateOpaqueToken();
    const newCsrfToken = generateOpaqueToken();
    const newExpiresAt = new Date(now.getTime() + this.config.refreshToken.ttlDays * DAY_MS);

    const rotated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({
        where: { id: existing.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now, revokedAt: now },
      });
      if (claimed.count !== 1) {
        return null;
      }

      const created = await tx.refreshToken.create({
        data: {
          userId: user.id,
          familyId: existing.familyId,
          tokenHash: sha256Hex(newRefreshToken),
          csrfTokenHash: sha256Hex(newCsrfToken),
          expiresAt: newExpiresAt,
        },
      });
      await tx.refreshToken.update({
        where: { id: existing.id },
        data: { replacedByTokenId: created.id },
      });
      return created;
    });

    if (!rotated) {
      await this.revokeFamily(existing.familyId);
      this.logger.warn('Concurrent refresh token rotation detected; session family revoked');
      throw invalidSession();
    }

    const accessToken = await this.signAccessToken(user.id, user.email, existing.familyId);
    return { accessToken, csrfToken: newCsrfToken, refreshToken: newRefreshToken, refreshExpiresAt: newExpiresAt };
  }

  /** Revokes the session that owns the refresh cookie. */
  async revokeSession(refreshTokenRaw: string, csrfHeader: string | undefined): Promise<LogoutResult> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(refreshTokenRaw) },
      select: { familyId: true, csrfTokenHash: true },
    });
    if (!existing) {
      return 'missing';
    }
    if (!csrfHeader || !safeEqualHex(sha256Hex(csrfHeader), existing.csrfTokenHash)) {
      return 'invalid_csrf';
    }
    await this.revokeFamily(existing.familyId);
    return 'revoked';
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllForUser(userId: string): Promise<number> {
    const result = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count;
  }

  async issueOneTimeToken(
    userId: string,
    purpose: OneTimeTokenPurpose,
  ): Promise<{ token: string; expiresAt: Date }> {
    const ttlMs =
      purpose === OneTimeTokenPurpose.PASSWORD_RESET
        ? this.config.oneTimeTokens.passwordResetTtlMinutes * 60_000
        : this.config.oneTimeTokens.emailVerificationTtlHours * 3_600_000;
    const token = generateOpaqueToken();
    const expiresAt = new Date(Date.now() + ttlMs);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.oneTimeToken.updateMany({
        where: { userId, purpose, usedAt: null },
        data: { usedAt: now },
      });
      await tx.oneTimeToken.create({
        data: { userId, purpose, tokenHash: sha256Hex(token), expiresAt },
      });
    });

    return { token, expiresAt };
  }

  async findValidOneTimeToken(rawToken: string, purpose: OneTimeTokenPurpose) {
    return this.prisma.oneTimeToken.findFirst({
      where: {
        tokenHash: sha256Hex(rawToken),
        purpose,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, userId: true },
    });
  }

  async consumeOneTimeToken(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<boolean> {
    const result = await tx.oneTimeToken.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    return result.count === 1;
  }

  private signAccessToken(userId: string, email: string, familyId: string): Promise<string> {
    return this.jwtService.signAsync({ sub: userId, email, sid: familyId, type: 'access', jti: newUuid() });
  }
}
