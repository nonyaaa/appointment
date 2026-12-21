import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { NotificationOutboxService } from './notification-outbox.service.js';
import { EmailNotificationChannel, SmsNotificationChannel, WhatsAppNotificationChannel } from './channels/notification-channel.js';

@Module({
  imports: [MailModule],
  providers: [
    NotificationOutboxService,
    EmailNotificationChannel,
    SmsNotificationChannel,
    WhatsAppNotificationChannel,
    {
      provide: 'NOTIFICATION_CHANNELS',
      useFactory: (email: EmailNotificationChannel, sms: SmsNotificationChannel, whatsapp: WhatsAppNotificationChannel) => [email, sms, whatsapp],
      inject: [EmailNotificationChannel, SmsNotificationChannel, WhatsAppNotificationChannel],
    },
  ],
  exports: [NotificationOutboxService],
})
export class NotificationsModule {}
