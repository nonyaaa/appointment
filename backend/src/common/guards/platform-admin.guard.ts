import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ApiError } from '../errors/api-error.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { RequestWithContext } from '../http/request-context.js';
import type { PlatformRole } from '../../generated/prisma/enums.js';

function forbidden(): ApiError {
  return new ApiError(403, 'FORBIDDEN', 'Platform administrator access required.');
}

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    if (!request.user?.id) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: request.user.id },
      select: { id: true, platformRole: true, suspendedAt: true },
    });

    if (!user || user.platformRole === 'NONE' || user.suspendedAt) {
      throw forbidden();
    }

    const grants = await this.prisma.platformAdminPermission.findMany({
      where: { userId: user.id },
      select: { permission: true },
    });

    const permissions = grants.map((g) => g.permission);
    // SUPER_ADMIN implicitly has every permission.
    if (user.platformRole === 'SUPER_ADMIN') {
      const all = [
        'OVERVIEW_READ',
        'BUSINESSES_READ',
        'BUSINESSES_MANAGE',
        'USERS_READ',
        'USERS_MANAGE',
        'ADMINS_MANAGE',
        'AUDIT_READ',
      ] as const;
      for (const p of all) {
        if (!permissions.includes(p as any)) permissions.push(p as any);
      }
    }

    request.platformAdmin = {
      userId: user.id,
      role: user.platformRole as PlatformRole,
      permissions,
    };
    return true;
  }
}