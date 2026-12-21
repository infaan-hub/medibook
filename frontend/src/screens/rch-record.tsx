/**
 * RCH4 record workspace for one registered mother.
 *
 *   /rch/:id          mother-information hub: the A–D card is always shown and,
 *                     until sections 6–9 are filled, the buttons to continue
 *                     care; once they are all filled the MCH Clinic card opens.
 *   /rch/:id/mif      the full mother-information card.
 *   /rch/:id/lab|med|plan|doc   section forms feeding the RCH4 card.
 *   /rch/:id/mch      the Clinic MCH card, available when 6–9 are filled.
 *
 * Only staff may edit; patients are sent to their own MCH Clinic screens.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, Download, FileText, Save } from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { downloadRchCard, viewRchCard } from "../api/reports";
import { Button, Card, ErrorState, Skeleton } from "../components/ui";
import { useSession, useToast } from "../state/app-context";
import { RchRecordEditor, rchDay, rchPatientName, rchStatusLabel } from "./rch-shared";

const SECTIONS = ["lab", "med", "plan", "doc"] as const;
type Section = (typeof SECTIONS)[number];

const LAB_STATUSES = ["not_done", "pending", "done"] as const;

const LAB_TESTS: Array<{
  key: string;
  statusKey: string;
  kind?: "number" | "textarea";
  step?: string;
  extraKey?: string;
}> = [
  { key: "lab_haemoglobin", statusKey: "haemoglobin_status", kind: "number", step: "0.1" },
  { key: "blood_group", statusKey: "blood_group_status", extraKey: "rhesus_factor" },
  { key: "hiv", statusKey: "hiv_status" },
  { key: "syphilis", statusKey: "syphilis_status" },
  { key: "hepatitis_b", statusKey: "hepatitis_b_status" },
  { key: "malaria_rdt", statusKey: "malaria_status" },
  { key: "urinalysis", statusKey: "urine_status", kind: "textarea" },
  { key: "blood_glucose", statusKey: "blood_glucose_status", kind: "number", step: "0.1" },
];

const MED_FIELDS: Array<{ key: string; labelKey: string; options: string[] }> = [
  { key: "iron_supplements", labelKey: "rch.med.ironFolic", options: ["Given", "Not given", "Pending"] },
  { key: "iptp_sp", labelKey: "rch.med.iptp", options: ["Given", "Not given", "Not due"] },
  { key: "tt_vaccination", labelKey: "rch.med.tt", options: ["Not given", "TT1", "TT2", "TT3", "TT4", "TT5"] },
];

const SUMMARY_KEYS = [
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

const DATE_KEYS = new Set(["date_of_birth", "lmp", "edd", "last_delivery_date", "next_anc_date"]);

function asText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

/** Has this RCH4 section been filled (any of its fields carries data)? */
function sectionFilled(record: any, section: Section): boolean {
  if (!record) return false;
  if (section === "lab") {
    return LAB_TESTS.some(
      (test) => record[test.key] || record[test.statusKey] || (test.extraKey && record[test.extraKey])
    );
  }
  if (section === "med") {
    return MED_FIELDS.some((field) => record[field.key]) || Boolean(record.other_medication);
  }
  if (section === "plan") {
    return Boolean(
      record.doctor_assessment ||
        record.advice_health_education ||
        record.referral_required ||
        record.referral_details ||
        record.next_anc_date
    );
  }
  return Boolean(
    record.healthcare_worker_name ||
      record.professional_registration_number ||
      record.clinical_notes
  );
}

export function RchRecordScreen() {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useToast();

  const id = Number(params.id);
  const raw = String(params["*"] ?? "").split("/")[0];
  // /rch/:id is the mother-information hub; /rch/:id/<section> edits one of
  // the RCH4 sections (6–9), /mif is the mother card and /mch the MCH card.
  const section: Section | null = (SECTIONS as readonly string[]).includes(raw)
    ? (raw as Section)
    : null;
  const isMotherCard = raw === "mif";
  const isMchCard = raw === "mch";

  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiGet<any>("/rch/", { id: String(id) });
      setRequest(res.data);
    } catch (e: any) {
      setError(e?.message || t("rch.recordLoadError"));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const record = request?.record;

  useEffect(() => {
    if (!record) return;
    const next: Record<string, string> = {};
    for (const field of [
      ...LAB_TESTS.flatMap((test) => [test.key, test.statusKey, ...(test.extraKey ? [test.extraKey] : [])]),
      ...MED_FIELDS.map((field) => field.key),
      "other_medication",
      "doctor_assessment",
      "advice_health_education",
      "referral_details",
      "next_anc_date",
      "healthcare_worker_name",
      "professional_registration_number",
      "clinical_notes",
    ]) {
      next[field] = DATE_KEYS.has(field) ? rchDay(record[field]) : asText(record[field]);
    }
    next.referral_required = record.referral_required ? "yes" : "no";
    if (!next.healthcare_worker_name && user) {
      next.healthcare_worker_name = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim();
    }
    setForm(next);
  }, [record, user]);

  function update(key: string, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    try {
      // yes/no radio → boolean for the API.
      await apiPost<any>("/rch/?action=update_record", {
        id,
        ...form,
        referral_required: form.referral_required === "yes",
      });
      notify("success", t("rch.recordSaved"));
      // A filled section returns to the record home, where the mother's
      // information is always shown together with sections 6–9.
      navigate(`/rch/${id}`);
    } catch (e: any) {
      notify("error", e?.message || t("rch.recordSaveError"));
    } finally {
      setSaving(false);
    }
  }

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(id) || id <= 0) return <Navigate to="/rch" replace />;
  if (raw && !section && !isMotherCard && !isMchCard) return <Navigate to={`/rch/${id}`} replace />;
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
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  const allCareFilled = SECTIONS.every((item) => sectionFilled(record, item));
  // The MCH card only exists once sections 6–9 are all filled.
  if (isMchCard && !allCareFilled) return <Navigate to={`/rch/${id}`} replace />;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{rchPatientName(request)}</h1>
          <p>
            {t("rch.caseNumber", { id: request.id })} · {t("rch.fields.anc_number")}:{" "}
            {record?.anc_number || t("rch.notRecorded")} · {rchStatusLabel(request.status, t)}
          </p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/rch" className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToRch")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {section && (
          <div className="rch-tabs" role="tablist" aria-label={t("rch.recordSections")}>
            {SECTIONS.map((item) => (
              <Link
                key={item}
                to={`/rch/${id}/${item}`}
                role="tab"
                aria-selected={section === item}
                className={`rch-tab${section === item ? " rch-tab--active" : ""}`}
              >
                {t(`rch.recordSection.${item}`)}
              </Link>
            ))}
          </div>
        )}

        {isMchCard ? (
          <MchClinicCard request={request} />
        ) : isMotherCard ? (
          <MotherInformationCard
            request={request}
            editing={editing}
            onToggleEdit={() => setEditing((value) => !value)}
            onChanged={() => void load()}
          />
        ) : (
          <>
            {section ? (
              <>
                <section className="rch-section">
                  {section === "lab" && <LabForm form={form} update={update} />}
                  {section === "med" && <MedForm form={form} update={update} />}
                  {section === "plan" && <PlanForm form={form} update={update} />}
                  {section === "doc" && <DocForm form={form} update={update} />}
                </section>

                <div className="admin-form-actions">
                  <Button type="button" loading={saving} onClick={() => void save()}>
                    <Save size={16} /> {t("rch.saveRecord")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                {/* The mother's own card lives at /rch/:id/mif. */}
                <section className="rch-section">
                  <div className="rch-card-panel">
                    <div>
                      <h3>{t("rch.motherInformationCard")}</h3>
                      <p>{t("rch.motherCardDesc")}</p>
                    </div>
                    <div className="rch-card-panel__actions">
                      <Link to={`/rch/${id}/mif`} className="doctor-outline-button">
                        <FileText size={16} /> {t("rch.openMotherCard")}
                      </Link>
                    </div>
                  </div>
                </section>

                {allCareFilled ? (
              <section className="rch-section">
                <div className="rch-card-panel">
                  <div>
                    <h3>{t("rch.mchCardTitle")}</h3>
                    <p>{t("rch.mchCardDesc")}</p>
                  </div>
                  <div className="rch-card-panel__actions">
                    <Link to={`/rch/${id}/mch`} className="doctor-primary-button">
                      <FileText size={16} /> {t("rch.openMchCard")}
                    </Link>
                  </div>
                </div>
              </section>
            ) : (
              <section className="rch-section">
                <div className="rch-section__head">
                  <span className="rch-section__letter">6–9</span>
                  <h3>{t("rch.continueCare")}</h3>
                </div>
                <div className="rch-section-links">
                  {SECTIONS.map((item) => {
                    const filled = sectionFilled(record, item);
                    return (
                      <Link
                        key={item}
                        to={`/rch/${id}/${item}`}
                        className={`rch-section-link${filled ? " rch-section-link--filled" : ""}`}
                      >
                        <strong>{t(`rch.recordSection.${item}`)}</strong>
                        <small>{filled ? t("rch.sectionFilled") : t("rch.sectionNotFilled")}</small>
                      </Link>
                    );
                  })}
                </div>
              </section>
                )}
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

/* --------------------------- mother information --------------------------- */

/** The A–D mother card, editable in place, shown at /rch/:id/mif. */
function MotherInformationCard({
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
        <RchRecordEditor request={request} onChanged={onChanged} />
      ) : (
        <div className="rch-grid">
          {SUMMARY_KEYS.map((key) => (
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
                {DATE_KEYS.has(key) ? rchDay(record?.[key]) : asText(record?.[key]) || t("rch.notRecorded")}
              </strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------- MCH card --------------------------------- */

/**
 * The Clinic Maternal and Child Health card: the complete record (mother,
 * laboratory, medication, plan, worker confirmation) once sections 6–9 are
 * filled, with the official RCH4 card view/download.
 */
function MchClinicCard({ request }: { request: any }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const record = request.record ?? {};

  async function viewCard() {
    try {
      await viewRchCard(request.id);
    } catch (e: any) {
      notify("error", e?.message || t("rch.cardOpenError"));
    }
  }

  async function downloadCard() {
    try {
      await downloadRchCard(request.id);
    } catch (e: any) {
      notify("error", e?.message || t("rch.cardDownloadError"));
    }
  }

  const labRows = LAB_TESTS.map((test) => {
    const value =
      test.extraKey && record[test.extraKey]
        ? `${asText(record[test.key])} (${asText(record[test.extraKey])})`
        : asText(record[test.key]);
    const status = record[test.statusKey]
      ? t(`rch.options.labStatus.${record[test.statusKey]}`)
      : "";
    return {
      label: t(`rch.fields.${test.key}`),
      value: [value, status].filter(Boolean).join(" · "),
    };
  });
  const medRows = [
    ...MED_FIELDS.map((field) => ({
      label: t(field.labelKey),
      value: asText(record[field.key]),
    })),
    { label: t("rch.fields.other_medication"), value: asText(record.other_medication) },
  ];
  const planRows = [
    { label: t("rch.fields.doctor_assessment"), value: asText(record.doctor_assessment) },
    { label: t("rch.fields.advice_health_education"), value: asText(record.advice_health_education) },
    {
      label: t("rch.referralRequired"),
      value: record.referral_required ? t("rch.yes") : t("rch.no"),
    },
    { label: t("rch.fields.referral_details"), value: asText(record.referral_details) },
    { label: t("rch.fields.next_anc_date"), value: rchDay(record.next_anc_date) },
  ];
  const workerRows = [
    { label: t("rch.fields.healthcare_worker_name"), value: asText(record.healthcare_worker_name) },
    {
      label: t("rch.fields.professional_registration_number"),
      value: asText(record.professional_registration_number),
    },
    { label: t("rch.fields.clinical_notes"), value: asText(record.clinical_notes) },
  ];

  return (
    <div className="rch-record-view">
      <section className="rch-section">
        <div className="rch-section__head">
          <span className="rch-section__letter">MCH</span>
          <h3>{t("rch.mchCardTitle")}</h3>
        </div>
        <div className="rch-grid">
          {SUMMARY_KEYS.map((key) => (
            <div key={key} className={["residential_address", "general_findings"].includes(key) ? "rch-field--wide" : undefined}>
              <small>{t(`rch.fields.${key}`)}</small>
              <strong>{DATE_KEYS.has(key) ? rchDay(record[key]) : asText(record[key]) || t("rch.notRecorded")}</strong>
            </div>
          ))}
        </div>
      </section>

      <ReadOnlySection title={t("rch.recordSection.lab")} rows={labRows} />
      <ReadOnlySection title={t("rch.recordSection.med")} rows={medRows} />
      <ReadOnlySection title={t("rch.recordSection.plan")} rows={planRows} />
      <ReadOnlySection title={t("rch.recordSection.doc")} rows={workerRows} />

      <div className="rch-card-panel">
        <div>
          <h3>{t("rch.rch4CardTitle")}</h3>
          <p>{t("rch.rch4CardDesc")}</p>
        </div>
        <div className="rch-card-panel__actions">
          <Button type="button" onClick={() => void viewCard()}>
            <FileText size={16} /> {t("rch.viewCard")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => void downloadCard()}>
            <Download size={16} /> {t("rch.downloadCard")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ReadOnlySection({
  title,
  rows,
}: {
  title: string;
  rows: Array<{ label: string; value: string }>;
}) {
  const { t } = useTranslation();
  return (
    <section className="rch-section">
      <div className="rch-section__head">
        <h3>{title}</h3>
      </div>
      <div className="rch-grid">
        {rows.map((row) => (
          <div key={row.label} className="rch-field--wide">
            <small>{row.label}</small>
            <strong>{row.value || t("rch.notRecorded")}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------- lab ----------------------------------- */

function LabForm({
  form,
  update,
}: {
  form: Record<string, string>;
  update: (key: string, value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <h3>{t("rch.labTitle")}</h3>
      <p>{t("rch.labHint")}</p>
      <div className="rch-form-grid">
        {LAB_TESTS.map((test) => (
          <div key={test.key} className="rch-lab-row">
            <div className="admin-field">
              <label htmlFor={`rch-lab-${test.key}`}>{t(`rch.fields.${test.key}`)}</label>
              {test.kind === "textarea" ? (
                <textarea
                  id={`rch-lab-${test.key}`}
                  rows={2}
                  value={form[test.key] ?? ""}
                  onChange={(e) => update(test.key, e.target.value)}
                />
              ) : (
                <input
                  id={`rch-lab-${test.key}`}
                  type={test.kind === "number" ? "number" : "text"}
                  step={test.step}
                  value={form[test.key] ?? ""}
                  onChange={(e) => update(test.key, e.target.value)}
                />
              )}
            </div>
            {test.extraKey && (
              <div className="admin-field">
                <label htmlFor={`rch-lab-${test.extraKey}`}>{t(`rch.fields.${test.extraKey}`)}</label>
                <input
                  id={`rch-lab-${test.extraKey}`}
                  type="text"
                  value={form[test.extraKey] ?? ""}
                  onChange={(e) => update(test.extraKey!, e.target.value)}
                />
              </div>
            )}
            <div className="admin-field">
              <label htmlFor={`rch-lab-status-${test.statusKey}`}>{t(`rch.fields.${test.statusKey}`)}</label>
              <select
                id={`rch-lab-status-${test.statusKey}`}
                value={form[test.statusKey] ?? ""}
                onChange={(e) => update(test.statusKey, e.target.value)}
              >
                <option value="">{t("rch.selectPlaceholder")}</option>
                {LAB_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t(`rch.options.labStatus.${status}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/* ---------------------------------- med ----------------------------------- */

function MedForm({
  form,
  update,
}: {
  form: Record<string, string>;
  update: (key: string, value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <h3>{t("rch.medTitle")}</h3>
      <p>{t("rch.medHint")}</p>
      <div className="rch-form-stack">
        {MED_FIELDS.map((field) => (
          <div key={field.key} className="rch-med-row">
            <strong>{t(field.labelKey)}</strong>
            <div className="rch-chip-row" role="group" aria-label={t(field.labelKey)}>
              {field.options.map((option) => {
                const selected = form[field.key] === option;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={selected}
                    className={`rch-chip${selected ? " rch-chip--active" : ""}`}
                    onClick={() => update(field.key, selected ? "" : option)}
                  >
                    {selected && <Check size={12} />} {option}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="admin-field admin-field--wide">
          <label htmlFor="rch-other-medication">{t("rch.fields.other_medication")}</label>
          <textarea
            id="rch-other-medication"
            rows={3}
            value={form.other_medication ?? ""}
            onChange={(e) => update("other_medication", e.target.value)}
          />
        </div>
      </div>
    </>
  );
}

/* ---------------------------------- plan ---------------------------------- */

function PlanForm({
  form,
  update,
}: {
  form: Record<string, string>;
  update: (key: string, value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <h3>{t("rch.planTitle")}</h3>
      <div className="rch-form-grid">
        <div className="admin-field admin-field--wide">
          <label htmlFor="rch-doctor-assessment">{t("rch.fields.doctor_assessment")}</label>
          <textarea
            id="rch-doctor-assessment"
            rows={3}
            value={form.doctor_assessment ?? ""}
            onChange={(e) => update("doctor_assessment", e.target.value)}
          />
        </div>
        <div className="admin-field admin-field--wide">
          <label htmlFor="rch-advice">{t("rch.fields.advice_health_education")}</label>
          <textarea
            id="rch-advice"
            rows={3}
            value={form.advice_health_education ?? ""}
            onChange={(e) => update("advice_health_education", e.target.value)}
          />
        </div>
        <fieldset className="admin-field admin-field--wide rch-referral">
          <legend>{t("rch.referralRequired")}</legend>
          {(["no", "yes"] as const).map((value) => (
            <label key={value} className="rch-check">
              <input
                type="radio"
                name="rch-referral-required"
                value={value}
                checked={(form.referral_required ?? "no") === value}
                onChange={() => update("referral_required", value)}
              />
              <span>{value === "yes" ? t("rch.yes") : t("rch.no")}</span>
            </label>
          ))}
        </fieldset>
        {form.referral_required === "yes" && (
          <div className="admin-field admin-field--wide">
            <label htmlFor="rch-referral-details">{t("rch.fields.referral_details")}</label>
            <textarea
              id="rch-referral-details"
              rows={2}
              value={form.referral_details ?? ""}
              onChange={(e) => update("referral_details", e.target.value)}
            />
          </div>
        )}
        <div className="admin-field">
          <label htmlFor="rch-next-anc">{t("rch.fields.next_anc_date")}</label>
          <input
            id="rch-next-anc"
            type="date"
            value={form.next_anc_date ?? ""}
            onChange={(e) => update("next_anc_date", e.target.value)}
          />
        </div>
      </div>
    </>
  );
}

/* ---------------------------------- doc ----------------------------------- */

function DocForm({
  form,
  update,
}: {
  form: Record<string, string>;
  update: (key: string, value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <h3>{t("rch.docTitle")}</h3>
      <p>{t("rch.docHint")}</p>
      <div className="rch-form-grid">
        <div className="admin-field">
          <label htmlFor="rch-worker-name">{t("rch.fields.healthcare_worker_name")}</label>
          <input
            id="rch-worker-name"
            type="text"
            value={form.healthcare_worker_name ?? ""}
            onChange={(e) => update("healthcare_worker_name", e.target.value)}
          />
        </div>
        <div className="admin-field">
          <label htmlFor="rch-worker-registration">{t("rch.fields.professional_registration_number")}</label>
          <input
            id="rch-worker-registration"
            type="text"
            value={form.professional_registration_number ?? ""}
            onChange={(e) => update("professional_registration_number", e.target.value)}
          />
        </div>
        <div className="admin-field admin-field--wide">
          <label htmlFor="rch-clinical-notes">{t("rch.fields.clinical_notes")}</label>
          <textarea
            id="rch-clinical-notes"
            rows={3}
            value={form.clinical_notes ?? ""}
            onChange={(e) => update("clinical_notes", e.target.value)}
          />
        </div>
      </div>
    </>
  );
}
