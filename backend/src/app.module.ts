import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { APP_CONFIG, type AppConfig } from './config/configuration.js';
import { AppConfigModule } from './config/config.module.js';
import { LoggerModule } from './common/logging/logger.module.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { MailModule } from './mail/mail.module.js';
import { AuditModule } from './audit/audit.module.js';
import { HealthModule } from './health/health.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BusinessesModule } from './businesses/businesses.module.js';
import { BranchesModule } from './branches/branches.module.js';
import { ServicesModule } from './services/services.module.js';
import { StaffModule } from './staff/staff.module.js';
import { ResourcesModule } from './resources/resources.module.js';
import { AvailabilityModule } from './availability/availability.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AppointmentsModule } from './appointments/appointments.module.js';
import { PublicModule } from './public/public.module.js';
import { QueuesModule } from './queues/queues.module.js';
import { PlatformModule } from './platform/platform.module.js';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule,
    JwtModule.registerAsync({
      global: true,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        secret: config.jwt.accessSecret,
        signOptions: { expiresIn: config.jwt.accessTtlSeconds },
      }),
    }),
    PrismaModule,
    MailModule,
    AuditModule,
    HealthModule,
    CategoriesModule,
    AuthModule,
    BusinessesModule,
    BranchesModule,
    ServicesModule,
    StaffModule,
    ResourcesModule,
    AvailabilityModule,
    NotificationsModule,
    AppointmentsModule,
    PublicModule,
    QueuesModule,
    PlatformModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],
})
export class AppModule {}
