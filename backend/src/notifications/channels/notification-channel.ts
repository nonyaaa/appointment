import { Injectable } from '@nestjs/common';
import type { NotificationOutbox } from '../../generated/prisma/client.js';
import type { MailService } from '../../mail/mail.service.js';

export interface NotificationChannel {
  name: string;
  send(row: NotificationOutbox, mail: MailService): Promise<{ ok: boolean; error?: string }>;
}

@Injectable()
export class EmailNotificationChannel implements NotificationChannel {
  name = 'EMAIL';
  async send(row: NotificationOutbox, mail: MailService): Promise<{ ok: boolean; error?: string }> {
    if (!row.recipientEmail) {
      return { ok: false, error: 'Recipient email is missing.' };
    }
    return mail.sendDetailed({
      to: row.recipientEmail,
      subject: row.subject,
      text: row.bodyText,
      html: row.bodyHtml,
    });
  }
}

/**
 * Extension point for future channels. These are intentionally not wired to any
 * provider and never fake delivery. Enabling them requires implementing `send`
 * with a real provider and adding the channel to the module providers.
 */
export class SmsNotificationChannel implements NotificationChannel {
  name = 'SMS';
  async send(_row: NotificationOutbox, _mail: MailService): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'SMS channel is not configured.' };
  }
}

export class WhatsAppNotificationChannel implements NotificationChannel {
  name = 'WHATSAPP';
  async send(_row: NotificationOutbox, _mail: MailService): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'WhatsApp channel is not configured.' };
  }
}
