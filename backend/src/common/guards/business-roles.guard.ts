import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../errors/api-error.js';
import { BUSINESS_ROLES_KEY } from '../decorators/business-roles.decorator.js';
import type { RequestWithContext } from '../http/request-context.js';
import type { BusinessRole } from '../../generated/prisma/enums.js';

/** Checks the database membership role against roles declared with @BusinessRoles(). */
@Injectable()
export class BusinessRolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<BusinessRole[]>(BUSINESS_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const membership = request.membership;
    if (!membership) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
    }
    if (!requiredRoles.includes(membership.role)) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
    }
    return true;
  }
}
