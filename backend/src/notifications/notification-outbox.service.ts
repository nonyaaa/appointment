import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { NotificationEventType, NotificationChannel as PrismaChannel } from '../generated/prisma/enums.js';
import { NotificationChannel } from './channels/notification-channel.js';

const MAX_DISPATCH_ATTEMPTS = 5;
const DISPATCH_BATCH_SIZE = 50;
const DISPATCH_INTERVAL_MS = 30_000;

export interface EnqueueNotificationInput {
  businessId: string;
  appointmentId?: string | null;
  eventType: NotificationEventType;
  channel?: PrismaChannel;
  recipientEmail?: string | null;
  recipientPhone?: string | null;
  recipientName?: string | null;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  payload: Prisma.InputJsonValue;
  availableAt?: Date;
}

export interface DispatchResult {
  sent: number;
  failed: number;
}

@Injectable()
export class NotificationOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationOutboxService.name);
  private dispatching = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    @Inject('NOTIFICATION_CHANNELS') private readonly channels: NotificationChannel[],
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.dispatchPending().catch((error) => {
        this.logger.error(`Background dispatch failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      });
    }, DISPATCH_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async enqueue(tx: Prisma.TransactionClient, input: EnqueueNotificationInput): Promise<{ id: string }> {
    return tx.notificationOutbox.create({
      data: {
        businessId: input.businessId,
        appointmentId: input.appointmentId ?? null,
        eventType: input.eventType,
        channel: input.channel ?? 'EMAIL',
        recipientEmail: input.recipientEmail ?? null,
        recipientPhone: input.recipientPhone ?? null,
        recipientName: input.recipientName ?? null,
        subject: input.subject,
        bodyText: input.bodyText,
        bodyHtml: input.bodyHtml,
        payload: input.payload,
        availableAt: input.availableAt ?? new Date(),
      },
      select: { id: true },
    });
  }

  async cancelPendingForAppointment(appointmentId: string): Promise<void> {
    await this.prisma.notificationOutbox.updateMany({
      where: { appointmentId, status: 'PENDING' },
      data: { status: 'CANCELLED', lastError: 'Appointment cancelled or rescheduled.' },
    });
  }

  async dispatchPending(maxAttempts: number = MAX_DISPATCH_ATTEMPTS): Promise<DispatchResult> {
    if (this.dispatching) {
      return { sent: 0, failed: 0 };
    }
    this.dispatching = true;
    try {
      const now = new Date();
      const rows = await this.prisma.notificationOutbox.findMany({
        where: {
          status: { in: ['PENDING', 'FAILED'] },
          availableAt: { lte: now },
          attempts: { lt: maxAttempts },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: DISPATCH_BATCH_SIZE,
      });

      let sent = 0;
      let failed = 0;
      for (const row of rows) {
        const attempts = row.attempts + 1;
        const channelName = (row as { channel?: string | null }).channel ?? 'EMAIL';
        const channel = (this.channels.find((c) => c.name === channelName) ?? this.channels[0]) as NotificationChannel;
        let result: { ok: boolean; error?: string };
        try {
          result = await channel.send(row, this.mail);
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : 'unknown error' };
        }

        if (result.ok) {
          await this.prisma.notificationOutbox.update({
            where: { id: row.id },
            data: { status: 'SENT', attempts, sentAt: new Date(), lastError: null },
          });
          sent += 1;
        } else {
          const lastError = (result.error ?? 'Delivery failed.').slice(0, 1000);
          await this.prisma.notificationOutbox.update({
            where: { id: row.id },
            data: {
              status: 'FAILED',
              attempts,
              lastError,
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
