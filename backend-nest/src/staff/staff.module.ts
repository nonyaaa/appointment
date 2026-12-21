import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { StaffController } from './staff.controller.js';
import { StaffSchedulesController } from './staff-schedules.controller.js';
import { StaffSchedulesService } from './staff-schedules.service.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [AuditModule],
  controllers: [StaffController, StaffSchedulesController],
  providers: [StaffService, StaffSchedulesService],
})
export class StaffModule {}
