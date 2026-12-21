-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "AppointmentHistoryEvent" AS ENUM ('CREATED', 'STATUS_CHANGED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "AppointmentActorType" AS ENUM ('CUSTOMER', 'GUEST', 'BUSINESS_MEMBER', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationEventType" AS ENUM ('APPOINTMENT_CONFIRMED', 'APPOINTMENT_CANCELLED', 'APPOINTMENT_RESCHEDULED');

-- CreateEnum
CREATE TYPE "NotificationOutboxStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "customer_user_id" UUID,
    "booking_reference" VARCHAR(32) NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'CONFIRMED',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "occupied_starts_at" TIMESTAMPTZ(3) NOT NULL,
    "occupied_ends_at" TIMESTAMPTZ(3) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "branch_name" VARCHAR(120) NOT NULL,
    "service_name" VARCHAR(120) NOT NULL,
    "staff_name" VARCHAR(120) NOT NULL,
    "service_duration_minutes" INTEGER NOT NULL,
    "pre_buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "post_buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "price_amount" INTEGER NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL,
    "customer_name" VARCHAR(120),
    "customer_email" VARCHAR(320),
    "customer_phone" VARCHAR(32),
    "customer_notes" VARCHAR(2000),
    "is_guest" BOOLEAN NOT NULL DEFAULT false,
    "management_token_hash" VARCHAR(64),
    "management_token_expires_at" TIMESTAMPTZ(3),
    "cancellation_reason" VARCHAR(500),
    "cancelled_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "no_show_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_resources" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "occupied_starts_at" TIMESTAMPTZ(3) NOT NULL,
    "occupied_ends_at" TIMESTAMPTZ(3) NOT NULL,
    "released_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_history" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "event" "AppointmentHistoryEvent" NOT NULL,
    "from_status" "AppointmentStatus",
    "to_status" "AppointmentStatus" NOT NULL,
    "actor_type" "AppointmentActorType" NOT NULL,
    "actor_user_id" UUID,
    "actor_staff_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointment_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_outbox" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "appointment_id" UUID,
    "eventType" "NotificationEventType" NOT NULL,
    "recipient_email" VARCHAR(320) NOT NULL,
    "recipient_name" VARCHAR(120),
    "subject" VARCHAR(255) NOT NULL,
    "body_text" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_idempotency_keys" (
    "id" UUID NOT NULL,
    "scope" VARCHAR(200) NOT NULL,
    "key" VARCHAR(200) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "response_status" INTEGER,
    "response_body" JSONB,
    "appointment_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "booking_idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appointments_booking_reference_key" ON "appointments"("booking_reference");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_management_token_hash_key" ON "appointments"("management_token_hash");

-- CreateIndex
CREATE INDEX "appointments_business_id_starts_at_idx" ON "appointments"("business_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_business_id_status_starts_at_idx" ON "appointments"("business_id", "status", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_business_id_branch_id_starts_at_idx" ON "appointments"("business_id", "branch_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_business_id_staff_id_starts_at_idx" ON "appointments"("business_id", "staff_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_business_id_service_id_starts_at_idx" ON "appointments"("business_id", "service_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_staff_id_occupied_starts_at_occupied_ends_at_idx" ON "appointments"("staff_id", "occupied_starts_at", "occupied_ends_at");

-- CreateIndex
CREATE INDEX "appointments_customer_user_id_starts_at_idx" ON "appointments"("customer_user_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_management_token_expires_at_idx" ON "appointments"("management_token_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_business_id_id_key" ON "appointments"("business_id", "id");

-- CreateIndex
CREATE INDEX "appointment_resources_business_id_appointment_id_idx" ON "appointment_resources"("business_id", "appointment_id");

-- CreateIndex
CREATE INDEX "appointment_resources_business_id_resource_id_released_at_idx" ON "appointment_resources"("business_id", "resource_id", "released_at");

-- CreateIndex
CREATE INDEX "appointment_resources_resource_id_occupied_starts_at_occupi_idx" ON "appointment_resources"("resource_id", "occupied_starts_at", "occupied_ends_at");

-- CreateIndex
CREATE INDEX "appointment_history_business_id_appointment_id_created_at_idx" ON "appointment_history"("business_id", "appointment_id", "created_at");

-- CreateIndex
CREATE INDEX "notification_outbox_business_id_appointment_id_idx" ON "notification_outbox"("business_id", "appointment_id");

-- CreateIndex
CREATE INDEX "notification_outbox_status_available_at_idx" ON "notification_outbox"("status", "available_at");

-- CreateIndex
CREATE INDEX "booking_idempotency_keys_expires_at_idx" ON "booking_idempotency_keys"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_idempotency_keys_scope_key_key" ON "booking_idempotency_keys"("scope", "key");

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_business_id_service_id_fkey" FOREIGN KEY ("business_id", "service_id") REFERENCES "services"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_business_id_staff_id_fkey" FOREIGN KEY ("business_id", "staff_id") REFERENCES "staff_profiles"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customer_user_id_fkey" FOREIGN KEY ("customer_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_resources" ADD CONSTRAINT "appointment_resources_business_id_appointment_id_fkey" FOREIGN KEY ("business_id", "appointment_id") REFERENCES "appointments"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_resources" ADD CONSTRAINT "appointment_resources_business_id_resource_id_fkey" FOREIGN KEY ("business_id", "resource_id") REFERENCES "resources"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_history" ADD CONSTRAINT "appointment_history_business_id_appointment_id_fkey" FOREIGN KEY ("business_id", "appointment_id") REFERENCES "appointments"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_history" ADD CONSTRAINT "appointment_history_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Custom SQL constraints and concurrency guards. Prisma cannot model CHECK,
-- partial unique indexes, exclusion constraints, or extensions.

-- Required by the GiST exclusion constraints below (equality on uuid columns).
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Appointments: structural checks and guest-token consistency.
ALTER TABLE "appointments"
    ADD CONSTRAINT "appointments_reference_not_blank_check"
        CHECK (char_length(btrim("booking_reference")) >= 8),
    ADD CONSTRAINT "appointments_time_order_check"
        CHECK ("ends_at" > "starts_at"),
    ADD CONSTRAINT "appointments_occupied_order_check"
        CHECK ("occupied_ends_at" > "occupied_starts_at"),
    ADD CONSTRAINT "appointments_occupied_covers_service_check"
        CHECK ("occupied_starts_at" <= "starts_at" AND "occupied_ends_at" >= "ends_at"),
    ADD CONSTRAINT "appointments_duration_check"
        CHECK ("service_duration_minutes" BETWEEN 5 AND 1440),
    ADD CONSTRAINT "appointments_buffer_check"
        CHECK (
            "pre_buffer_minutes" BETWEEN 0 AND 1440
            AND "post_buffer_minutes" BETWEEN 0 AND 1440
        ),
    ADD CONSTRAINT "appointments_price_check"
        CHECK ("price_amount" >= 0),
    ADD CONSTRAINT "appointments_currency_check"
        CHECK ("currency" ~ '^[A-Z]{3}$'),
    ADD CONSTRAINT "appointments_guest_token_check"
        CHECK (
            (
                "is_guest" = true
                AND "management_token_hash" IS NOT NULL
                AND "management_token_expires_at" IS NOT NULL
                AND "customer_user_id" IS NULL
            )
            OR (
                "is_guest" = false
                AND "management_token_hash" IS NULL
                AND "management_token_expires_at" IS NULL
            )
        ),
    ADD CONSTRAINT "appointments_management_token_hash_format_check"
        CHECK ("management_token_hash" IS NULL OR "management_token_hash" ~ '^[0-9a-f]{64}$');

-- Appointment resource allocations.
ALTER TABLE "appointment_resources"
    ADD CONSTRAINT "appointment_resources_occupied_order_check"
        CHECK ("occupied_ends_at" > "occupied_starts_at");

-- Notification outbox.
ALTER TABLE "notification_outbox"
    ADD CONSTRAINT "notification_outbox_recipient_not_blank_check"
        CHECK (char_length(btrim("recipient_email")) > 0),
    ADD CONSTRAINT "notification_outbox_attempts_check"
        CHECK ("attempts" >= 0);

-- Booking idempotency keys.
ALTER TABLE "booking_idempotency_keys"
    ADD CONSTRAINT "booking_idempotency_keys_key_not_blank_check"
        CHECK (char_length(btrim("key")) > 0),
    ADD CONSTRAINT "booking_idempotency_keys_scope_not_blank_check"
        CHECK (char_length(btrim("scope")) > 0);

-- One active resource allocation per appointment and resource.
CREATE UNIQUE INDEX "appointment_resources_active_appointment_resource_key"
    ON "appointment_resources" ("appointment_id", "resource_id")
    WHERE "released_at" IS NULL;

-- Database-enforced double-booking protection.
-- Active (CONFIRMED) appointments for the same staff member must not overlap in
-- their buffered occupied interval. Terminal statuses release the slot.
ALTER TABLE "appointments"
    ADD CONSTRAINT "appointments_staff_occupied_no_overlap"
        EXCLUDE USING gist (
            "staff_id" WITH =,
            tstzrange("occupied_starts_at", "occupied_ends_at", '[)') WITH &&
        )
        WHERE ("status" = 'CONFIRMED');

-- Unreleased exclusive-resource allocations must not overlap for one resource.
ALTER TABLE "appointment_resources"
    ADD CONSTRAINT "appointment_resources_resource_occupied_no_overlap"
        EXCLUDE USING gist (
            "resource_id" WITH =,
            tstzrange("occupied_starts_at", "occupied_ends_at", '[)') WITH &&
        )
        WHERE ("released_at" IS NULL);
