import type { Request } from 'express';
import type { BusinessRole } from '../../generated/prisma/enums.js';
import type { PlatformRole, PlatformPermission } from '../../generated/prisma/enums.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  sessionId: string;
}

export interface BusinessMembershipContext {
  businessId: string;
  userId: string;
  role: BusinessRole;
}

/** Express request plus the per-request context set by middleware and guards. */
export interface PlatformAdminContext {
  userId: string;
  role: PlatformRole;
  permissions: PlatformPermission[];
}

export interface RequestWithContext extends Request {
  requestId: string;
  user?: AuthenticatedUser;
  membership?: BusinessMembershipContext;
  platformAdmin?: PlatformAdminContext;
}

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

export function extractRequestMeta(request: RequestWithContext): RequestMeta {
  const userAgentHeader = request.headers['user-agent'];
  const userAgent = typeof userAgentHeader === 'string' ? userAgentHeader.slice(0, 512) : undefined;
  return {
    ipAddress: request.ip ? request.ip.slice(0, 64) : undefined,
    userAgent,
    requestId: request.requestId,
  };
}
