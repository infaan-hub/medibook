-- CreateEnum
CREATE TYPE "AmbulanceRequestStatus" AS ENUM ('requested', 'dispatched', 'en_route', 'arrived', 'transporting', 'completed', 'cancelled');

-- CreateTable
CREATE TABLE "ambulance_request" (
    "id" SERIAL NOT NULL,
    "emergency_type" VARCHAR(40) NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "patient_count" INTEGER NOT NULL DEFAULT 1,
    "contact_phone" VARCHAR(16) NOT NULL DEFAULT '',
    "pickup_latitude" DOUBLE PRECISION NOT NULL,
    "pickup_longitude" DOUBLE PRECISION NOT NULL,
    "pickup_address" TEXT NOT NULL DEFAULT '',
    "status" "AmbulanceRequestStatus" NOT NULL DEFAULT 'requested',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatched_at" TIMESTAMP(3),
    "arrived_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "cancelled_reason" TEXT NOT NULL DEFAULT '',
    "assigned_unit" VARCHAR(120) NOT NULL DEFAULT '',
    "assigned_phone" VARCHAR(16) NOT NULL DEFAULT '',
    "eta_minutes" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "patient_id" INTEGER NOT NULL,

    CONSTRAINT "ambulance_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ambulance_request_patient_id_idx" ON "ambulance_request"("patient_id");

-- CreateIndex
CREATE INDEX "ambulance_request_status_idx" ON "ambulance_request"("status");

-- CreateIndex
CREATE INDEX "ambulance_request_created_at_idx" ON "ambulance_request"("created_at");

-- AddForeignKey
ALTER TABLE "ambulance_request" ADD CONSTRAINT "ambulance_request_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
