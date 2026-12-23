-- Physiotherapy Clinic performance: composite indexes for the queries the
-- service runs (one child's records in date order, plans/equipment by status,
-- a patient's requests by date). The single-column child_id indexes are
-- replaced because the composite ones already start with child_id.

DROP INDEX IF EXISTS "physiotherapy_request_patient_id_idx";
DROP INDEX IF EXISTS "physiotherapy_plan_child_id_idx";
DROP INDEX IF EXISTS "physiotherapy_session_child_id_idx";
DROP INDEX IF EXISTS "physiotherapy_progress_child_id_idx";
DROP INDEX IF EXISTS "physiotherapy_equipment_child_id_idx";
DROP INDEX IF EXISTS "physiotherapy_appointment_child_id_idx";

CREATE INDEX "physiotherapy_request_patient_id_created_at_idx" ON "physiotherapy_request"("patient_id", "created_at");
CREATE INDEX "physiotherapy_plan_child_id_status_idx" ON "physiotherapy_plan"("child_id", "status");
CREATE INDEX "physiotherapy_session_child_id_session_date_idx" ON "physiotherapy_session"("child_id", "session_date");
CREATE INDEX "physiotherapy_progress_child_id_assessment_date_idx" ON "physiotherapy_progress"("child_id", "assessment_date");
CREATE INDEX "physiotherapy_equipment_child_id_status_idx" ON "physiotherapy_equipment"("child_id", "status");
CREATE INDEX "physiotherapy_appointment_child_id_appointment_date_idx" ON "physiotherapy_appointment"("child_id", "appointment_date");
