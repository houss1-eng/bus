-- AlterTable
ALTER TABLE "Route" ADD COLUMN     "flexible" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickupAddress" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickupLat" DOUBLE PRECISION,
ADD COLUMN     "pickupLng" DOUBLE PRECISION;

