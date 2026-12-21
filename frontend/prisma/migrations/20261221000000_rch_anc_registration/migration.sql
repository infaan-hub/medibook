-- ANC-RCH4 registration: mother's residential address, physical examination
-- extras (pulse, MUAC, general findings), per-test laboratory statuses,
-- clinical assessment/plan and healthcare worker confirmation.
--
-- Laboratory statuses record whether a test was actually performed
-- (not_done | pending | done): an unperformed test must never read as negative.

ALTER TABLE "rch_record"
  ADD COLUMN "residential_address" TEXT,
  ADD COLUMN "pulse" INTEGER,
  ADD COLUMN "muac" DOUBLE PRECISION,
  ADD COLUMN "general_findings" TEXT,
  ADD COLUMN "haemoglobin_status" TEXT,
  ADD COLUMN "blood_group_status" TEXT,
  ADD COLUMN "hiv_status" TEXT,
  ADD COLUMN "syphilis_status" TEXT,
  ADD COLUMN "hepatitis_b_status" TEXT,
  ADD COLUMN "malaria_status" TEXT,
  ADD COLUMN "urine_status" TEXT,
  ADD COLUMN "blood_glucose_status" TEXT,
  ADD COLUMN "doctor_assessment" TEXT,
  ADD COLUMN "advice_health_education" TEXT,
  ADD COLUMN "referral_required" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "referral_details" TEXT,
  ADD COLUMN "next_anc_date" DATE,
  ADD COLUMN "healthcare_worker_name" TEXT,
  ADD COLUMN "professional_registration_number" TEXT,
  ADD COLUMN "clinical_notes" TEXT;
