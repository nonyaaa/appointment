import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { BusinessMembershipContext, RequestWithContext } from '../http/request-context.js';

/** Returns the membership resolved by BusinessMemberGuard for the current request. */
export const CurrentMembership = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): BusinessMembershipContext => {
    const request = ctx.switchToHttp().getRequest<RequestWithContext>();
    if (!request.membership) {
      throw new Error('CurrentMembership used on a route without BusinessMemberGuard.');
    }
    return request.membership;
  },
);
