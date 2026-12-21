-- CreateEnum
CREATE TYPE "QueueTicketStatus" AS ENUM ('WAITING', 'CALLED', 'SERVING', 'COMPLETED', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "QueueTicketHistoryEvent" AS ENUM ('CREATED', 'CALLED', 'STARTED', 'COMPLETED', 'SKIPPED', 'REOPENED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "QueueActorType" AS ENUM ('BUSINESS_MEMBER', 'STAFF', 'CUSTOMER', 'GUEST', 'SYSTEM');

-- CreateTable
CREATE TABLE "queue_tickets" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "service_id" UUID,
    "staff_id" UUID,
    "ticket_number" INTEGER NOT NULL,
    "customer_name" VARCHAR(120),
    "customer_email" VARCHAR(320),
    "customer_phone" VARCHAR(32),
    "status" "QueueTicketStatus" NOT NULL DEFAULT 'WAITING',
    "notes" VARCHAR(500),
    "estimated_wait_minutes" INTEGER,
    "management_token_hash" VARCHAR(64),
    "management_token_expires_at" TIMESTAMPTZ(3),
    "called_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "skipped_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancellation_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "queue_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "queue_ticket_history" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "queue_ticket_id" UUID NOT NULL,
    "event" "QueueTicketHistoryEvent" NOT NULL,
    "from_status" "QueueTicketStatus",
    "to_status" "QueueTicketStatus" NOT NULL,
    "actor_type" "QueueActorType" NOT NULL,
    "actor_user_id" UUID,
    "actor_staff_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "queue_ticket_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "queue_tickets_management_token_hash_key" ON "queue_tickets"("management_token_hash");

-- CreateIndex
CREATE INDEX "queue_tickets_business_id_branch_id_status_idx" ON "queue_tickets"("business_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "queue_tickets_business_id_branch_id_created_at_idx" ON "queue_tickets"("business_id", "branch_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "queue_tickets_business_id_id_key" ON "queue_tickets"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "queue_tickets_business_id_branch_id_ticket_number_key" ON "queue_tickets"("business_id", "branch_id", "ticket_number");

-- CreateIndex
CREATE INDEX "queue_ticket_history_business_id_queue_ticket_id_created_at_idx" ON "queue_ticket_history"("business_id", "queue_ticket_id", "created_at");

-- AddForeignKey
ALTER TABLE "queue_tickets" ADD CONSTRAINT "queue_tickets_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_tickets" ADD CONSTRAINT "queue_tickets_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_tickets" ADD CONSTRAINT "queue_tickets_business_id_service_id_fkey" FOREIGN KEY ("business_id", "service_id") REFERENCES "services"("business_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_tickets" ADD CONSTRAINT "queue_tickets_business_id_staff_id_fkey" FOREIGN KEY ("business_id", "staff_id") REFERENCES "staff_profiles"("business_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_ticket_history" ADD CONSTRAINT "queue_ticket_history_business_id_queue_ticket_id_fkey" FOREIGN KEY ("business_id", "queue_ticket_id") REFERENCES "queue_tickets"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
