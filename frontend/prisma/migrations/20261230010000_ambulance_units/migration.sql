-- CreateTable
CREATE TABLE "ambulance_unit" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "plate_number" VARCHAR(40) NOT NULL DEFAULT '',
    "driver_name" VARCHAR(120) NOT NULL DEFAULT '',
    "phone" VARCHAR(16) NOT NULL DEFAULT '',
    "unit_type" VARCHAR(30) NOT NULL DEFAULT 'basic',
    "base_name" VARCHAR(120) NOT NULL DEFAULT '',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ambulance_unit_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ambulance_request" ADD COLUMN "unit_id" INTEGER;

-- CreateIndex
CREATE INDEX "ambulance_unit_is_active_is_available_idx" ON "ambulance_unit"("is_active", "is_available");

-- CreateIndex
CREATE INDEX "ambulance_request_unit_id_idx" ON "ambulance_request"("unit_id");

-- AddForeignKey
ALTER TABLE "ambulance_request" ADD CONSTRAINT "ambulance_request_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "ambulance_unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
