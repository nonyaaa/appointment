import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { BusinessAppointmentsController } from './business-appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';

@Module({
  imports: [AuditModule, NotificationsModule],
  controllers: [AppointmentsController, BusinessAppointmentsController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
