import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../errors/api-error.js';
import { PLATFORM_PERMISSIONS_KEY } from '../decorators/platform-permissions.decorator.js';
import type { RequestWithContext } from '../http/request-context.js';

@Injectable()
export class PlatformPermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PLATFORM_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) {
      return true;
    }
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const granted = request.platformAdmin?.permissions ?? [];
    const missing = required.filter((p) => !granted.includes(p as any));
    if (missing.length > 0) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
    }
    return true;
  }
}