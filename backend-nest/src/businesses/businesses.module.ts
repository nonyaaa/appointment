import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { BusinessesController } from './businesses.controller.js';
import { BusinessesService } from './businesses.service.js';
import { BusinessReadinessService } from './business-readiness.service.js';

@Module({
  imports: [AuditModule],
  controllers: [BusinessesController],
  providers: [BusinessesService, BusinessReadinessService],
})
export class BusinessesModule {}
