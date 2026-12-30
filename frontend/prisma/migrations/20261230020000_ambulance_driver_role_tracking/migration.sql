-- AlterEnum
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'driver';

-- AlterTable
ALTER TABLE "ambulance_unit" ADD COLUMN "current_latitude" DOUBLE PRECISION,
ADD COLUMN "current_longitude" DOUBLE PRECISION,
ADD COLUMN "location_updated_at" TIMESTAMP(3),
ADD COLUMN "driver_user_id" INTEGER;

-- CreateIndex
CREATE INDEX "ambulance_unit_driver_user_id_idx" ON "ambulance_unit"("driver_user_id");

-- AddForeignKey
ALTER TABLE "ambulance_unit" ADD CONSTRAINT "ambulance_unit_driver_user_id_fkey" FOREIGN KEY ("driver_user_id") REFERENCES "accounts_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
