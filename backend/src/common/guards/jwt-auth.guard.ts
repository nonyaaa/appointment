import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ApiError } from '../errors/api-error.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import type { RequestWithContext } from '../http/request-context.js';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  sid: string;
  type: 'access';
  iat?: number;
  exp?: number;
}

function unauthenticated(): ApiError {
  return new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const header = request.headers.authorization;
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
