import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/configuration.js';
import { ApiError } from '../errors/api-error.js';
import type { RequestWithContext } from '../http/request-context.js';

/**
 * CSRF defense for cookie-authenticated auth endpoints.
 * If a browser supplies an Origin header, it must be in the CORS allowlist.
 * Non-browser clients have no Origin header; they still need the CSRF header token.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const origin = request.headers.origin;
    if (origin === undefined) {
      return true;
    }
    if (typeof origin === 'string' && this.config.corsOrigins.includes(origin)) {
      return true;
    }
    throw new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
  }
}
