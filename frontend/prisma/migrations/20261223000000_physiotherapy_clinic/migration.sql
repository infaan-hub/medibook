-- Physiotherapy Clinic (children): clinic requests, the child's registration
-- and assessment record, treatment plans, sessions, progress reviews,
-- equipment and appointments.
--
-- The child is an existing patient account (accounts_user); the clinic record
-- references it and never creates a duplicate patient.

CREATE TABLE "physiotherapy_request" (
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

    CONSTRAINT "physiotherapy_request_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "physiotherapy_child" (
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "patient_ref" TEXT,
    "full_name" TEXT,
    "date_of_birth" DATE,
    "age" INTEGER,
    "sex" TEXT,
    "weight_kg" DOUBLE PRECISION,
    "height_cm" DOUBLE PRECISION,
    "parent_name" TEXT,
    "guardian_phone" VARCHAR(32),
    "address" TEXT,
    "referral_source" TEXT,
    "referral_date" DATE,
    "medical_history" TEXT,
    "diagnosis" TEXT,
    "chief_complaint" TEXT,
    "history_present_illness" TEXT,
    "birth_history" TEXT,
    "developmental_history" TEXT,
    "muscle_tone" TEXT,
    "muscle_strength" TEXT,
    "joint_movement" TEXT,
    "balance" TEXT,
    "coordination" TEXT,
    "posture" TEXT,
    "walking_pattern" TEXT,
    "pain_score" INTEGER,
    "functional_ability" TEXT,
    "clinical_findings" TEXT,
    "healthcare_worker_name" TEXT,
    "professional_registration_number" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physiotherapy_child_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "physiotherapy_plan" (
    "id" SERIAL NOT NULL,
    "child_id" INTEGER NOT NULL,
    "plan_number" TEXT,
    "clinical_diagnosis" TEXT,
    "objectives" TEXT,
    "method" TEXT,
    "frequency" TEXT,
    "duration" TEXT,
    "start_date" DATE,
    "review_date" DATE,
    "physiotherapist" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physiotherapy_plan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "physiotherapy_session" (
    "id" SERIAL NOT NULL,
    "child_id" INTEGER NOT NULL,
    "plan_id" INTEGER,
    "session_number" INTEGER,
    "session_date" DATE,
    "treatment_performed" TEXT,
    "duration_minutes" INTEGER,
    "child_response" TEXT,
    "pain_before" INTEGER,
    "pain_after" INTEGER,
    "therapist_notes" TEXT,
    "next_appointment" DATE,
    "attendance" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physiotherapy_session_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "physiotherapy_progress" (
    "id" SERIAL NOT NULL,
    "child_id" INTEGER NOT NULL,
    "assessment_date" DATE,
    "previous_condition" TEXT,
    "current_condition" TEXT,
    "motor_development" TEXT,
    "muscle_strength" TEXT,
    "mobility" TEXT,
    "functional_improvement" TEXT,
    "goal_achievement" TEXT,
    "therapist_comments" TEXT,
    "next_review" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physiotherapy_progress_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "physiotherapy_equipment" (
    "id" SERIAL NOT NULL,
    "child_id" INTEGER NOT NULL,
    "equipment_name" TEXT,
    "equipment_type" TEXT,
    "prescription_date" DATE,
    "assigned_professional" TEXT,
    "usage_instructions" TEXT,
    "review_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physiotherapy_equipment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "physiotherapy_appointment" (
    "id" SERIAL NOT NULL,
    "child_id" INTEGER NOT NULL,
    "appointment_date" DATE,
    "appointment_time" VARCHAR(8),
    "appointment_type" TEXT,
    "assigned_therapist" TEXT,
    "referral_department" TEXT,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "referral_notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physiotherapy_appointment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "physiotherapy_request_status_created_at_idx" ON "physiotherapy_request"("status", "created_at");
CREATE INDEX "physiotherapy_request_patient_id_idx" ON "physiotherapy_request"("patient_id");
CREATE INDEX "physiotherapy_request_doctor_id_idx" ON "physiotherapy_request"("doctor_id");
CREATE UNIQUE INDEX "physiotherapy_child_request_id_key" ON "physiotherapy_child"("request_id");
CREATE INDEX "physiotherapy_plan_child_id_idx" ON "physiotherapy_plan"("child_id");
CREATE INDEX "physiotherapy_session_child_id_idx" ON "physiotherapy_session"("child_id");
CREATE INDEX "physiotherapy_session_plan_id_idx" ON "physiotherapy_session"("plan_id");
CREATE INDEX "physiotherapy_progress_child_id_idx" ON "physiotherapy_progress"("child_id");
CREATE INDEX "physiotherapy_equipment_child_id_idx" ON "physiotherapy_equipment"("child_id");
CREATE INDEX "physiotherapy_appointment_child_id_idx" ON "physiotherapy_appointment"("child_id");

ALTER TABLE "physiotherapy_request" ADD CONSTRAINT "physiotherapy_request_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_request" ADD CONSTRAINT "physiotherapy_request_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctors_doctor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_child" ADD CONSTRAINT "physiotherapy_child_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "physiotherapy_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_plan" ADD CONSTRAINT "physiotherapy_plan_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "physiotherapy_child"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_session" ADD CONSTRAINT "physiotherapy_session_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "physiotherapy_child"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_session" ADD CONSTRAINT "physiotherapy_session_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "physiotherapy_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_progress" ADD CONSTRAINT "physiotherapy_progress_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "physiotherapy_child"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_equipment" ADD CONSTRAINT "physiotherapy_equipment_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "physiotherapy_child"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "physiotherapy_appointment" ADD CONSTRAINT "physiotherapy_appointment_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "physiotherapy_child"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: patients can only read their own clinic request and,
-- once it has been accepted, the linked child record and its sub-records.
-- Doctors, coordinators, admins and trusted system work can access all rows;
-- only staff may write the clinical record.
ALTER TABLE public.physiotherapy_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physiotherapy_request FORCE ROW LEVEL SECURITY;
CREATE POLICY physiotherapy_request_access ON public.physiotherapy_request FOR ALL
  USING (public.app_is_privileged() OR public.app_role() = 'doctor' OR patient_id = public.app_user_id())
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor' OR patient_id = public.app_user_id());

ALTER TABLE public.physiotherapy_child ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physiotherapy_child FORCE ROW LEVEL SECURITY;
CREATE POLICY physiotherapy_child_access ON public.physiotherapy_child FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.physiotherapy_request r
      WHERE r.id = request_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');

ALTER TABLE public.physiotherapy_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physiotherapy_plan FORCE ROW LEVEL SECURITY;
CREATE POLICY physiotherapy_plan_access ON public.physiotherapy_plan FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.physiotherapy_child c
      JOIN public.physiotherapy_request r ON r.id = c.request_id
      WHERE c.id = child_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');

ALTER TABLE public.physiotherapy_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physiotherapy_session FORCE ROW LEVEL SECURITY;
CREATE POLICY physiotherapy_session_access ON public.physiotherapy_session FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.physiotherapy_child c
      JOIN public.physiotherapy_request r ON r.id = c.request_id
      WHERE c.id = child_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');

ALTER TABLE public.physiotherapy_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physiotherapy_progress FORCE ROW LEVEL SECURITY;
CREATE POLICY physiotherapy_progress_access ON public.physiotherapy_progress FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.physiotherapy_child c
      JOIN public.physiotherapy_request r ON r.id = c.request_id
      WHERE c.id = child_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');

ALTER TABLE public.physiotherapy_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physiotherapy_equipment FORCE ROW LEVEL SECURITY;
CREATE POLICY physiotherapy_equipment_access ON public.physiotherapy_equipment FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.physiotherapy_child c
      JOIN public.physiotherapy_request r ON r.id = c.request_id
      WHERE c.id = child_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');

ALTER TABLE public.physiotherapy_appointment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physiotherapy_appointment FORCE ROW LEVEL SECURITY;
CREATE POLICY physiotherapy_appointment_access ON public.physiotherapy_appointment FOR ALL
  USING (
    public.app_is_privileged() OR public.app_role() = 'doctor' OR EXISTS (
      SELECT 1 FROM public.physiotherapy_child c
      JOIN public.physiotherapy_request r ON r.id = c.request_id
      WHERE c.id = child_id
        AND r.patient_id = public.app_user_id()
        AND r.status IN ('accepted', 'completed')
    )
  )
  WITH CHECK (public.app_is_privileged() OR public.app_role() = 'doctor');
