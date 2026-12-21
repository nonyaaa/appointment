import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedUser, RequestWithContext } from '../http/request-context.js';

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
  const request = ctx.switchToHttp().getRequest<RequestWithContext>();
  if (!request.user) {
    throw new Error('CurrentUser used on a route without JwtAuthGuard.');
  }
  return request.user;
});
