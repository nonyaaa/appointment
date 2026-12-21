import { SetMetadata } from '@nestjs/common';
import type { BusinessRole } from '../../generated/prisma/enums.js';

export const BUSINESS_ROLES_KEY = 'businessRoles';

/** Restricts a route to the listed business roles. Roles come from the database membership. */
export const BusinessRoles = (...roles: BusinessRole[]) => SetMetadata(BUSINESS_ROLES_KEY, roles);
