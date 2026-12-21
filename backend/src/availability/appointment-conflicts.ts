import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Appointment-conflict integration point.
 *
 * The scheduling engine stays separate from stored appointments. The provider
 * queries active (CONFIRMED) appointment occupied intervals, which already
 * include the service pre/post buffers, so availability filters conflicting
 * staff slots. Exclusive-resource occupancy is filtered by AvailabilityService.
 */

export interface AppointmentConflict {
  staffId: string;
  startsAt: Date;
  endsAt: Date;
}

export interface AppointmentConflictQuery {
  businessId: string;
  branchId: string;
  staffIds: string[];
  fromInstant: Date;
  toExclusiveInstant: Date;
}

export interface AppointmentConflictChecker {
  readonly implemented: boolean;
  findConflicts(query: AppointmentConflictQuery): Promise<AppointmentConflict[]>;
}

export const APPOINTMENT_CONFLICT_CHECKER = Symbol('APPOINTMENT_CONFLICT_CHECKER');

@Injectable()
export class PrismaAppointmentConflictChecker implements AppointmentConflictChecker {
  readonly implemented = true;

  constructor(private readonly prisma: PrismaService) {}

  async findConflicts(query: AppointmentConflictQuery): Promise<AppointmentConflict[]> {
    if (query.staffIds.length === 0) {
      return [];
    }
    const rows = await this.prisma.appointment.findMany({
      where: {
        businessId: query.businessId,
        status: 'CONFIRMED',
        staffId: { in: query.staffIds },
        occupiedStartsAt: { lt: query.toExclusiveInstant },
        occupiedEndsAt: { gt: query.fromInstant },
      },
      select: { staffId: true, occupiedStartsAt: true, occupiedEndsAt: true },
    });
    return rows.map((row) => ({
      staffId: row.staffId,
      startsAt: row.occupiedStartsAt,
      endsAt: row.occupiedEndsAt,
    }));
  }
}
