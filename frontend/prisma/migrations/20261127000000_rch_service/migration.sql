-- Reproductive and Child Health (RCH) service / Maternal and Child Health
-- (MCH) Clinic: patient requests, the staff-maintained RCH4 antenatal record
-- (sections A–I) and ANC visit attendance rows.

CREATE TABLE "rch_request" (
    "id" SERIAL NOT NULL,
    "patient_id" INTEGER NOT NULL,
    "doctor_id" INTEGER,
    "preferred_clinic" TEXT,
    "preferred_date" DATE,
    "phone" VARCHAR(32),
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "accepted_by_name" TEXT,
    "accepted_by_role" TEXT,
    "accepted_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rch_request_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "rch_record" (
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "anc_number" TEXT,
    "full_name" TEXT,
    "date_of_birth" DATE,
    "age" INTEGER,
    "phone" VARCHAR(32),
    "region" TEXT,
    "district" TEXT,
    "ward" TEXT,
    "village" TEXT,
    "education" TEXT,
    "occupation" TEXT,
    "marital_status" TEXT,
    "partner_name" TEXT,
    "partner_phone" VARCHAR(32),
    "clinic_facility" TEXT,
    "gravida" INTEGER,
    "para" INTEGER,
    "abortions" INTEGER,
    "living_children" INTEGER,
    "stillbirth_history" TEXT,
    "previous_c_section" TEXT,
    "previous_complications" TEXT,
    "last_delivery_date" DATE,
    "lmp" DATE,
    "edd" DATE,
    "pregnancy_confirmation" TEXT,
    "gestational_age_weeks" INTEGER,
    "trimester" TEXT,
    "pregnancy_type" TEXT,
    "ultrasound" TEXT,
    "fetal_heartbeat" TEXT,
    "fetal_movement" TEXT,
    "fundal_height" TEXT,
    "blood_pressure" TEXT,
    "weight_kg" DOUBLE PRECISION,
    "height_cm" DOUBLE PRECISION,
    "bmi" DOUBLE PRECISION,
    "temperature" DOUBLE PRECISION,
    "haemoglobin" DOUBLE PRECISION,
    "urine_exam" TEXT,
    "oedema" TEXT,
    "abdominal_exam" TEXT,
    "hiv" TEXT,
    "syphilis" TEXT,
    "hepatitis_b" TEXT,
    "blood_group" TEXT,
    "rhesus_factor" TEXT,
    "lab_haemoglobin" DOUBLE PRECISION,
    "malaria_rdt" TEXT,
    "urinalysis" TEXT,
    "blood_glucose" DOUBLE PRECISION,
    "lab_ultrasound" TEXT,
    "iron_supplements" TEXT,
    "folic_acid" TEXT,
    "iptp_sp" TEXT,
    "tt_vaccination" TEXT,
    "llin" TEXT,
    "calcium" TEXT,
    "other_medication" TEXT,
    "preferred_delivery_facility" TEXT,
    "planned_transport" TEXT,
    "emergency_contact" TEXT,
    "accompanying_person" TEXT,
    "essential_delivery_supplies" TEXT,
    "referral_facility" TEXT,
    "danger_vaginal_bleeding" BOOLEAN NOT NULL DEFAULT false,
    "danger_headache_vision" BOOLEAN NOT NULL DEFAULT false,
    "danger_convulsions" BOOLEAN NOT NULL DEFAULT false,
    "danger_abdominal_pain" BOOLEAN NOT NULL DEFAULT false,
    "danger_fever" BOOLEAN NOT NULL DEFAULT false,
    "danger_breathing" BOOLEAN NOT NULL DEFAULT false,
    "danger_fetal_movement" BOOLEAN NOT NULL DEFAULT false,
    "danger_fluid_leak" BOOLEAN NOT NULL DEFAULT false,
    "health_education_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rch_record_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "rch_visit" (
    "id" SERIAL NOT NULL,
    "record_id" INTEGER NOT NULL,
    "visit_number" INTEGER NOT NULL,
    "visit_date" DATE,
    "gestational_age_weeks" INTEGER,
    "weight_kg" DOUBLE PRECISION,
    "blood_pressure" TEXT,
    "fundal_height" TEXT,
    "fetal_heartbeat" TEXT,
    "lab_results" TEXT,
    "medication_given" TEXT,
    "clinical_observations" TEXT,
    "healthcare_worker_name" TEXT,
    "healthcare_worker_signature" TEXT,
    "next_appointment_date" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rch_visit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rch_request_status_created_at_idx" ON "rch_request"("status", "created_at");
CREATE INDEX "rch_request_patient_id_idx" ON "rch_request"("patient_id");
CREATE INDEX "rch_request_doctor_id_idx" ON "rch_request"("doctor_id");
CREATE UNIQUE INDEX "rch_record_request_id_key" ON "rch_record"("request_id");
CREATE UNIQUE INDEX "rch_visit_record_id_visit_number_key" ON "rch_visit"("record_id", "visit_number");
CREATE INDEX "rch_visit_record_id_idx" ON "rch_visit"("record_id");

ALTER TABLE "rch_request" ADD CONSTRAINT "rch_request_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rch_request" ADD CONSTRAINT "rch_request_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctors_doctor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "rch_record" ADD CONSTRAINT "rch_record_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "rch_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rch_visit" ADD CONSTRAINT "rch_visit_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "rch_record"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: patients can only read their own request and, once it
-- has been accepted, the linked RCH4 record and visits. Doctors, coordinators,
-- admins and trusted system work can access all RCH rows; only staff may write
-- the clinical record and visits.
ALTER TABLE public.rch_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rch_request FORCE ROW LEVEL SECURITY;
CREATE POLICY rch_request_access ON public.rch_request FOR ALL
  USING (public.app_is_privileged() OR public.app_role() = 'doctor' OR patient_id = public.app_user_id())
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor' OR patient_id = public.app_user_id());

ALTER TABLE public.rch_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rch_record FORCE ROW LEVEL SECURITY;
CREATE POLICY rch_record_access ON public.rch_record FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.rch_request r
      WHERE r.id = request_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');

ALTER TABLE public.rch_visit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rch_visit FORCE ROW LEVEL SECURITY;
CREATE POLICY rch_visit_access ON public.rch_visit FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.rch_record rec
      JOIN public.rch_request r ON r.id = rec.request_id
      WHERE rec.id = record_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');
