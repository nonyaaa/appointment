import { Module } from '@nestjs/common';
import { AvailabilityController } from './availability.controller.js';
import { AvailabilityService } from './availability.service.js';
import {
  APPOINTMENT_CONFLICT_CHECKER,
  PrismaAppointmentConflictChecker,
} from './appointment-conflicts.js';

@Module({
  controllers: [AvailabilityController],
  providers: [
    AvailabilityService,
    { provide: APPOINTMENT_CONFLICT_CHECKER, useClass: PrismaAppointmentConflictChecker },
  ],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}
