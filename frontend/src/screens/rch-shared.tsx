/**
 * Shared Reproductive and Child Health (RCH) UI — the read-only RCH4 record
 * view (sections A–I + ANC visits) and the staff editor (tabbed A–I form with
 * the section G ANC visit editor).
 *
 * Used by both the patient MCH Clinic screen (view only, after acceptance) and
 * the doctor / coordinator / admin RCH Service workspace.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Baby,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FlaskConical,
  Pill,
  Plus,
  Save,
  Stethoscope,
  Trash2,
} from "lucide-react";
import { apiPost } from "../api/client";
import { Button } from "../components/ui";
import { useSession, useToast } from "../state/app-context";

export type RchTranslate = (key: string, options?: Record<string, unknown>) => string;

/** RCH4 record sections A–I, in card order. */
export const RCH_RECORD_TABS = ["a", "b", "c", "d", "e", "f", "g", "h", "i"] as const;
export type RchRecordTab = (typeof RCH_RECORD_TABS)[number];

/**
 * The section list shown on the clinic record card: each entry has its own
 * page slug and icon and opens that section's form. Personal information is
 * edited from the mchdetail mother-information card instead, and the
 * obstetric history fields live in the initial antenatal record.
 */
export const RCH_RECORD_SECTIONS = [
  { slug: "initial", tab: null, labelKey: "rch.initialAntenatal", icon: ClipboardCheck },
  { slug: "pregnancy", tab: "c", labelKey: "rch.tabs.c", icon: Baby },
  { slug: "exam", tab: "d", labelKey: "rch.tabs.d", icon: Stethoscope },
  { slug: "labs", tab: "e", labelKey: "rch.tabs.e", icon: FlaskConical },
  { slug: "medi", tab: "f", labelKey: "rch.tabs.f", icon: Pill },
  { slug: "visits", tab: "g", labelKey: "rch.tabs.g", icon: CalendarClock },
  { slug: "plan", tab: "h", labelKey: "rch.tabs.h", icon: ClipboardList },
  { slug: "danger", tab: "i", labelKey: "rch.tabs.i", icon: AlertTriangle },
  { slug: "clinical", tab: null, labelKey: "rch.planTitle", icon: ClipboardList },
] as const;

export function rchSectionLabel(
  section: (typeof RCH_RECORD_SECTIONS)[number],
  t: RchTranslate
): string {
  return t(section.labelKey);
}

const STATUS_META: Record<string, { labelKey: string; tone: string }> = {
  pending: { labelKey: "rch.statusPending", tone: "pending" },
  accepted: { labelKey: "rch.statusAccepted", tone: "accepted" },
  completed: { labelKey: "rch.statusCompleted", tone: "completed" },
};

export function rchStatusMeta(status: string): { labelKey: string; tone: string } {
  return STATUS_META[status] ?? STATUS_META.pending;
}

export function rchStatusLabel(status: string, t: RchTranslate): string {
  return t(rchStatusMeta(status).labelKey);
}

/** `YYYY-MM-DD` slice of a date value, safe for `<input type="date">`. */
export function rchDay(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

/**
 * Gestational age in weeks on a given day, counted with real date arithmetic
 * from the Initial Antenatal record's LMP (or EDD when LMP is missing).
 */
export function rchGestationalWeeks(lmp: unknown, edd: unknown, onDate: unknown): string {
  const day = rchDay(onDate);
  if (!day) return "";
  const at = Date.parse(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(at)) return "";
  const lmpDay = rchDay(lmp);
  if (lmpDay) {
    const start = Date.parse(`${lmpDay}T00:00:00.000Z`);
    if (Number.isFinite(start)) {
      const days = Math.floor((at - start) / 86_400_000);
      if (days >= 0) return String(Math.floor(days / 7));
    }
  }
  const eddDay = rchDay(edd);
  if (eddDay) {
    const end = Date.parse(`${eddDay}T00:00:00.000Z`);
    if (Number.isFinite(end)) {
      const daysUntilEdd = Math.round((end - at) / 86_400_000);
      const weeks = Math.floor((280 - daysUntilEdd) / 7);
      if (weeks >= 0) return String(weeks);
    }
  }
  return "";
}

/** Yes/No answer plus its detail text, stored together in one RCH field. */
export interface YesNoValue {
  answer: "" | "yes" | "no";
  detail: string;
}

/** Split a stored Yes/No field ("Yes: ...", "No", legacy free text). */
export function parseYesNo(value: unknown): YesNoValue {
  const text = String(value ?? "").trim();
  if (!text) return { answer: "", detail: "" };
  const match = /^(yes|no)\b[:,\-–]?\s*(.*)$/i.exec(text);
  if (match) {
    return { answer: match[1].toLowerCase() as "yes" | "no", detail: match[2].trim() };
  }
  // Legacy records wrote "None" for a negative history.
  if (/^none$/i.test(text)) return { answer: "no", detail: "" };
  return { answer: "", detail: text };
}

/** Compose the Yes/No answer and its detail back into one stored value. */
export function composeYesNo(answer: "" | "yes" | "no", detail: string): string {
  const text = detail.trim();
  if (answer === "no") return "No";
  if (answer === "yes") return text ? `Yes: ${text}` : "Yes";
  return text;
}

/** `ANC 1` … `ANC 6+`, with `ANC 6+ (7)` for later visits. */
export function rchVisitLabel(number: number, t: RchTranslate): string {
  if (number <= 5) return t("rch.visitLabel", { number });
  if (number === 6) return t("rch.visitLabel6Plus");
  return t("rch.visitLabel6PlusN", { number });
}

/**
 * The record's first ANC visit (lowest visit number) is the registration /
 * initial visit: the Initial Antenatal record already holds its baseline
 * information, so only the next appointment date is recorded on it. Saving
 * that date closes both the first visit and the Initial Antenatal record.
 */
export function rchFirstVisitClosed(record: any): boolean {
  const visits = [...(record?.visits ?? [])].sort(
    (a: any, b: any) => a.visit_number - b.visit_number
  );
  return Boolean(visits[0]?.next_appointment_date);
}

/** Mother-information and MCH card summary fields. */
export const RCH_MOTHER_SUMMARY_KEYS = [
  "anc_number",
  "full_name",
  "date_of_birth",
  "age",
  "phone",
  "marital_status",
  "residential_address",
  "gravida",
  "para",
  "abortions",
  "living_children",
  "lmp",
  "pregnancy_confirmation",
  "edd",
  "gestational_age_weeks",
  "trimester",
  "pregnancy_type",
  "blood_pressure",
  "weight_kg",
  "height_cm",
  "temperature",
  "pulse",
  "muac",
  "general_findings",
  "clinic_facility",
];

/**
 * Personal mother-information fields shown on the mother card. The baseline
 * antenatal measurements live in the Initial Antenatal record section.
 */
export const RCH_MOTHER_CARD_KEYS = [
  "anc_number",
  "full_name",
  "date_of_birth",
  "age",
  "phone",
  "marital_status",
  "residential_address",
  "general_findings",
  "clinic_facility",
];

export const RCH_MOTHER_DATE_KEYS = new Set([
  "date_of_birth",
  "lmp",
  "edd",
  "last_delivery_date",
  "next_anc_date",
]);

export function rchText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

export function rchPatientName(request: any): string {
  const name = `${request?.patient?.first_name ?? ""} ${request?.patient?.last_name ?? ""}`.trim();
  return name || `Patient #${request?.patient_id ?? request?.id ?? ""}`;
}

export function rchDoctorName(request: any): string {
  const user = request?.doctor?.user;
  if (!user) return "";
  return `Dr. ${`${user.first_name ?? ""} ${user.last_name ?? ""}`.trim()}`.trim();
}

/* ----------------------------- field definitions -------------------------- */

interface FieldDef {
  key: string;
  kind?: "text" | "textarea" | "number" | "date" | "select" | "yesno";
  wide?: boolean;
  step?: string;
  /** For `yesno`: the detail input shown when Yes is chosen. */
  detailKind?: "text" | "number" | "textarea";
  /** For `yesno`: translation key of the detail input label. */
  detailLabelKey?: string;
}

const SECTION_FIELDS: Record<string, FieldDef[]> = {
  a: [
    { key: "anc_number" },
    { key: "full_name" },
    { key: "date_of_birth", kind: "date" },
    { key: "age", kind: "number", step: "1" },
    { key: "phone" },
    { key: "region" },
    { key: "district" },
    { key: "ward" },
    { key: "village" },
    { key: "residential_address", wide: true },
    { key: "education" },
    { key: "occupation" },
    { key: "marital_status" },
    { key: "partner_name" },
    { key: "partner_phone" },
    { key: "clinic_facility" },
  ],
  b: [
    { key: "gravida", kind: "number", step: "1" },
    { key: "para", kind: "number", step: "1" },
    { key: "abortions", kind: "number", step: "1" },
    { key: "living_children", kind: "number", step: "1" },
    {
      key: "stillbirth_history",
      kind: "yesno",
      wide: true,
      detailKind: "textarea",
      detailLabelKey: "rch.fields.stillbirth_history_detail",
    },
    {
      key: "previous_c_section",
      kind: "yesno",
      wide: true,
      detailKind: "number",
      detailLabelKey: "rch.fields.previous_c_section_count",
    },
    {
      key: "previous_complications",
      kind: "yesno",
      wide: true,
      detailKind: "textarea",
      detailLabelKey: "rch.fields.previous_complications_detail",
    },
    { key: "last_delivery_date", kind: "date" },
    { key: "lmp", kind: "date" },
    { key: "edd", kind: "date" },
  ],
  c: [
    { key: "pregnancy_confirmation" },
    { key: "gestational_age_weeks", kind: "number", step: "1" },
    { key: "trimester", kind: "select" },
    { key: "edd", kind: "date" },
    { key: "pregnancy_type", kind: "select" },
    { key: "ultrasound", kind: "textarea", wide: true },
    { key: "fetal_heartbeat" },
    { key: "fetal_movement" },
    { key: "fundal_height" },
  ],
  d: [
    { key: "blood_pressure" },
    { key: "weight_kg", kind: "number", step: "0.1" },
    { key: "height_cm", kind: "number", step: "0.1" },
    { key: "bmi", kind: "number", step: "0.1" },
    { key: "temperature", kind: "number", step: "0.1" },
    { key: "pulse", kind: "number", step: "1" },
    { key: "muac", kind: "number", step: "0.1" },
    { key: "haemoglobin", kind: "number", step: "0.1" },
    { key: "urine_exam", kind: "textarea", wide: true },
    { key: "oedema" },
    { key: "general_findings", kind: "textarea", wide: true },
    { key: "abdominal_exam", kind: "textarea", wide: true },
  ],
  e: [
    { key: "hiv" },
    { key: "hiv_status", kind: "select" },
    { key: "syphilis" },
    { key: "syphilis_status", kind: "select" },
    { key: "hepatitis_b" },
    { key: "hepatitis_b_status", kind: "select" },
    { key: "blood_group" },
    { key: "blood_group_status", kind: "select" },
    { key: "rhesus_factor" },
    { key: "lab_haemoglobin", kind: "number", step: "0.1" },
    { key: "haemoglobin_status", kind: "select" },
    { key: "malaria_rdt" },
    { key: "malaria_status", kind: "select" },
    { key: "urinalysis", kind: "textarea", wide: true },
    { key: "urine_status", kind: "select" },
    { key: "blood_glucose", kind: "number", step: "0.1" },
    { key: "blood_glucose_status", kind: "select" },
    { key: "lab_ultrasound", kind: "textarea", wide: true },
  ],
  f: [
    { key: "iron_supplements" },
    { key: "folic_acid" },
    { key: "iptp_sp" },
    { key: "tt_vaccination" },
    { key: "llin" },
    { key: "calcium" },
    { key: "other_medication", kind: "textarea", wide: true },
  ],
  h: [
    { key: "edd", kind: "date" },
    { key: "preferred_delivery_facility" },
    { key: "planned_transport" },
    { key: "emergency_contact" },
    { key: "accompanying_person" },
    { key: "essential_delivery_supplies", kind: "textarea", wide: true },
    { key: "referral_facility" },
  ],
};

/**
 * Pregnancy follow-up fields recorded at each visit. The baseline fields
 * (pregnancy confirmation, GA, trimester, EDD and pregnancy type) are filled
 * once in the Initial Antenatal record.
 */
const PREGNANCY_VISIT_FIELDS: FieldDef[] = [
  { key: "gestational_age_weeks", kind: "number", step: "1" },
  { key: "ultrasound", kind: "textarea", wide: true },
  { key: "fetal_heartbeat" },
  { key: "fetal_movement" },
  { key: "fundal_height" },
];

const DANGER_FIELDS: FieldDef[] = [
  { key: "danger_vaginal_bleeding" },
  { key: "danger_headache_vision" },
  { key: "danger_convulsions" },
  { key: "danger_abdominal_pain" },
  { key: "danger_fever" },
  { key: "danger_breathing" },
  { key: "danger_fetal_movement" },
  { key: "danger_fluid_leak" },
];

/** Initial antenatal record: baseline data captured at clinic registration. */
const INITIAL_ANTENATAL_FIELDS: FieldDef[] = [
  { key: "gravida", kind: "number", step: "1" },
  { key: "para", kind: "number", step: "1" },
  { key: "abortions", kind: "number", step: "1" },
  { key: "living_children", kind: "number", step: "1" },
  { key: "lmp", kind: "date" },
  { key: "pregnancy_confirmation" },
  { key: "edd", kind: "date" },
  { key: "gestational_age_weeks", kind: "number", step: "1" },
  { key: "trimester", kind: "select" },
  { key: "pregnancy_type", kind: "select" },
  { key: "last_delivery_date", kind: "date" },
  {
    key: "stillbirth_history",
    kind: "yesno",
    wide: true,
    detailKind: "textarea",
    detailLabelKey: "rch.fields.stillbirth_history_detail",
  },
  {
    key: "previous_c_section",
    kind: "yesno",
    wide: true,
    detailKind: "number",
    detailLabelKey: "rch.fields.previous_c_section_count",
  },
  {
    key: "previous_complications",
    kind: "yesno",
    wide: true,
    detailKind: "textarea",
    detailLabelKey: "rch.fields.previous_complications_detail",
  },
];

/**
 * The other RCH4 sections editable from the Initial Antenatal record. They
 * write to the same RCH record as their own section pages, so the values are
 * filled in both places. Fields already shown above (baseline pregnancy data,
 * EDD) are left out.
 */
const INITIAL_SECTION_FIELDS: Array<{ id: TabId; fields: FieldDef[] }> = [
  {
    id: "c",
    fields: [
      { key: "ultrasound", kind: "textarea", wide: true },
      { key: "fetal_heartbeat" },
      { key: "fetal_movement" },
      { key: "fundal_height" },
    ],
  },
  { id: "d", fields: SECTION_FIELDS.d },
  { id: "e", fields: SECTION_FIELDS.e },
  { id: "f", fields: SECTION_FIELDS.f },
  { id: "h", fields: SECTION_FIELDS.h.filter((field) => field.key !== "edd") },
];

const NOTES_FIELD: FieldDef = { key: "health_education_notes", kind: "textarea", wide: true };

/** Every field rendered by the Initial Antenatal record form. */
const INITIAL_FORM_FIELDS: FieldDef[] = [
  ...INITIAL_ANTENATAL_FIELDS,
  ...INITIAL_SECTION_FIELDS.flatMap((section) => section.fields),
  ...DANGER_FIELDS,
  NOTES_FIELD,
];

/** Every field saved by the Initial Antenatal record form. */
export const INITIAL_ANTENATAL_FORM_KEYS: string[] = INITIAL_FORM_FIELDS.map((field) => field.key);

/**
 * Fields shared by the Initial Antenatal record and each ANC visit record:
 * the other RCH4 section fields (C, D, E, F, H), danger signs and notes.
 */
const RECORD_SECTION_KEYS: string[] = [
  ...INITIAL_SECTION_FIELDS.flatMap((section) => section.fields.map((field) => field.key)),
  ...DANGER_FIELDS.map((field) => field.key),
  NOTES_FIELD.key,
];

const VISIT_FIELDS: FieldDef[] = [
  { key: "visit_date", kind: "date" },
  { key: "gestational_age_weeks", kind: "number", step: "1" },
  { key: "next_appointment_date", kind: "date" },
];

const VISIT_DATE_KEY = "visit_date";
const VISIT_GA_KEY = "gestational_age_weeks";

/** ANC 1 only records the next appointment date that closes the first visit. */
const FIRST_VISIT_FIELDS: FieldDef[] = [{ key: "next_appointment_date", kind: "date" }];

/** Section J: clinical assessment and plan. */
const CLINICAL_PLAN_FIELDS: FieldDef[] = [
  { key: "doctor_assessment", kind: "textarea", wide: true },
  { key: "advice_health_education", kind: "textarea", wide: true },
  { key: "next_anc_date", kind: "date" },
];
const REFERRAL_DETAILS_FIELD: FieldDef = { key: "referral_details", kind: "textarea", wide: true };

/** Section K: healthcare worker confirmation. */
const CLINICAL_WORKER_FIELDS: FieldDef[] = [
  { key: "healthcare_worker_name" },
  { key: "professional_registration_number" },
  { key: "clinical_notes", kind: "textarea", wide: true },
];

const LAB_STATUS_OPTIONS = [
  { value: "not_done", labelKey: "rch.options.labNotDone" },
  { value: "pending", labelKey: "rch.options.labPending" },
  { value: "done", labelKey: "rch.options.labDone" },
];

const LAB_STATUS_KEYS = [
  "haemoglobin_status",
  "blood_group_status",
  "hiv_status",
  "syphilis_status",
  "hepatitis_b_status",
  "malaria_status",
  "urine_status",
  "blood_glucose_status",
];

const SELECT_OPTIONS: Record<string, Array<{ value: string; labelKey: string }>> = {
  trimester: [
    { value: "first", labelKey: "rch.options.trimesterFirst" },
    { value: "second", labelKey: "rch.options.trimesterSecond" },
    { value: "third", labelKey: "rch.options.trimesterThird" },
  ],
  pregnancy_type: [
    { value: "singleton", labelKey: "rch.options.singleton" },
    { value: "multiple", labelKey: "rch.options.multiple" },
  ],
  ...Object.fromEntries(LAB_STATUS_KEYS.map((key) => [key, LAB_STATUS_OPTIONS])),
};

const ENUM_LABEL_KEYS: Record<string, string> = {
  "trimester:first": "rch.options.trimesterFirst",
  "trimester:second": "rch.options.trimesterSecond",
  "trimester:third": "rch.options.trimesterThird",
  "pregnancy_type:singleton": "rch.options.singleton",
  "pregnancy_type:multiple": "rch.options.multiple",
  ...Object.fromEntries(
    LAB_STATUS_KEYS.flatMap((key) => LAB_STATUS_OPTIONS.map((option) => [`${key}:${option.value}`, option.labelKey]))
  ),
};

const TAB_IDS = RCH_RECORD_TABS;
type TabId = RchRecordTab;

const RECORD_KEYS: string[] = [
  ...TAB_IDS.filter((id) => id !== "g" && id !== "i").flatMap((id) => SECTION_FIELDS[id].map((field) => field.key)),
  ...DANGER_FIELDS.map((field) => field.key),
  NOTES_FIELD.key,
];

const DANGER_KEYS = new Set(DANGER_FIELDS.map((field) => field.key));

/* --------------------------------- helpers -------------------------------- */

function displayValue(field: FieldDef, value: unknown, t: RchTranslate): string {
  if (value === null || value === undefined) return t("rch.notRecorded");
  const text = String(value).trim();
  if (!text) return t("rch.notRecorded");
  const enumKey = ENUM_LABEL_KEYS[`${field.key}:${text}`];
  if (enumKey) return t(enumKey);
  if (field.kind === "date") return rchDay(value) || text;
  return text;
}

function initialRecordForm(record: any): Record<string, string | boolean> {
  const form: Record<string, string | boolean> = {};
  for (const key of RECORD_KEYS) {
    const value = record?.[key];
    if (DANGER_KEYS.has(key)) form[key] = Boolean(value);
    else if (value === null || value === undefined) form[key] = "";
    else form[key] = String(value);
  }
  return form;
}

/** A blank form: every record key is empty (false for the danger booleans). */
function blankRecordForm(): Record<string, string | boolean> {
  const form: Record<string, string | boolean> = {};
  for (const key of RECORD_KEYS) {
    form[key] = DANGER_KEYS.has(key) ? false : "";
  }
  return form;
}

function initialAntenatalForm(record: any): Record<string, string | boolean> {
  const form: Record<string, string | boolean> = {};
  for (const field of INITIAL_FORM_FIELDS) {
    const value = record?.[field.key];
    if (DANGER_KEYS.has(field.key)) form[field.key] = Boolean(value);
    else if (value === null || value === undefined) form[field.key] = "";
    else if (field.kind === "date") form[field.key] = rchDay(value);
    else form[field.key] = String(value);
  }
  return form;
}

function initialVisitForm(visit?: any, fields: FieldDef[] = VISIT_FIELDS): Record<string, string> {
  const form: Record<string, string> = {};
  for (const field of fields) {
    const key = field.key;
    const value = visit?.[key];
    if (value === null || value === undefined) form[key] = "";
    else if (key.endsWith("_date")) form[key] = rchDay(value);
    else form[key] = String(value);
  }
  return form;
}

function FieldGrid({ fields, data }: { fields: FieldDef[]; data: any }) {
  const { t } = useTranslation();
  return (
    <div className="rch-grid">
      {fields.map((field) => (
        <div key={field.key} className={field.wide ? "rch-field--wide" : undefined}>
          <small>{t(`rch.fields.${field.key}`)}</small>
          <strong>{displayValue(field, data?.[field.key], t)}</strong>
        </div>
      ))}
    </div>
  );
}

function SectionHead({ letter, title }: { letter: string; title: string }) {
  return (
    <div className="rch-section__head">
      <span className="rch-section__letter">{letter}</span>
      <h3>{title}</h3>
    </div>
  );
}

/* ------------------------------- read-only view --------------------------- */

export function RchRecordView({ record }: { record: any }) {
  const { t } = useTranslation();
  if (!record) return null;
  const visits = [...(record.visits ?? [])].sort((a: any, b: any) => a.visit_number - b.visit_number);
  const dangerActive = DANGER_FIELDS.some((field) => Boolean(record[field.key]));

  return (
    <div className="rch-record-view">
      {(["a", "b", "c", "d", "e", "f"] as TabId[]).map((id) => (
        <section key={id} className="rch-section">
          <SectionHead letter={id.toUpperCase()} title={t(`rch.sections.${id}`)} />
          <FieldGrid fields={SECTION_FIELDS[id]} data={record} />
        </section>
      ))}

      <section className="rch-section">
        <SectionHead letter="G" title={t("rch.sections.g")} />
        {visits.length === 0 ? (
          <p className="rch-empty">{t("rch.noVisits")}</p>
        ) : (
          <div className="rch-visits">
            {visits.map((visit: any, index: number) => {
              const closed = Boolean(visit.next_appointment_date);
              return (
                <div key={visit.id} className="rch-visit-card">
                  <div className="rch-visit-card__head">
                    <div className="rch-visit-card__title">
                      <strong>{rchVisitLabel(visit.visit_number, t)}</strong>
                      {closed && <span className="rch-closed-badge">{t("rch.closed")}</span>}
                    </div>
                  </div>
                  <FieldGrid fields={index === 0 ? FIRST_VISIT_FIELDS : VISIT_FIELDS} data={visit} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {(["h"] as TabId[]).map((id) => (
        <section key={id} className="rch-section">
          <SectionHead letter={id.toUpperCase()} title={t(`rch.sections.${id}`)} />
          <FieldGrid fields={SECTION_FIELDS[id]} data={record} />
        </section>
      ))}

      <section className="rch-section">
        <SectionHead letter="I" title={t("rch.sections.i")} />
        <div className="rch-check-grid">
          {DANGER_FIELDS.map((field) => {
            const active = Boolean(record[field.key]);
            return (
              <div key={field.key} className={`rch-check rch-check--static${active ? " rch-check--yes" : ""}`}>
                <span>{t(`rch.fields.${field.key}`)}</span>
                <strong>{active ? t("rch.yes") : t("rch.no")}</strong>
              </div>
            );
          })}
        </div>
        {dangerActive && <p className="rch-danger-note">{t("rch.dangerSignsNote")}</p>}
        <div className="rch-grid" style={{ marginTop: 12 }}>
          <div className="rch-field--wide">
            <small>{t(`rch.fields.${NOTES_FIELD.key}`)}</small>
            <strong>{displayValue(NOTES_FIELD, record[NOTES_FIELD.key], t)}</strong>
          </div>
        </div>
      </section>
    </div>
  );
}

/* ---------------------------------- editor -------------------------------- */

/**
 * Yes/No answer with its detail input, stored in one RCH text field as
 * "Yes: <detail>", "Yes" or "No" (legacy free text is kept as the detail).
 */
export function YesNoEditor({
  id,
  label,
  value,
  onChange,
  detailKind = "text",
  detailLabel,
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (value: string) => void;
  detailKind?: "text" | "number" | "textarea";
  detailLabel: string;
}) {
  const { t } = useTranslation();
  const { answer, detail } = parseYesNo(value);
  // The detail is also shown for legacy text without a Yes/No answer, so no
  // saved information is hidden.
  const showDetail = answer === "yes" || (answer === "" && detail !== "");
  const detailId = `${id}-detail`;

  return (
    <div className="admin-field admin-field--wide rch-yesno">
      <span className="rch-yesno__label">{label}</span>
      <div className="rch-yesno__options" role="radiogroup" aria-label={label}>
        <label className="rch-yesno__option">
          <input
            type="radio"
            name={id}
            checked={answer === "yes"}
            onChange={() => onChange(composeYesNo("yes", detail))}
          />
          <span>{t("rch.yes")}</span>
        </label>
        <label className="rch-yesno__option">
          <input
            type="radio"
            name={id}
            checked={answer === "no"}
            onChange={() => onChange(composeYesNo("no", detail))}
          />
          <span>{t("rch.no")}</span>
        </label>
      </div>
      {showDetail &&
        (detailKind === "textarea" ? (
          <textarea
            id={detailId}
            aria-label={detailLabel}
            rows={2}
            value={detail}
            onChange={(e) => onChange(composeYesNo(answer, e.target.value))}
          />
        ) : (
          <input
            id={detailId}
            aria-label={detailLabel}
            type={detailKind === "number" ? "number" : "text"}
            inputMode={detailKind === "number" ? "numeric" : undefined}
            min={detailKind === "number" ? 0 : undefined}
            step={detailKind === "number" ? "1" : undefined}
            value={detail}
            onChange={(e) => onChange(composeYesNo(answer, e.target.value))}
          />
        ))}
    </div>
  );
}

function EditorField({
  field,
  value,
  onChange,
  idPrefix,
  placeholder,
  hint,
}: {
  field: FieldDef;
  value: string | boolean | undefined;
  onChange: (value: string) => void;
  idPrefix: string;
  placeholder?: string;
  hint?: string;
}) {
  const { t } = useTranslation();
  const id = `${idPrefix}-${field.key}`;
  const text = typeof value === "string" ? value : "";
  const className = `admin-field${field.wide ? " admin-field--wide" : ""}`;
  const kind = field.kind ?? "text";

  if (kind === "textarea") {
    return (
      <div className={className}>
        <label htmlFor={id}>{t(`rch.fields.${field.key}`)}</label>
        <textarea id={id} rows={3} value={text} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (kind === "select") {
    const options = SELECT_OPTIONS[field.key] ?? [];
    return (
      <div className={className}>
        <label htmlFor={id}>{t(`rch.fields.${field.key}`)}</label>
        <select id={id} value={text} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("rch.selectPlaceholder")}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {t(option.labelKey)}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (kind === "yesno") {
    return (
      <YesNoEditor
        id={id}
        label={t(`rch.fields.${field.key}`)}
        value={value}
        onChange={onChange}
        detailKind={field.detailKind}
        detailLabel={t(field.detailLabelKey ?? `rch.fields.${field.key}`)}
      />
    );
  }
  if (kind === "date") {
    return (
      <div className={className}>
        <label htmlFor={id}>{t(`rch.fields.${field.key}`)}</label>
        <input id={id} type="date" value={text} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (kind === "number") {
    return (
      <div className={className}>
        <label htmlFor={id}>{t(`rch.fields.${field.key}`)}</label>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={field.step ?? "any"}
          value={text}
          placeholder={placeholder}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {hint && (
          <small className="rch-hint" id={`${id}-hint`}>
            {hint}
          </small>
        )}
      </div>
    );
  }
  return (
    <div className={className}>
      <label htmlFor={id}>{t(`rch.fields.${field.key}`)}</label>
      <input id={id} type="text" value={text} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function RchRecordEditor({
  request,
  onChanged,
  onlyTab,
  blankForm,
}: {
  request: any;
  onChanged: () => void;
  /** Render just one section's form (standalone section page) without the tab bar. */
  onlyTab?: RchRecordTab;
  /**
   * Standalone section pages always start blank, ready for the opened visit's
   * new data, and clear again after saving. The saved values stay readable on
   * the record and ANC visit pages.
   */
  blankForm?: boolean;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const record = request.record ?? {};
  const [active, setActive] = useState<TabId>(onlyTab ?? "a");
  const [form, setForm] = useState<Record<string, string | boolean>>(() =>
    blankForm ? blankRecordForm() : initialRecordForm(record)
  );
  const [saving, setSaving] = useState(false);

  const computedBmi = useMemo(() => {
    const weight = Number(String(form.weight_kg ?? "").trim());
    const height = Number(String(form.height_cm ?? "").trim());
    if (!Number.isFinite(weight) || !Number.isFinite(height) || weight <= 0 || height <= 0) return "";
    const value = weight / ((height / 100) ** 2);
    return Number.isFinite(value) && value > 0 ? String(Math.round(value * 10) / 10) : "";
  }, [form.weight_kg, form.height_cm]);

  const bmiHint = computedBmi ? t("rch.bmiHint", { value: computedBmi }) : t("rch.bmiHintEmpty");

  function update(key: string, value: string | boolean) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const sectionFields =
    active === "g" || active === "i"
      ? []
      : onlyTab === "c"
        ? PREGNANCY_VISIT_FIELDS
        : SECTION_FIELDS[active];

  async function saveRecord() {
    setSaving(true);
    try {
      // Standalone section pages submit only their own fields so the
      // one-time Initial Antenatal data is never rewritten from another page.
      const payload = onlyTab
        ? active === "i"
          ? {
              id: request.id,
              ...Object.fromEntries(
                [...DANGER_FIELDS.map((field) => field.key), NOTES_FIELD.key].map((key) => [
                  key,
                  form[key],
                ])
              ),
            }
          : {
              id: request.id,
              ...Object.fromEntries(sectionFields.map((field) => [field.key, form[field.key]])),
            }
        : { id: request.id, ...form };
      const res = await apiPost<any>("/rch/?action=update_record", payload);
      // A blank section form clears again after saving, ready for the next
      // opened visit; the saved values are shown on the record pages.
      if (blankForm) setForm(blankRecordForm());
      else if (res.data?.record) setForm(initialRecordForm(res.data.record));
      notify("success", t("rch.recordSaved"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.recordSaveError"));
    } finally {
      setSaving(false);
    }
  }

  const idPrefix = `rch-${request.id}`;

  return (
    <div className="rch-editor">
      {!onlyTab && (
        <div className="rch-tabs" role="tablist" aria-label={t("rch.recordTitle")}>
          {TAB_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active === id}
              className={`rch-tab${active === id ? " rch-tab--active" : ""}`}
              onClick={() => setActive(id)}
            >
              {t(`rch.tabs.${id}`)}
            </button>
          ))}
        </div>
      )}

      <div className="rch-tab-panel" role="tabpanel">
        {active === "g" ? (
          <RchVisitsPanel request={request} onChanged={onChanged} />
        ) : active === "i" ? (
          <div className="rch-form-stack">
            <div className="rch-check-grid">
              {DANGER_FIELDS.map((field) => (
                <label key={field.key} className="rch-check">
                  <input
                    type="checkbox"
                    checked={Boolean(form[field.key])}
                    onChange={(e) => update(field.key, e.target.checked)}
                  />
                  <span>{t(`rch.fields.${field.key}`)}</span>
                </label>
              ))}
            </div>
            <EditorField
              field={NOTES_FIELD}
              value={form[NOTES_FIELD.key]}
              onChange={(value) => update(NOTES_FIELD.key, value)}
              idPrefix={idPrefix}
            />
          </div>
        ) : (
          <div className="rch-form-grid">
            {sectionFields.map((field) => (
              <EditorField
                key={field.key}
                field={field}
                value={form[field.key]}
                onChange={(value) => update(field.key, value)}
                idPrefix={idPrefix}
                placeholder={field.key === "bmi" ? computedBmi : undefined}
                hint={field.key === "bmi" ? bmiHint : undefined}
              />
            ))}
          </div>
        )}
      </div>

      {active !== "g" && (
        <div className="rch-form__foot">
          <small>{t("rch.recordSaveHint")}</small>
          <Button type="button" loading={saving} onClick={() => void saveRecord()}>
            <Save size={16} /> {t("rch.saveRecord")}
          </Button>
        </div>
      )}
    </div>
  );
}

/* -------------------------- initial antenatal form ------------------------ */

/**
 * Read-only view of the RCH4 sections shared by the Initial Antenatal record
 * and each ANC visit record (C, D, E, F, H, danger signs I and notes).
 */
function SavedRecordSections({ record }: { record: any }) {
  const { t } = useTranslation();
  const dangerActive = DANGER_FIELDS.some((field) => Boolean(record[field.key]));
  return (
    <>
      {INITIAL_SECTION_FIELDS.map(({ id, fields }) => (
        <section key={id} className="rch-section">
          <SectionHead letter={id.toUpperCase()} title={t(`rch.sections.${id}`)} />
          <FieldGrid fields={fields} data={record} />
        </section>
      ))}
      <section className="rch-section">
        <SectionHead letter="I" title={t("rch.sections.i")} />
        <div className="rch-check-grid">
          {DANGER_FIELDS.map((field) => {
            const active = Boolean(record[field.key]);
            return (
              <div key={field.key} className={`rch-check rch-check--static${active ? " rch-check--yes" : ""}`}>
                <span>{t(`rch.fields.${field.key}`)}</span>
                <strong>{active ? t("rch.yes") : t("rch.no")}</strong>
              </div>
            );
          })}
        </div>
        {dangerActive && <p className="rch-danger-note">{t("rch.dangerSignsNote")}</p>}
        <div className="rch-grid" style={{ marginTop: 12 }}>
          <div className="rch-field--wide">
            <small>{t(`rch.fields.${NOTES_FIELD.key}`)}</small>
            <strong>{displayValue(NOTES_FIELD, record[NOTES_FIELD.key], t)}</strong>
          </div>
        </div>
      </section>
    </>
  );
}

/** Read-only view of the Initial Antenatal record once the first visit closed. */
function InitialAntenatalSavedSections({ record }: { record: any }) {
  return (
    <>
      <FieldGrid fields={INITIAL_ANTENATAL_FIELDS} data={record} />
      <SavedRecordSections record={record} />
    </>
  );
}

/** Read-only Initial Antenatal record for the patient's MCH Clinic view. */
export function RchInitialAntenatalView({ record }: { record: any }) {
  return <InitialAntenatalSavedSections record={record} />;
}

/** Read-only ANC visit record for the patient's MCH Clinic view. */
export function RchAncVisitView({
  record,
  visit,
  isInitial,
}: {
  record: any;
  visit: any;
  /** The record's first visit: it only records the next appointment date. */
  isInitial: boolean;
}) {
  return (
    <>
      <FieldGrid fields={isInitial ? FIRST_VISIT_FIELDS : VISIT_FIELDS} data={visit} />
      <SavedRecordSections record={record} />
    </>
  );
}

/**
 * Editable RCH4 sections shared by the Initial Antenatal record and each ANC
 * visit record: C, D, E, F and H fields, danger signs and notes.
 */
function SectionFieldsEditor({
  form,
  update,
  idPrefix,
}: {
  form: Record<string, string | boolean>;
  update: (key: string, value: string | boolean) => void;
  idPrefix: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      {INITIAL_SECTION_FIELDS.map(({ id, fields }) => (
        <section key={id} className="rch-section">
          <SectionHead letter={id.toUpperCase()} title={t(`rch.sections.${id}`)} />
          <div className="rch-form-grid">
            {fields.map((field) => (
              <EditorField
                key={field.key}
                field={field}
                value={form[field.key]}
                onChange={(value) => update(field.key, value)}
                idPrefix={idPrefix}
              />
            ))}
          </div>
        </section>
      ))}
      <section className="rch-section">
        <SectionHead letter="I" title={t("rch.sections.i")} />
        <div className="rch-check-grid">
          {DANGER_FIELDS.map((field) => (
            <label key={field.key} className="rch-check">
              <input
                type="checkbox"
                checked={Boolean(form[field.key])}
                onChange={(e) => update(field.key, e.target.checked)}
              />
              <span>{t(`rch.fields.${field.key}`)}</span>
            </label>
          ))}
        </div>
        <EditorField
          field={NOTES_FIELD}
          value={form[NOTES_FIELD.key]}
          onChange={(value) => update(NOTES_FIELD.key, value)}
          idPrefix={idPrefix}
        />
      </section>
    </>
  );
}

/**
 * Initial Antenatal record: the first-visit assessment. Every field saves to
 * the same RCH record as its own section page, so information filled here is
 * instantly present there and vice versa.
 */
export function RchInitialAntenatalForm({
  request,
  onChanged,
}: {
  request: any;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const record = request.record ?? {};
  const closed = rchFirstVisitClosed(record);
  const [form, setForm] = useState<Record<string, string | boolean>>(() => initialAntenatalForm(record));
  const [saving, setSaving] = useState(false);

  function update(key: string, value: string | boolean) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    try {
      const res = await apiPost<any>("/rch/?action=update_record", { id: request.id, ...form });
      const updated = res.data;
      if (updated?.record) setForm(initialAntenatalForm(updated.record));
      notify("success", t("rch.recordSaved"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.recordSaveError"));
    } finally {
      setSaving(false);
    }
  }

  const idPrefix = `rch-initial-${request.id}`;

  if (closed) {
    return (
      <div className="rch-editor">
        <div className="rch-notice rch-notice--success">
          <CheckCircle2 size={17} />
          <p>{t("rch.initialRecordClosed")}</p>
        </div>
        <div className="rch-tab-panel" role="tabpanel">
          <div className="rch-form-stack">
            <InitialAntenatalSavedSections record={record} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rch-editor">
      <div className="rch-tab-panel" role="tabpanel">
        <div className="rch-form-stack">
          <div className="rch-form-grid">
            {INITIAL_ANTENATAL_FIELDS.map((field) => (
              <EditorField
                key={field.key}
                field={field}
                value={form[field.key]}
                onChange={(value) => update(field.key, value)}
                idPrefix={idPrefix}
              />
            ))}
          </div>
          <SectionFieldsEditor form={form} update={update} idPrefix={idPrefix} />
        </div>
      </div>

      <div className="rch-form__foot">
        <small>{t("rch.recordSaveHint")}</small>
        <Button type="button" loading={saving} onClick={() => void save()}>
          <Save size={16} /> {t("rch.saveRecord")}
        </Button>
      </div>
    </div>
  );
}

/* ---------------------------- ANC visit record ---------------------------- */

/**
 * One ANC visit record (`/rch/clinic/:id/anc/:visitId`), laid out like the
 * Initial Antenatal record: the visit's own dates on top, then the shared RCH4
 * sections. While the visit is open the sections are editable and save with
 * Save record; once it is closed they are read-only.
 */
export function RchAncVisitRecord({
  request,
  visit,
  isInitial,
  onChanged,
}: {
  request: any;
  visit: any;
  /** The record's first visit: it only records the next appointment date. */
  isInitial: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const record = request.record ?? {};
  const closed = Boolean(visit?.next_appointment_date);
  const fields = isInitial ? FIRST_VISIT_FIELDS : VISIT_FIELDS;
  const [form, setForm] = useState<Record<string, string | boolean>>(() => initialAntenatalForm(record));
  const [saving, setSaving] = useState(false);

  function update(key: string, value: string | boolean) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    try {
      const payload = {
        id: request.id,
        ...Object.fromEntries(RECORD_SECTION_KEYS.map((key) => [key, form[key]])),
      };
      await apiPost("/rch/?action=update_record", payload);
      notify("success", t("rch.recordSaved"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.recordSaveError"));
    } finally {
      setSaving(false);
    }
  }

  const idPrefix = `rch-anc-${request.id}-${visit?.id}`;

  return (
    <div className="rch-editor">
      <div className="rch-tab-panel" role="tabpanel">
        <div className="rch-form-stack">
          <section className="rch-section">
            <SectionHead letter="G" title={t("rch.sections.g")} />
            <FieldGrid fields={fields} data={visit} />
          </section>
          {closed ? (
            <>
              <p className="rch-hint">{isInitial ? t("rch.firstVisitClosed") : t("rch.visitClosedHint")}</p>
              <SavedRecordSections record={record} />
            </>
          ) : (
            <SectionFieldsEditor form={form} update={update} idPrefix={idPrefix} />
          )}
        </div>
      </div>

      {!closed && (
        <div className="rch-form__foot">
          <small>{t("rch.recordSaveHint")}</small>
          <Button type="button" loading={saving} onClick={() => void save()}>
            <Save size={16} /> {t("rch.saveRecord")}
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------ clinical assessment (J/K) ----------------------- */

/**
 * Clinical assessment and plan (J) and healthcare worker confirmation (K).
 * These sections were only editable from the old record workspace, so they
 * keep their own section page in the clinic record.
 */
export function RchClinicalRecordForm({
  request,
  onChanged,
}: {
  request: any;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { user } = useSession();
  const record = request.record ?? {};
  const [form, setForm] = useState<Record<string, string | boolean>>(() => {
    const next: Record<string, string | boolean> = {};
    for (const field of [...CLINICAL_PLAN_FIELDS, REFERRAL_DETAILS_FIELD, ...CLINICAL_WORKER_FIELDS]) {
      const value = record?.[field.key];
      next[field.key] =
        field.kind === "date" ? rchDay(value) : value === null || value === undefined ? "" : String(value);
    }
    next.referral_required = Boolean(record?.referral_required);
    if (!next.healthcare_worker_name && user) {
      next.healthcare_worker_name = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim();
    }
    return next;
  });
  const [saving, setSaving] = useState(false);

  function update(key: string, value: string | boolean) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    try {
      const payload = {
        id: request.id,
        ...Object.fromEntries(
          [...CLINICAL_PLAN_FIELDS, REFERRAL_DETAILS_FIELD, ...CLINICAL_WORKER_FIELDS].map((field) => [
            field.key,
            form[field.key],
          ])
        ),
        referral_required: Boolean(form.referral_required),
      };
      await apiPost("/rch/?action=update_record", payload);
      notify("success", t("rch.recordSaved"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.recordSaveError"));
    } finally {
      setSaving(false);
    }
  }

  const idPrefix = `rch-clinical-${request.id}`;

  return (
    <div className="rch-editor">
      <div className="rch-form-stack">
        <section className="rch-section">
          <SectionHead letter="J" title={t("rch.planTitle")} />
          <div className="rch-form-grid">
            {CLINICAL_PLAN_FIELDS.slice(0, 2).map((field) => (
              <EditorField
                key={field.key}
                field={field}
                value={form[field.key]}
                onChange={(value) => update(field.key, value)}
                idPrefix={idPrefix}
              />
            ))}
            <fieldset className="admin-field admin-field--wide rch-referral">
              <legend>{t("rch.referralRequired")}</legend>
              {(["no", "yes"] as const).map((value) => (
                <label key={value} className="rch-check">
                  <input
                    type="radio"
                    name={`${idPrefix}-referral`}
                    value={value}
                    checked={Boolean(form.referral_required) === (value === "yes")}
                    onChange={() => update("referral_required", value === "yes")}
                  />
                  <span>{value === "yes" ? t("rch.yes") : t("rch.no")}</span>
                </label>
              ))}
            </fieldset>
            {form.referral_required && (
              <EditorField
                field={REFERRAL_DETAILS_FIELD}
                value={form[REFERRAL_DETAILS_FIELD.key]}
                onChange={(value) => update(REFERRAL_DETAILS_FIELD.key, value)}
                idPrefix={idPrefix}
              />
            )}
            <EditorField
              field={CLINICAL_PLAN_FIELDS[2]}
              value={form[CLINICAL_PLAN_FIELDS[2].key]}
              onChange={(value) => update(CLINICAL_PLAN_FIELDS[2].key, value)}
              idPrefix={idPrefix}
            />
          </div>
        </section>

        <section className="rch-section">
          <SectionHead letter="K" title={t("rch.docTitle")} />
          <p className="rch-hint">{t("rch.docHint")}</p>
          <div className="rch-form-grid">
            {CLINICAL_WORKER_FIELDS.map((field) => (
              <EditorField
                key={field.key}
                field={field}
                value={form[field.key]}
                onChange={(value) => update(field.key, value)}
                idPrefix={idPrefix}
              />
            ))}
          </div>
        </section>
      </div>

      <div className="rch-form__foot">
        <small>{t("rch.recordSaveHint")}</small>
        <Button type="button" loading={saving} onClick={() => void save()}>
          <Save size={16} /> {t("rch.saveRecord")}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------- mother information card ------------------------ */

/** The A–D mother card with an inline "Edit mother information" toggle. */
export function RchMotherInformationCard({
  request,
  editing,
  onToggleEdit,
  onChanged,
}: {
  request: any;
  editing: boolean;
  onToggleEdit: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const record = request.record;
  return (
    <section className="rch-section">
      <div className="rch-section__head">
        <span className="rch-section__letter">A–D</span>
        <h3>{t("rch.motherInformationCard")}</h3>
        <Button type="button" variant="secondary" onClick={onToggleEdit}>
          {editing ? t("rch.closeEditor") : t("rch.editMotherInformation")}
        </Button>
      </div>
      {editing ? (
        <RchRecordEditor request={request} onChanged={onChanged} onlyTab="a" />
      ) : (
        <div className="rch-grid">
          {RCH_MOTHER_CARD_KEYS.map((key) => (
            <div
              key={key}
              className={
                ["residential_address", "general_findings"].includes(key)
                  ? "rch-field--wide"
                  : undefined
              }
            >
              <small>{t(`rch.fields.${key}`)}</small>
              <strong>
                {RCH_MOTHER_DATE_KEYS.has(key)
                  ? rchDay(record?.[key])
                  : rchText(record?.[key]) || t("rch.notRecorded")}
              </strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* --------------------------- section G: ANC visits ------------------------ */

function RchVisitsPanel({ request, onChanged }: { request: any; onChanged: () => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const visits: any[] = [...(request.record?.visits ?? [])].sort(
    (a: any, b: any) => a.visit_number - b.visit_number
  );
  // At most one visit is open (no next appointment date yet): its form is the
  // active one where pregnancy / examination / labs / medication data is saved.
  const openVisit = visits.find((visit: any) => !visit.next_appointment_date);
  // The open visit is shown first so it is immediately visible; the closed
  // visits follow in ANC order.
  const orderedVisits = openVisit
    ? [openVisit, ...visits.filter((visit: any) => visit.id !== openVisit.id)]
    : visits;
  const initialVisit = visits[0];
  const latestVisit = visits[visits.length - 1];
  const [creating, setCreating] = useState(false);
  const [reopenedId, setReopenedId] = useState<number | null>(null);
  const creatingRef = useRef(false);
  const today = new Date().toISOString().slice(0, 10);
  const nextDue = rchDay(latestVisit?.next_appointment_date);
  const due = Boolean(nextDue) && nextDue <= today;
  const reopenedVisit = visits.find((visit: any) => visit.id === reopenedId) ?? null;

  // Establish the next ANC visit (ANC 3 after a closed ANC 2). The backend
  // dates it with today, so it stands in for the next appointment even before
  // that appointment day.
  const createNextVisit = useCallback(async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    try {
      await apiPost("/rch/?action=add_visit", { id: request.id });
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.visitAddError"));
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }, [request.id, onChanged, notify, t]);

  // Before the next appointment day the latest closed visit is reopened for
  // editing ("free and clear", ready to use): its next appointment date is
  // cleared on the server so the visit stays open even if the page is left.
  // On/after that day the next ANC visit is established instead.
  const openNextVisit = useCallback(async () => {
    if (creatingRef.current || openVisit) return;
    if (latestVisit && latestVisit.next_appointment_date && !due) {
      setReopenedId(latestVisit.id);
      try {
        await apiPost("/rch/?action=update_visit", {
          id: request.id,
          visit_id: latestVisit.id,
          reopen: true,
          next_appointment_date: null,
        });
        onChanged();
      } catch (e: any) {
        notify("error", e?.message || t("rch.visitAddError"));
      }
      return;
    }
    await createNextVisit();
  }, [openVisit, latestVisit, due, request.id, onChanged, notify, t, createNextVisit]);

  const createNewVisit = useCallback(async () => {
    if (openVisit) return;
    await createNextVisit();
  }, [openVisit, createNextVisit]);

  return (
    <div className="rch-visits">
      {visits.length === 0 && <p className="rch-empty">{t("rch.noVisits")}</p>}
      {orderedVisits.map((visit: any) => (
        <RchVisitEditor
          key={`${visit.id}-${visit.updated_at}-${visit.id === reopenedId ? "reopened" : "closed"}`}
          requestId={request.id}
          visit={visit}
          isInitial={visit.id === initialVisit?.id}
          reopened={visit.id === reopenedId}
          lmp={request.record?.lmp}
          edd={request.record?.edd}
          onChanged={() => {
            if (visit.id === reopenedId) setReopenedId(null);
            onChanged();
          }}
        />
      ))}

      {openVisit || reopenedVisit ? null : visits.length === 0 ? (
        <RchVisitAddForm requestId={request.id} nextNumber={1} onChanged={onChanged} />
      ) : (
        <div className="rch-actions">
          <Button type="button" variant="secondary" loading={creating} onClick={() => void openNextVisit()}>
            <Plus size={16} /> {t("rch.openVisit")}
          </Button>
          <Button type="button" variant="secondary" loading={creating} onClick={() => void createNewVisit()}>
            <Plus size={16} /> {t("rch.createVisit")}
          </Button>
        </div>
      )}
    </div>
  );
}

function RchVisitEditor({
  requestId,
  visit,
  isInitial,
  reopened,
  lmp,
  edd,
  onChanged,
}: {
  requestId: number;
  visit: any;
  /** The record's first visit: it only records the next appointment date. */
  isInitial: boolean;
  /** Explicitly reopened while closed, so it can be edited again. */
  reopened?: boolean;
  /** Initial Antenatal baseline used to count the gestational age. */
  lmp?: unknown;
  edd?: unknown;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  // A visit is closed once its next appointment date is saved. It is shown
  // read-only unless it was explicitly reopened, in which case the full form
  // is editable and it closes again when saved.
  const closed = Boolean(visit.next_appointment_date);
  const editable = !closed || Boolean(reopened);
  const fields = isInitial && !reopened ? FIRST_VISIT_FIELDS : VISIT_FIELDS;
  // Keep every visit field in state so reopening a closed visit shows its
  // saved values; only the rendered fields are submitted. The visit date is
  // the day the visit is opened and the gestational age is counted from the
  // Initial Antenatal record.
  const [form, setForm] = useState<Record<string, string>>(() => {
    const initial = initialVisitForm(visit, VISIT_FIELDS);
    if (!initial[VISIT_DATE_KEY]) initial[VISIT_DATE_KEY] = new Date().toISOString().slice(0, 10);
    if (!initial[VISIT_GA_KEY]) initial[VISIT_GA_KEY] = rchGestationalWeeks(lmp, edd, initial[VISIT_DATE_KEY]);
    // A reopened visit starts with a blank next appointment date: the saved
    // one was cleared on the server, so the visit stays open until a new
    // date is filled and saved.
    if (reopened) initial.next_appointment_date = "";
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function update(key: string, value: string) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      // Recount the gestational age when the visit date changes.
      if (key === VISIT_DATE_KEY) {
        const weeks = rchGestationalWeeks(lmp, edd, value);
        if (weeks) next[VISIT_GA_KEY] = weeks;
      }
      return next;
    });
  }

  async function save() {
    if (!form.next_appointment_date) {
      notify("error", t("rch.nextAppointmentRequired"));
      return;
    }
    setSaving(true);
    try {
      const payload = Object.fromEntries(fields.map((field) => [field.key, form[field.key]]));
      await apiPost("/rch/?action=update_visit", {
        id: requestId,
        visit_id: visit.id,
        ...payload,
        ...(reopened ? { reopen: true } : {}),
      });
      notify("success", t("rch.visitSaved"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.visitSaveError"));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!window.confirm(t("rch.confirmDeleteVisit"))) return;
    setDeleting(true);
    try {
      await apiPost("/rch/?action=delete_visit", { id: requestId, visit_id: visit.id });
      notify("success", t("rch.visitDeleted"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.visitDeleteError"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="rch-visit-card">
      <div className="rch-visit-card__head">
        <div className="rch-visit-card__title">
          <strong>{rchVisitLabel(visit.visit_number, t)}</strong>
          {closed && !reopened && <span className="rch-closed-badge">{t("rch.closed")}</span>}
        </div>
        {editable && (
          <div className="rch-visit-card__actions">
            <Button type="button" loading={saving} onClick={() => void save()}>
              <Save size={15} /> {isInitial && !reopened ? t("rch.saveAndCloseVisit") : t("rch.saveVisit")}
            </Button>
            {!isInitial && (
              <Button type="button" variant="secondary" loading={deleting} onClick={() => void remove()}>
                <Trash2 size={15} /> {t("rch.deleteVisit")}
              </Button>
            )}
          </div>
        )}
      </div>
      {editable ? (
        <>
          {isInitial && !reopened && <p className="rch-hint">{t("rch.firstVisitHint")}</p>}
          <div className="rch-form-grid">
            {fields.map((field) => (
              <EditorField
                key={field.key}
                field={field}
                value={form[field.key]}
                onChange={(value) => update(field.key, value)}
                idPrefix={`rch-${requestId}-visit-${visit.id}`}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="rch-form-stack">
          <FieldGrid fields={fields} data={visit} />
          <p className="rch-hint">{isInitial ? t("rch.firstVisitClosed") : t("rch.visitClosedHint")}</p>
        </div>
      )}
    </div>
  );
}

function RchVisitAddForm({
  requestId,
  nextNumber,
  onChanged,
  onClose,
}: {
  requestId: number;
  nextNumber: number;
  onChanged: () => void;
  onClose?: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const isFirstVisit = nextNumber === 1;
  const fields = isFirstVisit ? FIRST_VISIT_FIELDS : VISIT_FIELDS;
  const [form, setForm] = useState<Record<string, string>>(() => initialVisitForm(undefined, fields));
  const [saving, setSaving] = useState(false);

  function update(key: string, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    if (isFirstVisit && !form.next_appointment_date) {
      notify("error", t("rch.nextAppointmentRequired"));
      return;
    }
    setSaving(true);
    try {
      await apiPost("/rch/?action=add_visit", { id: requestId, ...form });
      notify("success", t("rch.visitAdded"));
      setForm(initialVisitForm(undefined, fields));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.visitAddError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rch-add-visit">
      <div className="rch-add-visit__head">
        <h4>{rchVisitLabel(nextNumber, t)}</h4>
        {onClose && (
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("rch.cancel")}
          </Button>
        )}
      </div>
      {isFirstVisit && <p className="rch-hint">{t("rch.firstVisitHint")}</p>}
      <div className="rch-form-grid">
        {fields.map((field) => (
          <EditorField
            key={field.key}
            field={field}
            value={form[field.key]}
            onChange={(value) => update(field.key, value)}
            idPrefix={`rch-${requestId}-visit-new`}
          />
        ))}
      </div>
      <div className="rch-visit-card__actions">
        <Button type="button" loading={saving} onClick={() => void save()}>
          <Plus size={16} /> {isFirstVisit ? t("rch.saveAndCloseVisit") : t("rch.saveVisit")}
        </Button>
      </div>
    </div>
  );
}
