/**
 * ANC-RCH4 registration wizard (/rch/new → /rch/new/2 … /rch/new/5) and the
 * /rch entry redirect.
 *
 * Staff (doctor, coordinator, admin) register a pregnant mother step by step:
 *   1. Clinic registration (patient, ANC number, visit number/date, facility)
 *   2. Mother's personal information
 *   3. Obstetric history
 *   4. Current pregnancy assessment
 *   5. Initial physical examination
 * A step advances automatically once its required fields are filled (a
 * Continue button covers the optional steps); the final step registers the
 * request + RCH4 record and opens the record's laboratory section.
 * Patients are sent to their own MCH Clinic screens.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Search } from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { Button, Card } from "../components/ui";
import { useSession, useToast } from "../state/app-context";
import { rchDay } from "./rch-shared";

/** /rch → the signed-in user's RCH home. */
export function RchHomeRedirect() {
  const { user } = useSession();
  // RequireSession already sends guests to /login.
  if (!user) return null;
  if (user.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (user.role === "doctor") return <Navigate to="/doctor/rch" replace />;
  if (user.role === "coordinator") return <Navigate to="/coordinator/rch" replace />;
  if (user.role === "admin") return <Navigate to="/admin/rch" replace />;
  return <Navigate to="/dashboard" replace />;
}

interface PatientOption {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  profile?: { date_of_birth?: string | null } | null;
}

type FieldKind = "text" | "number" | "date" | "select" | "textarea";
interface WizardField {
  key: string;
  kind?: FieldKind;
  step?: string;
  wide?: boolean;
  options?: string[];
  placeholderKey?: string;
}

const MARITAL_STATUSES = ["single", "married", "divorced", "widowed", "separated"];

/** Fields rendered on each step (the patient picker leads step 1). */
const STEP_FIELDS: Record<number, WizardField[]> = {
  1: [
    { key: "anc_number" },
    { key: "visit_number", kind: "number", step: "1" },
    { key: "visit_date", kind: "date" },
    { key: "clinic_facility", wide: true },
  ],
  2: [
    { key: "full_name" },
    { key: "date_of_birth", kind: "date" },
    { key: "age", kind: "number", step: "1" },
    { key: "phone" },
    { key: "marital_status", kind: "select", options: MARITAL_STATUSES },
    { key: "residential_address", wide: true },
  ],
  3: [
    { key: "gravida", kind: "number", step: "1" },
    { key: "para", kind: "number", step: "1" },
    { key: "abortions", kind: "number", step: "1" },
    { key: "living_children", kind: "number", step: "1" },
    { key: "lmp", kind: "date" },
    { key: "last_delivery_date", kind: "date" },
    { key: "previous_complications", kind: "textarea", wide: true },
  ],
  4: [
    { key: "gestational_age_weeks", kind: "number", step: "1" },
    { key: "trimester", kind: "select", options: ["first", "second", "third"] },
    { key: "edd", kind: "date" },
    { key: "pregnancy_type", kind: "select", options: ["singleton", "multiple"] },
  ],
  5: [
    { key: "blood_pressure" },
    { key: "weight_kg", kind: "number", step: "0.1" },
    { key: "height_cm", kind: "number", step: "0.1" },
    { key: "temperature", kind: "number", step: "0.1" },
    { key: "pulse", kind: "number", step: "1" },
    { key: "muac", kind: "number", step: "0.1" },
    { key: "general_findings", kind: "textarea", wide: true },
  ],
};

/**
 * Required fields per step (the user's * markers). Steps 3–5 are optional
 * and use the Continue button.
 */
const REQUIRED_BY_STEP: Record<number, string[]> = {
  1: ["patient_id", "anc_number", "visit_date"],
  2: ["full_name", "phone"],
  3: [],
  4: [],
  5: [],
};

const STEP_COUNT = 5;

/** Every field rendered on a step (step 1 also carries the patient picker). */
const STEP_KEYS: Record<number, string[]> = {
  1: ["patient_id", ...STEP_FIELDS[1].map((field) => field.key)],
  2: STEP_FIELDS[2].map((field) => field.key),
  3: STEP_FIELDS[3].map((field) => field.key),
  4: STEP_FIELDS[4].map((field) => field.key),
  5: STEP_FIELDS[5].map((field) => field.key),
};

const OPTION_LABEL_KEYS: Record<string, string> = {
  "marital_status:single": "rch.options.maritalSingle",
  "marital_status:married": "rch.options.maritalMarried",
  "marital_status:divorced": "rch.options.maritalDivorced",
  "marital_status:widowed": "rch.options.maritalWidowed",
  "marital_status:separated": "rch.options.maritalSeparated",
  "trimester:first": "rch.options.trimesterFirst",
  "trimester:second": "rch.options.trimesterSecond",
  "trimester:third": "rch.options.trimesterThird",
  "pregnancy_type:singleton": "rch.options.singleton",
  "pregnancy_type:multiple": "rch.options.multiple",
};

/** Server-side ranges, mirrored so an incomplete step never auto-advances. */
const NUMBER_RANGES: Record<string, [number, number]> = {
  visit_number: [1, 99],
  age: [0, 120],
  gravida: [0, 30],
  para: [0, 30],
  abortions: [0, 30],
  living_children: [0, 30],
  gestational_age_weeks: [0, 60],
  weight_kg: [1, 400],
  height_cm: [30, 250],
  temperature: [20, 45],
  pulse: [20, 250],
  muac: [5, 50],
};

function isValidDateText(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function fieldComplete(field: WizardField, value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  if (field.kind === "date") return isValidDateText(text);
  if (field.kind === "number") {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return false;
    const range = NUMBER_RANGES[field.key];
    if (range && (parsed < range[0] || parsed > range[1])) return false;
  }
  if (field.kind === "select" && !(field.options ?? []).includes(text)) return false;
  return true;
}

/**
 * Is the step completely and validly filled? Only then does the wizard move
 * on by itself: every field needs a real value (a parseable date, an
 * in-range number, an offered select option), not just a non-empty string.
 */
export function wizardStepComplete(step: number, form: Record<string, string>): boolean {
  return (STEP_KEYS[step] ?? []).every((key) => {
    if (key === "patient_id") return /^\d+$/.test(String(form.patient_id ?? "").trim());
    const field = STEP_FIELDS[step]?.find((item) => item.key === key);
    return field
      ? fieldComplete(field, form[key] ?? "")
      : Boolean(String(form[key] ?? "").trim());
  });
}

function ageFromIso(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const delta = now.getUTCMonth() + 1 - month;
  if (delta < 0 || (delta === 0 && now.getUTCDate() < day)) age -= 1;
  return age >= 0 && age <= 130 ? String(age) : "";
}

export function RchRegisterScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams();
  const { user } = useSession();
  const { notify } = useToast();

  const rawStep = Number(params["*"] ?? "");
  const step = Number.isInteger(rawStep) && rawStep >= 2 && rawStep <= STEP_COUNT ? rawStep : 1;

  const storageKey = user ? `medibook:rch-register:${user.id}` : "";
  const [form, setForm] = useState<Record<string, string>>(() => {
    if (!storageKey) return { visit_number: "1" };
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}");
      return { visit_number: "1", ...(saved && typeof saved === "object" ? saved : {}) };
    } catch {
      return { visit_number: "1" };
    }
  });
  // The step on which the user just changed something: only a change can
  // trigger the automatic step advance (never the initial mount/prefill).
  const [touchedStep, setTouchedStep] = useState<number | null>(null);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [patientsLoading, setPatientsLoading] = useState(true);
  const [patientSearch, setPatientSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const isStaff = !!user && user.role !== "patient";

  useEffect(() => {
    if (!storageKey) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(form));
    } catch {
      // Storage is best effort; the wizard still works in memory.
    }
  }, [form, storageKey]);

  const loadPatients = useCallback(async () => {
    if (!isStaff) return;
    setPatientsLoading(true);
    try {
      const res = await apiGet<PatientOption[]>("/rch/patients/");
      setPatients(res.data ?? []);
    } catch (e: any) {
      setError(e?.message || t("rch.registerPatientsError"));
    } finally {
      setPatientsLoading(false);
    }
  }, [isStaff, t]);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) =>
      [p.first_name, p.last_name, p.username, p.phone ?? ""].join(" ").toLowerCase().includes(q)
    );
  }, [patients, patientSearch]);

  function update(key: string, value: string) {
    setTouchedStep(step);
    setForm((current) => {
      const next = { ...current, [key]: value };
      // Derive age from the date of birth while age is still empty.
      if (key === "date_of_birth" && !current.age) next.age = ageFromIso(value);
      return next;
    });
  }

  function choosePatient(value: string) {
    const chosen = patients.find((p) => String(p.id) === value);
    setTouchedStep(step);
    setForm((current) => ({
      ...current,
      patient_id: value,
      full_name:
        current.full_name ||
        `${chosen?.first_name ?? ""} ${chosen?.last_name ?? ""}`.trim(),
      phone: current.phone || chosen?.phone || "",
      date_of_birth: current.date_of_birth || rchDay(chosen?.profile?.date_of_birth),
    }));
  }

  function firstMissing(target: number): string | null {
    for (let s = 1; s <= target; s += 1) {
      for (const key of REQUIRED_BY_STEP[s] ?? []) {
        if (!String(form[key] ?? "").trim()) return t("rch.wizard.missingRequired");
      }
    }
    return null;
  }

  function goNext() {
    const missing = firstMissing(step);
    if (missing) {
      setError(missing);
      return;
    }
    setError("");
    if (step < STEP_COUNT) navigate(`/rch/new/${step + 1}`);
  }

  // Automatic advance: after a change, once the step is fully filled, move
  // on without a confirm button. The final step registers explicitly.
  useEffect(() => {
    if (touchedStep !== step || step >= STEP_COUNT) return;
    if (!wizardStepComplete(step, form)) return;
    const timer = setTimeout(() => navigate(`/rch/new/${step + 1}`), 900);
    return () => clearTimeout(timer);
  }, [form, step, touchedStep, navigate]);

  async function submit() {
    const missing = firstMissing(STEP_COUNT);
    if (missing) {
      setError(missing);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await apiPost<any>("/rch/?action=register", {
        patient_id: Number(form.patient_id),
        anc_number: form.anc_number,
        visit_number: form.visit_number,
        visit_date: form.visit_date,
        clinic_facility: form.clinic_facility,
        full_name: form.full_name,
        date_of_birth: form.date_of_birth,
        age: form.age,
        phone: form.phone,
        marital_status: form.marital_status,
        residential_address: form.residential_address,
        gravida: form.gravida,
        para: form.para,
        abortions: form.abortions,
        living_children: form.living_children,
        lmp: form.lmp,
        last_delivery_date: form.last_delivery_date,
        previous_complications: form.previous_complications,
        gestational_age_weeks: form.gestational_age_weeks,
        trimester: form.trimester,
        edd: form.edd,
        pregnancy_type: form.pregnancy_type,
        blood_pressure: form.blood_pressure,
        weight_kg: form.weight_kg,
        height_cm: form.height_cm,
        temperature: form.temperature,
        pulse: form.pulse,
        muac: form.muac,
        general_findings: form.general_findings,
      });
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      notify("success", t("rch.wizard.registered", { id: res?.data?.id ?? "" }));
      // The record home shows the registered mother and the 6–9 section links.
      navigate(`/rch/${res.data.id}`);
    } catch (e: any) {
      setError(e?.message || t("rch.registerError"));
    } finally {
      setSaving(false);
    }
  }

  // The register form is a staff tool; patients request for themselves.
  if (user?.role === "patient") return <Navigate to="/mch-clinic/request" replace />;
  // A later step without the earlier data (fresh tab, cleared storage) starts over.
  if (step > 1 && !form.patient_id) return <Navigate to="/rch/new" replace />;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.wizard.title")}</h1>
          <p>{t("rch.wizard.subtitle")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/rch" className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToRch")}
          </Link>
        </div>
      </div>

      <Card className="admin-form-card">
        <div className="rch-tabs" role="tablist" aria-label={t("rch.wizard.progressLabel")}>
          {Array.from({ length: STEP_COUNT }, (_, index) => index + 1).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={step === id}
              className={`rch-tab${step === id ? " rch-tab--active" : ""}`}
              onClick={() => {
                if (id < step) navigate(id === 1 ? "/rch/new" : `/rch/new/${id}`);
              }}
            >
              {id}. {t(`rch.wizard.step${id}`)}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (step < STEP_COUNT) goNext();
            else void submit();
          }}
          className="admin-form-grid"
        >
          {step === 1 && (
            <>
              <div className="admin-field admin-field--wide">
                <label htmlFor="rchPatientSearch">{t("rch.searchPatient")}</label>
                <div className="admin-search">
                  <Search size={16} />
                  <input
                    id="rchPatientSearch"
                    type="search"
                    value={patientSearch}
                    placeholder={t("rch.searchPatientPlaceholder")}
                    onChange={(e) => setPatientSearch(e.target.value)}
                  />
                </div>
              </div>
              <div className="admin-field admin-field--wide">
                <label htmlFor="rchPatient">{t("rch.selectPatient")} *</label>
                <select
                  id="rchPatient"
                  value={form.patient_id ?? ""}
                  onChange={(e) => choosePatient(e.target.value)}
                  required
                >
                  <option value="">
                    {patientsLoading ? t("rch.loadingPatients") : t("rch.selectPatientPlaceholder")}
                  </option>
                  {filteredPatients.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {`${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.username} · {p.username}
                    </option>
                  ))}
                </select>
                {!patientsLoading && filteredPatients.length === 0 && (
                  <small>{t("rch.noPatients")}</small>
                )}
              </div>
            </>
          )}

          {STEP_FIELDS[step].map((field) => (
            <WizardFieldInput
              key={field.key}
              field={field}
              value={form[field.key] ?? ""}
              onChange={(value) => update(field.key, value)}
            />
          ))}

          {error && <p className="form-note form-note--error admin-field--wide">{error}</p>}

          <div className="admin-form-actions admin-field--wide">
            {step > 1 && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate(step === 2 ? "/rch/new" : `/rch/new/${step - 1}`)}
              >
                {t("rch.wizard.back")}
              </Button>
            )}
            <Button type="submit" loading={saving}>
              {step < STEP_COUNT ? t("rch.wizard.continue") : t("rch.wizard.register")}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

function WizardFieldInput({
  field,
  value,
  onChange,
}: {
  field: WizardField;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const id = `rch-wizard-${field.key}`;
  const className = `admin-field${field.wide ? " admin-field--wide" : ""}`;
  const required = ["anc_number", "visit_date", "full_name", "phone"].includes(field.key);
  const label = `${t(`rch.fields.${field.key}`)}${required ? " *" : ""}`;

  if (field.kind === "textarea") {
    return (
      <div className={className}>
        <label htmlFor={id}>{label}</label>
        <textarea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (field.kind === "select") {
    return (
      <div className={className}>
        <label htmlFor={id}>{label}</label>
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("rch.selectPlaceholder")}</option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {t(OPTION_LABEL_KEYS[`${field.key}:${option}`] ?? option)}
            </option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={field.kind === "date" ? "date" : field.kind === "number" ? "number" : "text"}
        inputMode={field.kind === "number" ? "decimal" : undefined}
        step={field.step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
