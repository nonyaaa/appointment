import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { NotificationOutboxService } from './notification-outbox.service.js';

@Module({
  imports: [MailModule],
  providers: [NotificationOutboxService],
  exports: [NotificationOutboxService],
})
export class NotificationsModule {}
