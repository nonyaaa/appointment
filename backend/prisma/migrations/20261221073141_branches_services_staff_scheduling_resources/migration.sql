-- CreateEnum
CREATE TYPE "ResourceCapacityMode" AS ENUM ('EXCLUSIVE', 'SHARED_CAPACITY');

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "published_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "address" VARCHAR(255),
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Africa/Addis_Ababa',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_opening_hours" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "opens_at" VARCHAR(5) NOT NULL,
    "closes_at" VARCHAR(5) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branch_opening_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_holidays" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(120),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(2000),
    "duration_minutes" INTEGER NOT NULL,
    "pre_buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "post_buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "price_amount" INTEGER NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'ETB',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_branches" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_profiles" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "user_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(320),
    "phone" VARCHAR(32),
    "title" VARCHAR(120),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_branches" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_services" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_working_hours" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_working_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_breaks" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "name" VARCHAR(80),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_breaks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_time_off" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_time_off_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resources" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "capacity_mode" "ResourceCapacityMode" NOT NULL DEFAULT 'EXCLUSIVE',
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_service_branches" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_service_branches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "branches_business_id_is_active_idx" ON "branches"("business_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "branches_business_id_id_key" ON "branches"("business_id", "id");

-- CreateIndex
CREATE INDEX "branch_opening_hours_business_id_branch_id_day_of_week_idx" ON "branch_opening_hours"("business_id", "branch_id", "day_of_week");

-- CreateIndex
CREATE INDEX "branch_holidays_business_id_branch_id_date_idx" ON "branch_holidays"("business_id", "branch_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "branch_holidays_branch_id_date_key" ON "branch_holidays"("branch_id", "date");

-- CreateIndex
CREATE INDEX "services_business_id_is_active_idx" ON "services"("business_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "services_business_id_id_key" ON "services"("business_id", "id");

-- CreateIndex
CREATE INDEX "service_branches_business_id_branch_id_idx" ON "service_branches"("business_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_branches_business_id_service_id_branch_id_key" ON "service_branches"("business_id", "service_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_branches_service_id_branch_id_key" ON "service_branches"("service_id", "branch_id");

-- CreateIndex
CREATE INDEX "staff_profiles_business_id_is_active_idx" ON "staff_profiles"("business_id", "is_active");

-- CreateIndex
CREATE INDEX "staff_profiles_user_id_idx" ON "staff_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_business_id_id_key" ON "staff_profiles"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_business_id_user_id_key" ON "staff_profiles"("business_id", "user_id");

-- CreateIndex
CREATE INDEX "staff_branches_business_id_branch_id_idx" ON "staff_branches"("business_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_branches_business_id_staff_id_branch_id_key" ON "staff_branches"("business_id", "staff_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_branches_staff_id_branch_id_key" ON "staff_branches"("staff_id", "branch_id");

-- CreateIndex
CREATE INDEX "staff_services_business_id_service_id_idx" ON "staff_services"("business_id", "service_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_services_business_id_staff_id_service_id_key" ON "staff_services"("business_id", "staff_id", "service_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_services_staff_id_service_id_key" ON "staff_services"("staff_id", "service_id");

-- CreateIndex
CREATE INDEX "staff_working_hours_business_id_staff_id_branch_id_day_of_w_idx" ON "staff_working_hours"("business_id", "staff_id", "branch_id", "day_of_week");

-- CreateIndex
CREATE INDEX "staff_working_hours_business_id_branch_id_day_of_week_idx" ON "staff_working_hours"("business_id", "branch_id", "day_of_week");

-- CreateIndex
CREATE INDEX "staff_breaks_business_id_staff_id_branch_id_day_of_week_idx" ON "staff_breaks"("business_id", "staff_id", "branch_id", "day_of_week");

-- CreateIndex
CREATE INDEX "staff_time_off_business_id_staff_id_branch_id_starts_at_idx" ON "staff_time_off"("business_id", "staff_id", "branch_id", "starts_at");

-- CreateIndex
CREATE INDEX "resources_business_id_branch_id_is_active_idx" ON "resources"("business_id", "branch_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "resources_business_id_id_key" ON "resources"("business_id", "id");

-- CreateIndex
CREATE INDEX "resource_service_branches_business_id_service_id_branch_id_idx" ON "resource_service_branches"("business_id", "service_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "resource_service_branches_business_id_resource_id_service_i_key" ON "resource_service_branches"("business_id", "resource_id", "service_id", "branch_id");

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_opening_hours" ADD CONSTRAINT "branch_opening_hours_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_holidays" ADD CONSTRAINT "branch_holidays_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_branches" ADD CONSTRAINT "service_branches_business_id_service_id_fkey" FOREIGN KEY ("business_id", "service_id") REFERENCES "services"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_branches" ADD CONSTRAINT "service_branches_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_branches" ADD CONSTRAINT "staff_branches_business_id_staff_id_fkey" FOREIGN KEY ("business_id", "staff_id") REFERENCES "staff_profiles"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_branches" ADD CONSTRAINT "staff_branches_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_business_id_staff_id_fkey" FOREIGN KEY ("business_id", "staff_id") REFERENCES "staff_profiles"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_services" ADD CONSTRAINT "staff_services_business_id_service_id_fkey" FOREIGN KEY ("business_id", "service_id") REFERENCES "services"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_working_hours" ADD CONSTRAINT "staff_working_hours_business_id_staff_id_fkey" FOREIGN KEY ("business_id", "staff_id") REFERENCES "staff_profiles"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_working_hours" ADD CONSTRAINT "staff_working_hours_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_breaks" ADD CONSTRAINT "staff_breaks_business_id_staff_id_fkey" FOREIGN KEY ("business_id", "staff_id") REFERENCES "staff_profiles"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_breaks" ADD CONSTRAINT "staff_breaks_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_time_off" ADD CONSTRAINT "staff_time_off_business_id_staff_id_fkey" FOREIGN KEY ("business_id", "staff_id") REFERENCES "staff_profiles"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_time_off" ADD CONSTRAINT "staff_time_off_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_business_id_branch_id_fkey" FOREIGN KEY ("business_id", "branch_id") REFERENCES "branches"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_service_branches" ADD CONSTRAINT "resource_service_branches_business_id_resource_id_fkey" FOREIGN KEY ("business_id", "resource_id") REFERENCES "resources"("business_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_service_branches" ADD CONSTRAINT "resource_service_branches_business_id_service_id_branch_id_fkey" FOREIGN KEY ("business_id", "service_id", "branch_id") REFERENCES "service_branches"("business_id", "service_id", "branch_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Custom SQL constraints. Prisma cannot model CHECK constraints.

-- Branches: non-blank name and timezone.
ALTER TABLE "branches"
    ADD CONSTRAINT "branches_name_not_blank_check"
        CHECK (char_length(btrim("name")) > 0),
    ADD CONSTRAINT "branches_timezone_not_blank_check"
        CHECK (char_length(btrim("timezone")) > 0);

-- Branch opening hours: ISO weekday 1-7, HH:mm format, closing after opening.
ALTER TABLE "branch_opening_hours"
    ADD CONSTRAINT "branch_opening_hours_day_of_week_check"
        CHECK ("day_of_week" BETWEEN 1 AND 7),
    ADD CONSTRAINT "branch_opening_hours_time_format_check"
        CHECK (
            "opens_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
            AND "closes_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        ),
    ADD CONSTRAINT "branch_opening_hours_order_check"
        CHECK ("closes_at" > "opens_at");

-- Services: non-blank name, positive duration, bounded buffers and non-negative price.
ALTER TABLE "services"
    ADD CONSTRAINT "services_name_not_blank_check"
        CHECK (char_length(btrim("name")) > 0),
    ADD CONSTRAINT "services_duration_check"
        CHECK ("duration_minutes" BETWEEN 5 AND 1440),
    ADD CONSTRAINT "services_buffer_check"
        CHECK (
            "pre_buffer_minutes" BETWEEN 0 AND 1440
            AND "post_buffer_minutes" BETWEEN 0 AND 1440
        ),
    ADD CONSTRAINT "services_price_check"
        CHECK ("price_amount" >= 0),
    ADD CONSTRAINT "services_currency_check"
        CHECK ("currency" ~ '^[A-Z]{3}$');

-- Staff profiles: non-blank name and normalized optional email.
ALTER TABLE "staff_profiles"
    ADD CONSTRAINT "staff_profiles_name_not_blank_check"
        CHECK (char_length(btrim("name")) > 0),
    ADD CONSTRAINT "staff_profiles_email_normalized_check"
        CHECK ("email" IS NULL OR "email" = lower(btrim("email")));

-- Staff working hours and recurring breaks: ISO weekday 1-7, HH:mm, end after start.
ALTER TABLE "staff_working_hours"
    ADD CONSTRAINT "staff_working_hours_day_of_week_check"
        CHECK ("day_of_week" BETWEEN 1 AND 7),
    ADD CONSTRAINT "staff_working_hours_time_format_check"
        CHECK (
            "start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
            AND "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        ),
    ADD CONSTRAINT "staff_working_hours_order_check"
        CHECK ("end_time" > "start_time");

ALTER TABLE "staff_breaks"
    ADD CONSTRAINT "staff_breaks_day_of_week_check"
        CHECK ("day_of_week" BETWEEN 1 AND 7),
    ADD CONSTRAINT "staff_breaks_time_format_check"
        CHECK (
            "start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
            AND "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        ),
    ADD CONSTRAINT "staff_breaks_order_check"
        CHECK ("end_time" > "start_time");

-- Time off: UTC instants, end after start.
ALTER TABLE "staff_time_off"
    ADD CONSTRAINT "staff_time_off_order_check"
        CHECK ("ends_at" > "starts_at");

-- Resources: non-blank name/type, valid capacity. Exclusive resources hold one unit.
ALTER TABLE "resources"
    ADD CONSTRAINT "resources_name_not_blank_check"
        CHECK (char_length(btrim("name")) > 0),
    ADD CONSTRAINT "resources_type_not_blank_check"
        CHECK (char_length(btrim("type")) > 0),
    ADD CONSTRAINT "resources_capacity_check"
        CHECK ("capacity" BETWEEN 1 AND 1000),
    ADD CONSTRAINT "resources_exclusive_capacity_check"
        CHECK ("capacity_mode" <> 'EXCLUSIVE' OR "capacity" = 1);
