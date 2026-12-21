import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ApiError } from '../errors/api-error.js';
import type { RequestWithContext } from '../http/request-context.js';
import { PrismaService } from '../../prisma/prisma.service.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function businessNotFound(): ApiError {
  return new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
}

/**
 * Resolves the :businessId route parameter and verifies that the authenticated
 * user is a member of that business. The role comes from the database row.
 * Non-members receive 404 so business existence is not disclosed.
 */
@Injectable()
export class BusinessMemberGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    if (!request.user) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }

    const rawBusinessId = request.params['businessId'];
    const businessId = typeof rawBusinessId === 'string' ? rawBusinessId : '';
    if (!UUID_PATTERN.test(businessId)) {
      throw businessNotFound();
    }

    const membership = await this.prisma.businessMember.findUnique({
      where: { businessId_userId: { businessId, userId: request.user.id } },
      select: { businessId: true, userId: true, role: true },
    });
    if (!membership) {
      throw businessNotFound();
    }

    request.membership = membership;
    return true;
  }
}
