-- AlterTable
ALTER TABLE "Route" ALTER COLUMN "startingPoint" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "startPoint" JSONB;

