import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiError } from '../common/errors/api-error.js';

export type ReadinessCheckCode =
  | 'ACTIVE_BRANCH'
  | 'BRANCH_OPENING_HOURS'
  | 'ACTIVE_SERVICE_ASSIGNED'
  | 'QUALIFIED_ACTIVE_STAFF'
  | 'STAFF_WORKING_HOURS';

export interface ReadinessCheck {
  code: ReadinessCheckCode;
  ready: boolean;
  message: string;
}

export interface BranchReadiness {
  branchId: string;
  name: string;
  timezone: string;
  ready: boolean;
  missing: ReadinessCheckCode[];
  checks: ReadinessCheck[];
}

export interface BusinessReadinessResponse {
  businessId: string;
  ready: boolean;
  bestBranchId: string | null;
  missing: ReadinessCheckCode[];
  checks: ReadinessCheck[];
  branches: BranchReadiness[];
}

const CHECK_MESSAGES: Record<ReadinessCheckCode, string> = {
  ACTIVE_BRANCH: 'At least one active branch is required.',
  BRANCH_OPENING_HOURS: 'At least one active branch must have opening hours.',
  ACTIVE_SERVICE_ASSIGNED: 'At least one active service must be assigned to that branch.',
  QUALIFIED_ACTIVE_STAFF:
    'At least one active staff member must be assigned to that branch and qualified for an active service assigned to it.',
  STAFF_WORKING_HOURS: 'That qualified active staff member must have working hours at the branch.',
};

const ALL_CODES: ReadinessCheckCode[] = [
  'ACTIVE_BRANCH',
  'BRANCH_OPENING_HOURS',
  'ACTIVE_SERVICE_ASSIGNED',
  'QUALIFIED_ACTIVE_STAFF',
  'STAFF_WORKING_HOURS',
];

function check(code: ReadinessCheckCode, ready: boolean): ReadinessCheck {
  return { code, ready, message: CHECK_MESSAGES[code] };
}

@Injectable()
export class BusinessReadinessService {
  constructor(private readonly prisma: PrismaService) {}

  async getReadiness(businessId: string): Promise<BusinessReadinessResponse> {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });
    if (!business) {
      throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found.');
    }

    // Only an active branch can be published. Readiness needs one active branch
    // that satisfies every requirement together, not a mix of different branches.
    const branches = await this.prisma.branch.findMany({
      where: { businessId, isActive: true },
      include: {
        openingHours: { select: { id: true }, take: 1 },
        serviceBranches: {
          where: { service: { isActive: true } },
          select: { serviceId: true },
        },
        staffBranches: {
          where: { staff: { isActive: true } },
          select: {
            staff: {
              select: {
                id: true,
                qualifications: { select: { serviceId: true } },
                workingHours: { select: { branchId: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const branchReadiness: BranchReadiness[] = branches.map((branch) => {
      const activeServiceIds = new Set(branch.serviceBranches.map((item) => item.serviceId));
      const hasOpeningHours = branch.openingHours.length > 0;
      const hasActiveService = activeServiceIds.size > 0;

      const qualifiedStaff = branch.staffBranches.filter((assignment) =>
        assignment.staff.qualifications.some((qualification) => activeServiceIds.has(qualification.serviceId)),
      );
      const hasQualifiedStaff = qualifiedStaff.length > 0;
      const hasStaffWorkingHours = qualifiedStaff.some((assignment) =>
        assignment.staff.workingHours.some((workingHour) => workingHour.branchId === branch.id),
      );

      const checks: ReadinessCheck[] = [
        check('ACTIVE_BRANCH', true),
        check('BRANCH_OPENING_HOURS', hasOpeningHours),
        check('ACTIVE_SERVICE_ASSIGNED', hasActiveService),
        check('QUALIFIED_ACTIVE_STAFF', hasQualifiedStaff),
        check('STAFF_WORKING_HOURS', hasStaffWorkingHours),
      ];
      const missing = checks.filter((item) => !item.ready).map((item) => item.code);
      return {
        branchId: branch.id,
        name: branch.name,
        timezone: branch.timezone,
        ready: missing.length === 0,
        missing,
        checks,
      };
    });

    const readyBranch = branchReadiness.find((branch) => branch.ready);
    if (readyBranch) {
      return {
        businessId,
        ready: true,
        bestBranchId: readyBranch.branchId,
        missing: [],
        checks: readyBranch.checks,
        branches: branchReadiness,
      };
    }

    if (branchReadiness.length === 0) {
      const checks = ALL_CODES.map((code) => check(code, false));
      return {
        businessId,
        ready: false,
        bestBranchId: null,
        missing: ALL_CODES.slice(),
        checks,
        branches: [],
      };
    }

    // Explain what is missing on the branch that is closest to ready.
    const best = branchReadiness.reduce((current, candidate) => {
      return candidate.missing.length < current.missing.length ? candidate : current;
    });
    return {
      businessId,
      ready: false,
      bestBranchId: best.branchId,
      missing: best.missing,
      checks: best.checks,
      branches: branchReadiness,
    };
  }
}
