/**
 * Physiotherapy Clinic (children).
 *
 *  - /physiotherapy          the child's own records (patient account)
 *  - /physiotherapy/new      staff registration of a child (existing patient)
 *  - /doctor|coordinator|admin/physiotherapy       staff clinic list
 *  - /doctor|coordinator|admin/physiotherapy/:id   the clinic record: child
 *    registration + assessment, treatment plans, sessions, progress reviews,
 *    equipment and appointments.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Activity, ArrowLeft, ChevronRight, ClipboardCheck, Plus, Save, UserPlus } from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useSession, useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import { rchDay } from "./rch-shared";

/* ------------------------------- helpers ---------------------------------- */

type FieldKind = "text" | "textarea" | "number" | "date" | "select" | "time";

interface FormField {
  key: string;
  label: string;
  kind?: FieldKind;
  options?: string[];
  wide?: boolean;
  /** Shorter textarea for long free-text fields that rarely need many lines. */
  compact?: boolean;
}

function humanize(value: unknown): string {
  const text = String(value ?? "").replaceAll("_", " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function staffBasePath(role: string | undefined): string {
  if (role === "coordinator") return "/coordinator/physiotherapy";
  if (role === "admin") return "/admin/physiotherapy";
  return "/doctor/physiotherapy";
}

function patientName(r: any): string {
  return (
    r?.child?.full_name ||
    `${r?.patient?.first_name ?? ""} ${r?.patient?.last_name ?? ""}`.trim() ||
    `Patient #${r?.patient_id ?? r?.id ?? ""}`
  );
}

/** The attending physiotherapist: the assigned doctor, else the signed-in worker. */
function physiotherapistName(request: any, user: any): string {
  const doctor = request?.doctor?.user;
  const assigned = doctor ? `${doctor.first_name ?? ""} ${doctor.last_name ?? ""}`.trim() : "";
  if (assigned) return assigned;
  return `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();
}

/**
 * Clinic registration number for the child record. It is derived from the
 * unique record id, so it increments with every new record and never repeats.
 */
function clinicRegistrationNumber(request: any): string {
  const created = request?.created_at ? new Date(request.created_at) : new Date();
  const year = Number.isNaN(created.getTime()) ? new Date().getFullYear() : created.getFullYear();
  return `PHY-${year}-${String(request?.id ?? 0).padStart(5, "0")}`;
}

/**
 * Next treatment plan ID: one higher than the highest existing plan number
 * (or plan id), so it increments with every plan and never repeats.
 */
function nextPlanNumber(plans: any[]): string {
  const highest = (plans ?? []).reduce((max: number, plan: any) => {
    const match = /(\d+)/.exec(String(plan?.plan_number ?? ""));
    const value = match ? Number(match[1]) : Number(plan?.id) || 0;
    return Math.max(max, value);
  }, 0);
  return `PLAN-${String(highest + 1).padStart(4, "0")}`;
}

/** Next session number: one after the highest session already recorded. */
function nextSessionNumber(sessions: any[]): string {
  const highest = (sessions ?? []).reduce((max: number, session: any) => {
    const value = Number(session?.session_number) || 0;
    return Math.max(max, value);
  }, 0);
  return String(highest + 1);
}

/** Today as `YYYY-MM-DD`, for date fields that default to the current day. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const REFERRAL_SOURCE_LABELS: Record<string, string> = {
  opd: "OPD",
  paediatric: "Paediatric",
  other_clinic: "Other clinic",
};

/** Referral department: where the child was referred from, else this clinic. */
function referralDepartment(child: any): string {
  const source = String(child?.referral_source ?? "");
  return REFERRAL_SOURCE_LABELS[source] ?? (source ? humanize(source) : "Physiotherapy");
}

const STATUS_TONE: Record<string, string> = {
  pending: "pending",
  accepted: "accepted",
  completed: "completed",
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`psych-case-status psych-case-status--${STATUS_TONE[status] ?? "pending"}`}>
      {humanize(status)}
    </span>
  );
}

function displayValue(field: FormField, value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not recorded";
  if (field.kind === "date") return String(value).slice(0, 10);
  const text = String(value);
  if (field.options?.includes(text)) return humanize(text);
  return text;
}

/* ------------------------------ form fields ------------------------------- */

/**
 * One-time child information: identity, background and the first worker
 * signature. It is asked once, then lives on /…/physiotherapy/:id/info.
 */
const ONE_TIME_INFO_FIELDS: FormField[] = [
  { key: "full_name", label: "Child's full name" },
  { key: "date_of_birth", label: "Date of birth", kind: "date" },
  { key: "age", label: "Age (years)", kind: "number" },
  { key: "sex", label: "Sex", kind: "select", options: ["male", "female"] },
  { key: "parent_name", label: "Parent / guardian" },
  { key: "guardian_phone", label: "Guardian phone" },
  { key: "address", label: "Address", kind: "textarea", wide: true, compact: true },
  {
    key: "referral_source",
    label: "Referral source",
    kind: "select",
    options: ["opd", "paediatric", "other_clinic"],
  },
  { key: "referral_date", label: "Referral date", kind: "date" },
  { key: "birth_history", label: "Birth history", kind: "textarea", wide: true },
  { key: "medical_history", label: "Medical history", kind: "textarea", wide: true, compact: true },
  { key: "developmental_history", label: "Developmental history", kind: "textarea", wide: true },
  { key: "healthcare_worker_name", label: "Physiotherapist" },
  { key: "professional_registration_number", label: "Registration number" },
];

/** Registration asks only the identity/contact fields; the rest come later. */
const REGISTER_FIELDS = ONE_TIME_INFO_FIELDS.filter((field) =>
  [
    "full_name",
    "date_of_birth",
    "age",
    "sex",
    "parent_name",
    "guardian_phone",
    "address",
    "referral_source",
    "referral_date",
  ].includes(field.key)
);

/** Repeatable clinical data recorded at each visit. */
const RECORD_FIELDS: FormField[] = [
  { key: "weight_kg", label: "Weight (kg)", kind: "number" },
  { key: "height_cm", label: "Height / length (cm)", kind: "number" },
  { key: "diagnosis", label: "Diagnosis", kind: "textarea", wide: true, compact: true },
  { key: "chief_complaint", label: "Chief complaint", kind: "textarea", wide: true },
  { key: "history_present_illness", label: "History of present illness", kind: "textarea", wide: true },
  {
    key: "muscle_tone",
    label: "Muscle tone",
    kind: "select",
    options: ["normal", "hypotonia", "hypertonia"],
  },
  { key: "muscle_strength", label: "Muscle strength" },
  { key: "joint_movement", label: "Joint movement" },
  { key: "balance", label: "Balance", kind: "select", options: ["normal", "impaired"] },
  { key: "coordination", label: "Coordination", kind: "select", options: ["normal", "impaired"] },
  { key: "posture", label: "Posture", kind: "textarea", wide: true },
  {
    key: "walking_pattern",
    label: "Walking pattern",
    kind: "select",
    options: ["normal", "abnormal", "unable"],
  },
  { key: "pain_score", label: "Pain score (0–10)", kind: "number" },
  { key: "functional_ability", label: "Functional ability", kind: "textarea", wide: true },
  { key: "clinical_findings", label: "Clinical findings", kind: "textarea", wide: true },
];

/** Treatment methods offered by the plan form. */
const TREATMENT_METHODS = [
  "exercises",
  "stretching",
  "strengthening",
  "balance_training",
  "gait_training",
  "coordination_training",
  "postural_correction",
  "manual_therapy",
  "mobilization",
  "play_therapy",
  "hydrotherapy",
  "electrotherapy",
  "home_program",
];

const SUB_FIELDS: Record<string, FormField[]> = {
  plan: [
    { key: "plan_number", label: "Treatment plan ID" },
    { key: "clinical_diagnosis", label: "Clinical diagnosis" },
    { key: "objectives", label: "Treatment objectives", kind: "textarea", wide: true },
    { key: "method", label: "Treatment method", kind: "select", options: TREATMENT_METHODS },
    { key: "frequency", label: "Frequency (sessions/week)", kind: "number" },
    { key: "duration", label: "Duration (weeks)", kind: "number" },
    { key: "start_date", label: "Start date", kind: "date" },
    { key: "review_date", label: "Review date", kind: "date" },
    { key: "physiotherapist", label: "Physiotherapist" },
    { key: "status", label: "Plan status", kind: "select", options: ["active", "completed", "discontinued"] },
  ],
  session: [
    { key: "plan_id", label: "Treatment plan ID", kind: "select" },
    { key: "session_number", label: "Session number", kind: "number" },
    { key: "session_date", label: "Session date", kind: "date" },
    { key: "treatment_performed", label: "Treatment performed", kind: "textarea", wide: true },
    { key: "duration_minutes", label: "Session duration (minutes)", kind: "number" },
    { key: "child_response", label: "Child's response", kind: "select", options: ["good", "fair", "poor"] },
    { key: "pain_before", label: "Pain before (0–10)", kind: "number" },
    { key: "pain_after", label: "Pain after (0–10)", kind: "number" },
    { key: "therapist_notes", label: "Therapist notes", kind: "textarea", wide: true },
    { key: "next_appointment", label: "Next appointment", kind: "date" },
    {
      key: "attendance",
      label: "Attendance",
      kind: "select",
      options: ["attended", "missed", "cancelled"],
    },
  ],
  progress: [
    { key: "assessment_date", label: "Assessment date", kind: "date" },
    { key: "previous_condition", label: "Previous condition", kind: "textarea", wide: true },
    { key: "current_condition", label: "Current condition", kind: "textarea", wide: true },
    { key: "motor_development", label: "Motor development" },
    { key: "muscle_strength", label: "Muscle strength" },
    { key: "mobility", label: "Mobility" },
    { key: "functional_improvement", label: "Functional improvement" },
    {
      key: "goal_achievement",
      label: "Goal achievement",
      kind: "select",
      options: ["achieved", "partially_achieved", "not_achieved"],
    },
    { key: "therapist_comments", label: "Therapist comments", kind: "textarea", wide: true },
    { key: "next_review", label: "Next review", kind: "date" },
  ],
  equipment: [
    { key: "equipment_name", label: "Equipment name" },
    { key: "equipment_type", label: "Equipment type" },
    { key: "prescription_date", label: "Prescription date", kind: "date" },
    { key: "assigned_professional", label: "Assigned professional" },
    { key: "usage_instructions", label: "Usage instructions", kind: "textarea", wide: true },
    { key: "review_date", label: "Review date", kind: "date" },
    {
      key: "status",
      label: "Equipment status",
      kind: "select",
      options: ["active", "returned", "replaced"],
    },
  ],
  appointment: [
    { key: "appointment_date", label: "Appointment date", kind: "date" },
    { key: "appointment_time", label: "Appointment time", kind: "time" },
    {
      key: "appointment_type",
      label: "Appointment type",
      kind: "select",
      options: ["initial", "follow_up"],
    },
    { key: "assigned_therapist", label: "Assigned therapist" },
    { key: "referral_department", label: "Referral department" },
    {
      key: "status",
      label: "Appointment status",
      kind: "select",
      options: ["scheduled", "completed", "missed", "cancelled"],
    },
    { key: "referral_notes", label: "Referral notes", kind: "textarea", wide: true },
  ],
};

const SUB_TITLES: Record<string, string> = {
  plan: "Treatment plan",
  session: "Session records",
  progress: "Progress monitoring",
  equipment: "Equipment and assistive devices",
  appointment: "Appointments and referrals",
};

const SUB_KEYS: Record<string, string> = {
  plan: "plans",
  session: "sessions",
  progress: "progress",
  equipment: "equipment",
  appointment: "appointments",
};

/** URL segment of each sub-record page, e.g. /:id/sessions. */
const SUB_PAGES: Record<string, string> = {
  plan: "plan",
  session: "sessions",
  progress: "progress",
  equipment: "equipment",
  appointment: "appointments",
};

const PAGE_KINDS: Record<string, string> = Object.fromEntries(
  Object.entries(SUB_PAGES).map(([kind, page]) => [page, kind])
);

/** One-line summary shown on the record page card of each section. */
const SUB_SUMMARY: Record<string, (rows: any[]) => string> = {
  plan: (rows) =>
    rows.length ? rows.map((row) => row.plan_number || `#${row.id}`).join(" · ") : "No treatment plan yet",
  session: (rows) =>
    rows.length
      ? rows
          .map((row) => `Session ${row.session_number ?? row.id}${row.session_date ? ` · ${rchDay(row.session_date)}` : ""}`)
          .join(" · ")
      : "No session records yet",
  progress: (rows) =>
    rows.length
      ? rows.map((row) => (row.assessment_date ? rchDay(row.assessment_date) : `#${row.id}`)).join(" · ")
      : "No progress reviews yet",
  equipment: (rows) =>
    rows.length
      ? rows
          .map((row) =>
            [row.equipment_name, row.prescription_date ? rchDay(row.prescription_date) : ""]
              .filter(Boolean)
              .join(" · ") || `#${row.id}`
          )
          .join(" · ")
      : "No equipment yet",
  appointment: (rows) =>
    rows.length
      ? rows.map((row) => (row.appointment_date ? rchDay(row.appointment_date) : `#${row.id}`)).join(" · ")
      : "No appointments yet",
};

/** Values prefilled when a sub-record add form is opened. */
function subDefaults(kind: string, request: any, child: any, user: any): Record<string, string> | undefined {
  if (kind === "plan") {
    return {
      plan_number: nextPlanNumber(child?.plans ?? []),
      physiotherapist: physiotherapistName(request, user),
    };
  }
  if (kind === "session") {
    return {
      session_number: nextSessionNumber(child?.sessions ?? []),
      session_date: todayIso(),
    };
  }
  if (kind === "progress") return { assessment_date: todayIso() };
  if (kind === "appointment") {
    return {
      assigned_therapist: physiotherapistName(request, user),
      referral_department: referralDepartment(child),
    };
  }
  return undefined;
}

/* ------------------------------ field inputs ------------------------------ */

function FieldInput({
  field,
  value,
  onChange,
  idPrefix,
}: {
  field: FormField;
  value: unknown;
  onChange: (value: string) => void;
  idPrefix: string;
}) {
  const id = `${idPrefix}-${field.key}`;
  const className = `admin-field${field.wide ? " admin-field--wide" : ""}${field.compact ? " admin-field--compact" : ""}`;
  const text = value === null || value === undefined ? "" : String(value);
  if (field.kind === "textarea") {
    return (
      <div className={className}>
        <label htmlFor={id}>{field.label}</label>
        <textarea
          id={id}
          rows={field.compact ? 1 : 2}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    );
  }
  if (field.kind === "select") {
    return (
      <div className={className}>
        <label htmlFor={id}>{field.label}</label>
        <select id={id} value={text} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select…</option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {humanize(option)}
            </option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <div className={className}>
      <label htmlFor={id}>{field.label}</label>
      <input
        id={id}
        type={field.kind === "number" ? "number" : field.kind === "date" ? "date" : field.kind === "time" ? "time" : "text"}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function RecordGrid({ fields, data }: { fields: FormField[]; data: any }) {
  return (
    <div className="rch-grid">
      {fields.map((field) => (
        <div key={field.key} className={field.wide ? "rch-field--wide" : undefined}>
          <small>{field.label}</small>
          <strong>{displayValue(field, data?.[field.key])}</strong>
        </div>
      ))}
    </div>
  );
}

/* --------------------------- generic sub-records -------------------------- */

function SubRecordSection({
  title,
  fields,
  rows,
  readOnly,
  defaults,
  onAdd,
  onDelete,
}: {
  title: string;
  fields: FormField[];
  rows: any[];
  readOnly?: boolean;
  /** Values prefilled when the add form is opened (e.g. the next plan ID). */
  defaults?: Record<string, string>;
  onAdd?: (data: Record<string, string>) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  function toggleAdd() {
    if (!adding && defaults) setForm(defaults);
    setAdding((value) => !value);
  }

  async function save() {
    if (!onAdd) return;
    setSaving(true);
    try {
      await onAdd(form);
      setForm({});
      setAdding(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rch-section">
      <div className="rch-section__head">
        <h3>{title}</h3>
        <span className="rch-hint">{rows.length} recorded</span>
        {!readOnly && (
          <Button type="button" variant="secondary" onClick={toggleAdd}>
            <Plus size={15} /> {adding ? "Cancel" : "Add"}
          </Button>
        )}
      </div>
      {/* The add form comes first; the saved data is listed below it. */}
      {adding && !readOnly && (
        <div className="rch-form-stack" style={{ marginBottom: 10 }}>
          <div className="rch-form-grid">
            {fields.map((field) => (
              <FieldInput
                key={field.key}
                field={field}
                value={form[field.key]}
                onChange={(value) => setForm((current) => ({ ...current, [field.key]: value }))}
                idPrefix={`sub-${title}`}
              />
            ))}
          </div>
          <div className="rch-visit-card__actions">
            <Button type="button" loading={saving} onClick={() => void save()}>
              <Save size={15} /> Save
            </Button>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="rch-empty">No records yet.</p>
      ) : (
        <div className="rch-form-stack">
          {rows.map((row) => (
            <div key={row.id}>
              <RecordGrid fields={fields} data={row} />
              {!readOnly && onDelete && (
                <div className="rch-visit-card__actions" style={{ marginTop: 6 }}>
                  <Button type="button" variant="secondary" onClick={() => void onDelete(row.id)}>
                    Delete
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------- staff list ------------------------------- */

export function PhysiotherapyListScreen({ basePath }: { basePath: string }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any[]>("/physiotherapy/");
        setItems(res.data ?? []);
      } catch (e: any) {
        setError(e?.message || t("rch.unableToLoadRecords"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeSync({
    refresh: () => {
      void load(true);
    },
    events: ["platform.data.updated"],
    resources: ["physiotherapy"],
  });

  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>Physiotherapy Clinic</h1>
          <p>Children registered for physiotherapy. Open a child to maintain the clinic record.</p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/physiotherapy/new" className="doctor-primary-button">
            <UserPlus size={16} /> Register patient
          </Link>
        </div>
      </div>

      {items.length === 0 ? (
        <Card className="admin-table-card">
          <EmptyState title="No physiotherapy records yet" description="Children registered at the clinic will appear here." />
        </Card>
      ) : (
        <div className="rch-clinic-list">
          {items.map((r) => (
            <Link key={r.id} to={`${basePath}/${r.id}`} className="rch-clinic-row">
              <div className="rch-clinic-row__main">
                <strong>{patientName(r)}</strong>
                <small>
                  Physiotherapy record #{r.id}
                  {r.child?.patient_ref ? ` · Hospital no: ${r.child.patient_ref}` : ""}
                  {r.preferred_clinic ? ` · ${r.preferred_clinic}` : ""}
                </small>
              </div>
              <StatusBadge status={r.status} />
              <ChevronRight size={16} />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ registration ------------------------------ */

function ageFromIso(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const delta = now.getUTCMonth() + 1 - month;
  if (delta < 0 || (delta === 0 && now.getUTCDate() < day)) age -= 1;
  return age >= 0 && age <= 130 ? String(age) : "";
}

export function PhysiotherapyRegisterScreen() {
  const { user } = useSession();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [patients, setPatients] = useState<any[]>([]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user?.role === "patient") return;
    void apiGet<any[]>("/physiotherapy/patients/")
      .then((res) => setPatients(res.data ?? []))
      .catch((e: any) => setError(e?.message || "Could not load the patient list."));
  }, [user?.role]);

  if (user?.role === "patient") return <Navigate to="/physiotherapy" replace />;

  function update(key: string, value: string) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "date_of_birth" && !current.age) next.age = ageFromIso(value);
      return next;
    });
  }

  function choosePatient(value: string) {
    const chosen = patients.find((p) => String(p.id) === value);
    setForm((current) => ({
      ...current,
      patient_id: value,
      full_name:
        current.full_name || `${chosen?.first_name ?? ""} ${chosen?.last_name ?? ""}`.trim(),
      guardian_phone: current.guardian_phone || chosen?.phone || "",
      date_of_birth: current.date_of_birth || chosen?.profile?.date_of_birth?.slice(0, 10) || "",
      sex: current.sex || (chosen?.profile?.gender === "male" ? "male" : chosen?.profile?.gender === "female" ? "female" : ""),
    }));
  }

  async function submit() {
    if (!form.patient_id) {
      notify("error", "Choose the child's existing patient account.");
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<any>("/physiotherapy/?action=register", form);
      notify("success", "Physiotherapy record registered.");
      navigate(`${staffBasePath(user?.role)}/${res.data.id}`);
    } catch (e: any) {
      notify("error", e?.message || "Could not register the physiotherapy record.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">Physiotherapy Clinic</p>
          <h1>Register patient</h1>
          <p>Register a child in the clinic, reusing the child's existing hospital registration.</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={staffBasePath(user?.role)} className="doctor-outline-button">
            <ArrowLeft size={16} /> Back to Physiotherapy Clinic
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {error && <p className="rch-hint">{error}</p>}
        <div className="rch-form-stack">
          <section className="rch-section">
            <div className="rch-section__head">
              <h3>Child patient</h3>
            </div>
            <div className="admin-field admin-field--wide">
              <label htmlFor="phy-patient">Existing patient account</label>
              <select id="phy-patient" value={form.patient_id ?? ""} onChange={(e) => choosePatient(e.target.value)}>
                <option value="">Choose a patient…</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.first_name} {p.last_name} · {p.username} {p.phone ? `· ${p.phone}` : ""}
                  </option>
                ))}
              </select>
            </div>
          </section>

          <section className="rch-section">
            <div className="rch-section__head">
              <h3>Child information</h3>
            </div>
            <div className="rch-form-grid">
              {REGISTER_FIELDS.map((field) => (
                <FieldInput
                  key={field.key}
                  field={field}
                  value={form[field.key]}
                  onChange={(value) => update(field.key, value)}
                  idPrefix="phy-register"
                />
              ))}
            </div>
          </section>

          <div className="rch-form__foot">
            <small>Registration opens the child's Physiotherapy Clinic record.</small>
            <Button type="button" loading={saving} onClick={() => void submit()}>
              <Plus size={16} /> Register record
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------ detail record ----------------------------- */

export function PhysiotherapyDetailScreen({ basePath }: { basePath: string }) {
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useToast();
  const id = Number(params.id);
  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [childForm, setChildForm] = useState<Record<string, string>>({});
  const [savingChild, setSavingChild] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/physiotherapy/", { id: String(id) });
        setRequest(res.data);
      } catch (e: any) {
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || "Could not load the physiotherapy record.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id, navigate, basePath]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!request?.child) {
      setChildForm({});
      return;
    }
    const next: Record<string, string> = {};
    for (const field of [...ONE_TIME_INFO_FIELDS, ...RECORD_FIELDS]) {
      const value = request.child[field.key];
      next[field.key] =
        value === null || value === undefined
          ? ""
          : field.kind === "date"
            ? String(value).slice(0, 10)
            : String(value);
    }
    // Autofill the attending physiotherapist and the sequential clinic
    // registration number when they were not recorded yet.
    if (!next.healthcare_worker_name) next.healthcare_worker_name = physiotherapistName(request, user);
    if (!next.professional_registration_number) {
      next.professional_registration_number = clinicRegistrationNumber(request);
    }
    setChildForm(next);
  }, [request, user]);

  useRealtimeSync({
    refresh: () => {
      void load(true);
    },
    events: ["platform.data.updated"],
    resources: ["physiotherapy"],
  });

  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || "Could not load the physiotherapy record."} onRetry={() => void load()} />
      </div>
    );
  }

  const child = request.child;
  const editable = request.status === "accepted";
  // After the first save the whole child information and assessment lives on
  // its own page; only the card link stays on the record.
  const infoSaved = Boolean(child?.info_saved_at);
  const visibleFields = [...ONE_TIME_INFO_FIELDS, ...RECORD_FIELDS];

  async function post(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const res = await apiPost<any>(`/physiotherapy/?action=${action}`, { id, ...extra });
      if (action === "delete") {
        navigate(basePath);
        return null;
      }
      if (res?.data) setRequest(res.data);
      return res?.data;
    } catch (e: any) {
      notify("error", e?.message || "Could not update the physiotherapy record.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveChild() {
    setSavingChild(true);
    try {
      const payload = Object.fromEntries(
        visibleFields.map((field) => [field.key, childForm[field.key] ?? ""])
      );
      await post("update_child", payload);
      notify("success", "Physiotherapy record saved.");
    } finally {
      setSavingChild(false);
    }
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">Physiotherapy record #{request.id}</p>
          <h1>{patientName(request)}</h1>
          <p>
            {request.child?.patient_ref ? `Hospital no: ${request.child.patient_ref} · ` : ""}
            {request.status}
          </p>
        </div>
        <div className="doctor-header-actions">
          <Link to={basePath} className="doctor-outline-button">
            <ArrowLeft size={16} /> Back to Physiotherapy Clinic
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {!child ? (
          <p className="rch-empty">No child information recorded yet.</p>
        ) : (
          <div className="rch-form-stack">
            <section className="rch-section">
              <div className="rch-section__head">
                <h3>Child information and physiotherapy assessment</h3>
              </div>
              {infoSaved && (
                <Link
                  to={`${basePath}/${request.id}/info`}
                  className="rch-clinic-row rch-details-link"
                  style={{ marginBottom: 10 }}
                >
                  <ClipboardCheck size={18} />
                  <div className="rch-clinic-row__main">
                    <strong>Child information</strong>
                    <small>{child.full_name || "Identity, background and first assessment"}</small>
                  </div>
                  <span className="rch-hint">View detail</span>
                  <ChevronRight size={16} />
                </Link>
              )}
              {editable &&
                !infoSaved &&
                (
                <>
                  <div className="rch-form-grid">
                    {visibleFields.map((field) => (
                      <FieldInput
                        key={field.key}
                        field={field}
                        value={childForm[field.key]}
                        onChange={(value) => setChildForm((current) => ({ ...current, [field.key]: value }))}
                        idPrefix="phy-child"
                      />
                    ))}
                  </div>
                  <div className="rch-form__foot">
                    <small>The child's information and assessment are saved together.</small>
                    <Button type="button" loading={savingChild} onClick={() => void saveChild()}>
                      <Save size={16} /> Save record
                    </Button>
                  </div>
                </>
                )}
              {!editable && !infoSaved && (
                <>
                  {request.status === "pending" && (
                    <div className="rch-notice rch-notice--pending">
                      <div>
                        <strong>This child is not registered in the clinic yet.</strong>
                        <p>Register the patient to start editing the record.</p>
                        <Button style={{ marginTop: 8 }} loading={busy} onClick={() => void post("accept")}>
                          Register patient
                        </Button>
                      </div>
                    </div>
                  )}
                  <RecordGrid fields={visibleFields} data={child} />
                </>
              )}
            </section>

            {(["plan", "session", "progress", "equipment", "appointment"] as const).map((kind) => (
              <Link
                key={kind}
                to={`${basePath}/${request.id}/${SUB_PAGES[kind]}`}
                className="rch-clinic-row rch-details-link"
              >
                <ClipboardCheck size={18} />
                <div className="rch-clinic-row__main">
                  <strong>{SUB_TITLES[kind]}</strong>
                  <small>{SUB_SUMMARY[kind](child[SUB_KEYS[kind]] ?? [])}</small>
                </div>
                <span className="rch-hint">View detail</span>
                <ChevronRight size={16} />
              </Link>
            ))}
          </div>
        )}

        <div
          className="rch-actions"
          style={{ marginTop: 14, flexDirection: "column", alignItems: "flex-start" }}
        >
          {request.status === "accepted" && (
            <Button variant="secondary" loading={busy} onClick={() => void post("complete")}>
              Complete care
            </Button>
          )}
          <Button
            variant="secondary"
            loading={busy}
            onClick={() => {
              if (window.confirm("Delete this physiotherapy record?")) void post("delete");
            }}
          >
            Delete
          </Button>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------ child information ------------------------- */

/**
 * The one-time child information, kept on its own page once the first
 * assessment is saved. It stays editable while the record is accepted.
 */
export function PhysiotherapyInfoScreen({
  basePath,
  readOnly,
}: {
  basePath: string;
  /** Patient view: no editing controls. */
  readOnly?: boolean;
}) {
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useToast();
  const id = Number(params.id);
  const [request, setRequest] = useState<any>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiGet<any>("/physiotherapy/", { id: String(id) });
      setRequest(res.data);
    } catch (e: any) {
      if (e?.status === 404) navigate(basePath, { replace: true });
      else setError(e?.message || "Could not load the physiotherapy record.");
    } finally {
      setLoading(false);
    }
  }, [id, navigate, basePath]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!request?.child) return;
    const next: Record<string, string> = {};
    for (const field of [...ONE_TIME_INFO_FIELDS, ...RECORD_FIELDS]) {
      const value = request.child[field.key];
      next[field.key] =
        value === null || value === undefined
          ? ""
          : field.kind === "date"
            ? String(value).slice(0, 10)
            : String(value);
    }
    // Same autofill as the assessment form: the attending physiotherapist and
    // the sequential clinic registration number.
    if (!next.healthcare_worker_name) next.healthcare_worker_name = physiotherapistName(request, user);
    if (!next.professional_registration_number) {
      next.professional_registration_number = clinicRegistrationNumber(request);
    }
    setForm(next);
  }, [request, user]);

  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || "Could not load the physiotherapy record."} onRetry={() => void load()} />
      </div>
    );
  }

  const child = request.child;
  const editable = request.status === "accepted" && !readOnly;

  async function save() {
    setSaving(true);
    try {
      const payload = Object.fromEntries(
        [...ONE_TIME_INFO_FIELDS, ...RECORD_FIELDS].map((field) => [field.key, form[field.key] ?? ""])
      );
      const res = await apiPost<any>("/physiotherapy/?action=update_child", { id, ...payload });
      if (res?.data) setRequest(res.data);
      notify("success", "Child information saved.");
    } catch (e: any) {
      notify("error", e?.message || "Could not save the child information.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">Physiotherapy record #{request.id}</p>
          <h1>Child information</h1>
          <p>{patientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={readOnly ? basePath : `${basePath}/${request.id}`} className="doctor-outline-button">
            <ArrowLeft size={16} /> {readOnly ? "Back" : "Back to record"}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {!child ? (
          <p className="rch-empty">No child information recorded yet.</p>
        ) : editable ? (
          <>
            <div className="rch-form-grid">
              {[...ONE_TIME_INFO_FIELDS, ...RECORD_FIELDS].map((field) => (
                <FieldInput
                  key={field.key}
                  field={field}
                  value={form[field.key]}
                  onChange={(value) => setForm((current) => ({ ...current, [field.key]: value }))}
                  idPrefix="phy-info"
                />
              ))}
            </div>
            <div className="rch-form__foot">
              <small>Identity, background, assessment and the worker signature.</small>
              <Button type="button" loading={saving} onClick={() => void save()}>
                <Save size={16} /> Save information
              </Button>
            </div>
          </>
        ) : (
          <RecordGrid fields={[...ONE_TIME_INFO_FIELDS, ...RECORD_FIELDS]} data={child} />
        )}
      </Card>
    </div>
  );
}

/* ------------------------------ sub-records ------------------------------- */

/**
 * One sub-record page of a child (treatment plan, session records, progress
 * monitoring, equipment or appointments): all saved data, Delete and the add
 * form. The record page only shows a summary card linking here.
 */
export function PhysiotherapySubScreen({
  basePath,
  readOnly,
}: {
  basePath: string;
  /** Patient view: no editing controls. */
  readOnly?: boolean;
}) {
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useToast();
  const id = Number(params.id);
  const kind = PAGE_KINDS[String(params.kind ?? "")] ?? "";
  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiGet<any>("/physiotherapy/", { id: String(id) });
      setRequest(res.data);
    } catch (e: any) {
      if (e?.status === 404) navigate(basePath, { replace: true });
      else setError(e?.message || "Could not load the physiotherapy record.");
    } finally {
      setLoading(false);
    }
  }, [id, navigate, basePath]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!kind) return <Navigate to={`${basePath}/${id}`} replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || "Could not load the physiotherapy record."} onRetry={() => void load()} />
      </div>
    );
  }

  const child = request.child;
  const editable = request.status === "accepted" && !readOnly;

  async function post(action: string, extra: Record<string, unknown> = {}) {
    try {
      const res = await apiPost<any>(`/physiotherapy/?action=${action}`, { id, ...extra });
      if (res?.data) setRequest(res.data);
    } catch (e: any) {
      notify("error", e?.message || "Could not update the record.");
    }
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">Physiotherapy record #{request.id}</p>
          <h1>{SUB_TITLES[kind]}</h1>
          <p>{patientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={readOnly ? basePath : `${basePath}/${request.id}`} className="doctor-outline-button">
            <ArrowLeft size={16} /> {readOnly ? "Back" : "Back to record"}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {!child ? (
          <p className="rch-empty">No child information recorded yet.</p>
        ) : (
          <SubRecordSection
            title={SUB_TITLES[kind]}
            fields={SUB_FIELDS[kind].map((field) =>
              kind === "session" && field.key === "plan_id"
                ? { ...field, options: (child.plans ?? []).map((plan: any) => String(plan.id)) }
                : field
            )}
            rows={child[SUB_KEYS[kind]] ?? []}
            defaults={subDefaults(kind, request, child, user)}
            readOnly={!editable}
            onAdd={editable ? (data) => post("add_sub", { kind, ...data }) : undefined}
            onDelete={editable ? (subId) => post("delete_sub", { kind, sub_id: subId }) : undefined}
          />
        )}
      </Card>
    </div>
  );
}

/* ------------------------------ patient view ------------------------------ */

export function PhysiotherapyPatientScreen() {
  const { user } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (user?.role !== "patient") return;
    setLoading(true);
    setError("");
    try {
      const res = await apiGet<any[]>("/physiotherapy/");
      setItems(res.data ?? []);
    } catch (e: any) {
      setError(e?.message || "Could not load your physiotherapy records.");
    } finally {
      setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeSync({
    refresh: () => {
      void load();
    },
    events: ["platform.data.updated"],
    resources: ["physiotherapy"],
  });

  if (user && user.role !== "patient") return <Navigate to={staffBasePath(user.role)} replace />;
  if (loading) {
    return (
      <div className="page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page">
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">Physiotherapy Clinic</p>
          <h1>My physiotherapy records</h1>
          <p>Your child's clinic records from the Physiotherapy Clinic.</p>
        </div>
      </div>

      {items.length === 0 && (
        <Card className="rch-patient-empty">
          <EmptyState
            title="Not registered yet"
            description="A physiotherapist or clinic staff registers your child. The records appear here afterwards."
          />
        </Card>
      )}

      {items.map((r) => (
        <Card key={r.id} className="admin-table-card">
          <div className="rch-form-stack">
            <section className="rch-section">
              <div className="rch-section__head">
                <span className="rch-section__letter">
                  <Activity size={15} />
                </span>
                <h3>Physiotherapy record #{r.id}</h3>
                <StatusBadge status={r.status} />
              </div>
              {r.status === "pending" ? (
                <p className="rch-hint">
                  The clinic is completing the registration. The record appears once it is accepted.
                </p>
              ) : r.child ? (
                <div className="rch-form-stack">
                  {/* Same summary cards as the clinic record, view only. */}
                  <Link
                    to={`/physiotherapy/${r.id}/info`}
                    className="rch-clinic-row rch-details-link"
                  >
                    <ClipboardCheck size={18} />
                    <div className="rch-clinic-row__main">
                      <strong>Child information and physiotherapy assessment</strong>
                      <small>{r.child.full_name || "Identity, background and assessment"}</small>
                    </div>
                    <span className="rch-hint">View detail</span>
                    <ChevronRight size={16} />
                  </Link>
                  {(["plan", "session", "progress", "equipment", "appointment"] as const).map((kind) => (
                    <Link
                      key={kind}
                      to={`/physiotherapy/${r.id}/${SUB_PAGES[kind]}`}
                      className="rch-clinic-row rch-details-link"
                    >
                      <ClipboardCheck size={18} />
                      <div className="rch-clinic-row__main">
                        <strong>{SUB_TITLES[kind]}</strong>
                        <small>{SUB_SUMMARY[kind](r.child[SUB_KEYS[kind]] ?? [])}</small>
                      </div>
                      <span className="rch-hint">View detail</span>
                      <ChevronRight size={16} />
                    </Link>
                  ))}
                </div>
              ) : null}
            </section>
          </div>
        </Card>
      ))}
    </div>
  );
}
