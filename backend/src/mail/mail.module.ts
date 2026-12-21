import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/configuration.js';
import { EMAIL_TRANSPORT, type EmailTransport } from './mail.types.js';
import { createEmailTransport } from './mail.transports.js';
import { MailService } from './mail.service.js';

@Module({
  providers: [
    {
      provide: EMAIL_TRANSPORT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): EmailTransport => createEmailTransport(config),
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
