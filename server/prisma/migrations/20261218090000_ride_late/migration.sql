-- AlterTable
ALTER TABLE "RideNotice" ADD COLUMN     "lateAt" TIMESTAMP(3),
ADD COLUMN     "lateMinutes" INTEGER NOT NULL DEFAULT 0;

