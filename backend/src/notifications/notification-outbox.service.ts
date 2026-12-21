import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { NotificationEventType } from '../generated/prisma/enums.js';

const MAX_DISPATCH_ATTEMPTS = 5;
const DISPATCH_BATCH_SIZE = 50;

export interface EnqueueNotificationInput {
  businessId: string;
  appointmentId?: string | null;
  eventType: NotificationEventType;
  recipientEmail: string;
  recipientName?: string | null;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  payload: Prisma.InputJsonValue;
}

export interface DispatchResult {
  sent: number;
  failed: number;
}

/**
 * Transactional notification outbox.
 *
 * Booking transactions call `enqueue(tx, ...)` so the notification commits or
 * rolls back together with the appointment. Delivery happens after commit via
 * `dispatchPending()` and never decides whether a booking succeeds. A provider
 * failure records FAILED with the last error so the row stays retryable.
 */
@Injectable()
export class NotificationOutboxService {
  private readonly logger = new Logger(NotificationOutboxService.name);
  private dispatching = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async enqueue(tx: Prisma.TransactionClient, input: EnqueueNotificationInput): Promise<{ id: string }> {
    return tx.notificationOutbox.create({
      data: {
        businessId: input.businessId,
        appointmentId: input.appointmentId ?? null,
        eventType: input.eventType,
        recipientEmail: input.recipientEmail,
        recipientName: input.recipientName ?? null,
        subject: input.subject,
        bodyText: input.bodyText,
        bodyHtml: input.bodyHtml,
        payload: input.payload,
      },
      select: { id: true },
    });
  }

  /**
   * Sends due PENDING rows and retries due FAILED rows (up to the attempt cap).
   * In-process dispatch is serialized to avoid duplicate sends. This is enough
   * for a single API instance; use row-level claiming across instances.
   */
  async dispatchPending(maxAttempts: number = MAX_DISPATCH_ATTEMPTS): Promise<DispatchResult> {
    if (this.dispatching) {
      return { sent: 0, failed: 0 };
    }
    this.dispatching = true;
    try {
      const now = new Date();
      const rows = await this.prisma.notificationOutbox.findMany({
        where: {
          OR: [
            { status: 'PENDING', availableAt: { lte: now } },
            { status: 'FAILED', availableAt: { lte: now }, attempts: { lt: maxAttempts } },
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: DISPATCH_BATCH_SIZE,
      });

      let sent = 0;
      let failed = 0;
      for (const row of rows) {
        const attempts = row.attempts + 1;
        let result: { ok: boolean; error?: string };
        try {
          result = await this.mail.sendDetailed({
            to: row.recipientEmail,
            subject: row.subject,
            text: row.bodyText,
            html: row.bodyHtml,
          });
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : 'unknown error' };
        }

        if (result.ok) {
          await this.prisma.notificationOutbox.update({
            where: { id: row.id },
            data: {
              status: 'SENT',
              attempts,
              sentAt: new Date(),
              lastError: null,
            },
          });
          sent += 1;
        } else {
          const lastError = (result.error ?? 'Email delivery failed.').slice(0, 1000);
          await this.prisma.notificationOutbox.update({
            where: { id: row.id },
            data: {
              status: 'FAILED',
              attempts,
              lastError,
              // Make the row immediately eligible for the next retry run.
              availableAt: new Date(),
            },
          });
          failed += 1;
          this.logger.warn(`Outbox notification ${row.id} failed on attempt ${attempts}: ${lastError}`);
        }
      }
      return { sent, failed };
    } finally {
      this.dispatching = false;
    }
  }
}
