-- Physiotherapy Clinic: mark when the child's one-time information was first
-- saved, so it moves to the Child information page and leaves the assessment
-- section.

ALTER TABLE "physiotherapy_child" ADD COLUMN "info_saved_at" TIMESTAMP(3);
