import { Module } from '@nestjs/common';
import { PlatformController } from './platform.controller.js';
import { PlatformService } from './platform.service.js';
import { PlatformAuditService } from './platform-audit.service.js';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard.js';
import { PlatformPermissionGuard } from '../common/guards/platform-permission.guard.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformAuditService, PlatformAdminGuard, PlatformPermissionGuard],
  exports: [PlatformAuditService],
})
export class PlatformModule {}