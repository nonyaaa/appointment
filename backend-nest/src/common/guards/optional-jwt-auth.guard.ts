import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiError } from '../errors/api-error.js';
import type { AccessTokenPayload } from './jwt-auth.guard.js';
import type { RequestWithContext } from '../http/request-context.js';

function unauthenticated(): ApiError {
  return new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
}

/**
 * Route guard for endpoints that accept either an authenticated user or a
 * guest. No Authorization header means guest. A present but invalid Bearer
 * token is rejected instead of silently falling back to guest.
 */
@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const header = request.headers.authorization;
    if (header === undefined || header === '') {
      return true;
    }
    const [scheme, token] = typeof header === 'string' ? header.split(' ') : [];
    if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
      throw unauthenticated();
    }
    try {
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token);
      if (
        payload.type !== 'access' ||
        typeof payload.sub !== 'string' ||
        typeof payload.email !== 'string' ||
        typeof payload.sid !== 'string'
      ) {
        throw new Error('Invalid access token payload.');
      }
      request.user = { id: payload.sub, email: payload.email, sessionId: payload.sid };
      return true;
    } catch {
      throw unauthenticated();
    }
  }
}
