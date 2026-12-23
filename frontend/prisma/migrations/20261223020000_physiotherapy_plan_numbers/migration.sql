-- Treatment plan frequency (sessions/week) and duration (weeks) are real
-- numbers, not free text. Existing numeric text is converted, other text is
-- reduced to its digits.

ALTER TABLE "physiotherapy_plan"
  ALTER COLUMN "frequency" TYPE INTEGER USING (NULLIF(regexp_replace("frequency", '\D', '', 'g'), '')::integer),
  ALTER COLUMN "duration" TYPE INTEGER USING (NULLIF(regexp_replace("duration", '\D', '', 'g'), '')::integer);
