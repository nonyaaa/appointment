import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Logger } from 'pino';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { AppLogger } from '../../src/common/logging/app-logger.service.js';
import { APP_LOGGER_PINO } from '../../src/common/logging/logger.module.js';
import { EMAIL_TRANSPORT, type EmailMessage, type EmailTransport } from '../../src/mail/mail.types.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

export interface CapturedEmail extends EmailMessage {
  sentAt: Date;
}

export interface EmailControl {
  fail: boolean;
  failReason?: string;
}

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  emails: CapturedEmail[];
  emailControl: EmailControl;
}

export async function createTestApp(): Promise<TestApp> {
  const emails: CapturedEmail[] = [];
  const emailControl: EmailControl = { fail: false };
  const captureTransport: EmailTransport = {
    send: async (message) => {
      if (emailControl.fail) {
        throw new Error(emailControl.failReason ?? 'Simulated email provider failure.');
      }
      emails.push({ ...message, sentAt: new Date() });
    },
  };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EMAIL_TRANSPORT)
    .useValue(captureTransport)
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  const logger = app.get<Logger>(APP_LOGGER_PINO);
  app.useLogger(app.get(AppLogger));
  configureApp(app, logger);
  await app.init();

  return { app, prisma: app.get(PrismaService), emails, emailControl };
}

export async function closeTestApp(context: TestApp | undefined): Promise<void> {
  if (context?.app) {
    await context.app.close();
  }
}

/** Last line of defense: destructive cleanup only against a database ending in _test. */
export function assertTestDatabase(): void {
  const url = process.env.DATABASE_URL ?? '';
  const databaseName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  if (!databaseName.endsWith('_test')) {
    throw new Error('Refusing to reset a database whose name does not end with "_test".');
  }
}

export async function resetDatabase(prisma: PrismaService): Promise<void> {
  assertTestDatabase();
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "refresh_tokens", "one_time_tokens", "audit_logs", "idempotency_keys", ' +
      '"queue_ticket_history", "queue_tickets", ' +
      '"appointment_history", "appointment_resources", "notification_outbox", "booking_idempotency_keys", "appointments", ' +
      '"resource_service_branches", "resources", "staff_time_off", "staff_breaks", "staff_working_hours", ' +
      '"staff_services", "staff_branches", "staff_profiles", "service_branches", "services", ' +
      '"branch_holidays", "branch_opening_hours", "branches", ' +
      '"business_customers", "business_invitations", "business_members", "businesses", "users", "categories" ' +
      'RESTART IDENTITY CASCADE',
  );
}
