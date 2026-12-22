-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "rejected_at" TIMESTAMPTZ(3),
ADD COLUMN     "rejected_reason" VARCHAR(500);
