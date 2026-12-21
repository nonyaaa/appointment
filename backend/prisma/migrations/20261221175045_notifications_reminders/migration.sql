-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'SMS', 'WHATSAPP');

-- AlterEnum
ALTER TYPE "NotificationEventType" ADD VALUE 'APPOINTMENT_REMINDER';

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "appointment_reminder_minutes" INTEGER NOT NULL DEFAULT 1440,
ADD COLUMN     "email_notifications_enabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "notification_outbox" ADD COLUMN     "channel" "NotificationChannel" NOT NULL DEFAULT 'EMAIL',
ADD COLUMN     "recipient_phone" VARCHAR(32),
ALTER COLUMN "recipient_email" DROP NOT NULL;
