import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AppConfig } from '../config/configuration.js';
import type { EmailMessage, EmailTransport } from './mail.types.js';

export class ResendEmailTransport implements EmailTransport {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });
    if (!response.ok) {
      throw new Error(`Resend API request failed with status ${response.status}.`);
    }
  }
}

/**
 * Development transport: writes each message to a local JSON file so links can be
 * opened without an email provider. Files contain tokens, so the folder is gitignored.
 */
export class DevFileEmailTransport implements EmailTransport {
  constructor(private readonly outboxDir: string) {}

  async send(message: EmailMessage): Promise<void> {
    const directory = path.resolve(process.cwd(), this.outboxDir);
    await mkdir(directory, { recursive: true });
    const filePath = path.join(directory, `${Date.now()}-${randomUUID()}.json`);
    const content = JSON.stringify(
      {
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    );
    await writeFile(filePath, content, { encoding: 'utf8', mode: 0o600 });
  }
}

export class UnconfiguredEmailTransport implements EmailTransport {
  async send(_message: EmailMessage): Promise<void> {
    throw new Error('Email transport is not configured. Set RESEND_API_KEY and MAIL_FROM.');
  }
}

export function createEmailTransport(config: AppConfig): EmailTransport {
  if (config.mail.resendApiKey && config.mail.from) {
    return new ResendEmailTransport(config.mail.resendApiKey, config.mail.from);
  }
  if (config.nodeEnv !== 'production') {
    return new DevFileEmailTransport(config.mail.devOutboxDir);
  }
  return new UnconfiguredEmailTransport();
}
