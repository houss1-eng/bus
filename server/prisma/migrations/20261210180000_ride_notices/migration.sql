-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "stopOrder" JSONB;

-- CreateTable
CREATE TABLE "RideNotice" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "direction" "TripDirection" NOT NULL,
    "absent" BOOLEAN NOT NULL DEFAULT false,
    "reportedById" TEXT,
    "reportedAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RideNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RideNotice_date_direction_idx" ON "RideNotice"("date", "direction");

-- CreateIndex
CREATE UNIQUE INDEX "RideNotice_studentId_date_direction_key" ON "RideNotice"("studentId", "date", "direction");

-- AddForeignKey
ALTER TABLE "RideNotice" ADD CONSTRAINT "RideNotice_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RideNotice" ADD CONSTRAINT "RideNotice_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

