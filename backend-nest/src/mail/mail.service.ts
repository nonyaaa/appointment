import { Inject, Injectable, Logger } from '@nestjs/common';
import { EMAIL_TRANSPORT, type EmailMessage, type EmailTransport } from './mail.types.js';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(@Inject(EMAIL_TRANSPORT) private readonly transport: EmailTransport) {}

  /**
   * Sends an email without throwing. Authentication flows must not fail because
   * an external email provider is unavailable. Logs never include message bodies.
   */
  async send(message: EmailMessage): Promise<boolean> {
    return (await this.sendDetailed(message)).ok;
  }

  /**
   * Sends an email without throwing and reports the failure reason so callers
   * (such as the notification outbox) can persist it for retries.
   */
  async sendDetailed(message: EmailMessage): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.transport.send(message);
      return { ok: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`Email delivery failed: ${reason}`);
      return { ok: false, error: reason };
    }
  }
}
