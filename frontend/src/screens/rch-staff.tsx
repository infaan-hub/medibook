/**
 * Reproductive and Child Health (RCH) Service — staff workspace shared by
 * doctors, coordinators and administrators.
 *
 *  - doctors accept pending MCH Clinic requests (assigned to themselves);
 *  - coordinators accept requests and may assign an available doctor;
 *  - administrators accept requests, search/filter and delete requests.
 *
 * Accepting a request creates the RCH4 antenatal record (sections A–I), which
 * staff maintain here together with ANC 1–6+ visits, complete the request and
 * view/download the auto-filled RCH4 card.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Baby,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  FileText,
  Search,
  Trash2,
  UserPlus,
  UserRound,
} from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { getCoordinatorDoctors } from "../api/coordinator";
import { downloadRchCard, viewRchCard } from "../api/reports";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import {
  RCH_RECORD_SECTIONS,
  RchRecordEditor,
  RchRecordView,
  rchDay,
  rchDoctorName,
  rchFirstVisitClosed,
  rchPatientName,
  rchSectionLabel,
  rchStatusLabel,
  rchStatusMeta,
  rchVisitLabel,
} from "./rch-shared";

export type StaffRole = "doctor" | "coordinator" | "admin";

const INITIAL_SECTION = RCH_RECORD_SECTIONS.find((section) => section.slug === "initial");
const VISITS_SECTION = RCH_RECORD_SECTIONS.find((section) => section.slug === "visits");
// ANC visits is listed as a record row like the Initial Antenatal record,
// not as a section tile with Pregnancy / Examination / Labs / Medication.
const OTHER_SECTIONS = RCH_RECORD_SECTIONS.filter(
  (section) => section.slug !== "initial" && section.slug !== "visits"
);

export function AdminRchScreen() {
  return <RchStaffScreen role="admin" />;
}

export function RchStaffScreen({ role }: { role: StaffRole }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any[]>("/rch/");
        setItems(res.data ?? []);
        if (role === "coordinator") {
          try {
            const d = await getCoordinatorDoctors(new Date().toISOString().slice(0, 10));
            setDoctors(d.data ?? []);
          } catch {
            setDoctors([]);
          }
        }
      } catch (e: any) {
        setError(e?.message || t("common.tryAgainError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [role, t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeSync({
    refresh: () => {
      void load(true);
    },
    events: ["platform.data.updated"],
    resources: ["rch"],
  });

  if (loading) {
    return (
      <div className={`page ${role === "admin" ? "admin-workspace" : "doctor-workspace"}`}>
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error) {
    return (
      <div className={`page ${role === "admin" ? "admin-workspace" : "doctor-workspace"}`}>
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  const availableDoctors = doctors.filter((doctor: any) => doctor.is_available);
  const statusCounts = {
    all: items.length,
    pending: items.filter((r) => r.status === "pending").length,
    accepted: items.filter((r) => r.status === "accepted").length,
    completed: items.filter((r) => r.status === "completed").length,
  };

  const filtered = items.filter((r) => {
    if (statusFilter && r.status !== statusFilter) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      String(r.id).includes(q) ||
      rchPatientName(r).toLowerCase().includes(q) ||
      rchDoctorName(r).toLowerCase().includes(q) ||
      String(r.preferred_clinic ?? "").toLowerCase().includes(q) ||
      String(r.record?.anc_number ?? "").toLowerCase().includes(q) ||
      String(r.record?.full_name ?? "").toLowerCase().includes(q)
    );
  });

  const onChanged = () => {
    void load(true);
  };

  if (role === "admin") {
    return (
      <div className="admin-workspace">
        <div className="admin-page-header">
          <div>
            <p className="admin-eyebrow">{t("rch.eyebrow")}</p>
            <h1>{t("rch.staffTitle")}</h1>
            <p>{t("rch.staffDesc")}</p>
          </div>
          <div className="admin-header-actions">
            <Link to="/rch/new" className="admin-primary-button">
              <UserPlus size={16} /> {t("rch.registerPatient")}
            </Link>
            <Link to="/admin" className="admin-outline-button">
              <ArrowLeft size={16} /> {t("rch.backToOverview")}
            </Link>
          </div>
        </div>

        <Card className="admin-table-card rch-toolbar-card">
          <div className="admin-table-toolbar rch-toolbar">
            <div className="admin-search">
              <Search size={16} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("rch.searchPlaceholder")}
                aria-label={t("rch.searchPlaceholder")}
              />
            </div>
            <div className="admin-filter-tabs">
              {(
                [
                  ["", t("rch.filterAll"), statusCounts.all],
                  ["pending", t("rch.statusPending"), statusCounts.pending],
                  ["accepted", t("rch.statusAccepted"), statusCounts.accepted],
                  ["completed", t("rch.statusCompleted"), statusCounts.completed],
                ] as [string, string, number][]
              ).map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  className={statusFilter === key ? "active" : ""}
                  onClick={() => setStatusFilter(key)}
                >
                  {label} ({count})
                </button>
              ))}
            </div>
          </div>
        </Card>

        {filtered.length === 0 ? (
          <Card className="admin-table-card">
            <EmptyState
              title={items.length === 0 ? t("rch.emptyTitle") : t("rch.noResultsTitle")}
              description={items.length === 0 ? t("rch.emptyDesc") : t("rch.noResultsDesc")}
            />
          </Card>
        ) : (
          filtered.map((r) => (
            <RchRequestCard
              key={r.id}
              r={r}
              role={role}
              doctors={availableDoctors}
              onChanged={onChanged}
            />
          ))
        )}
      </div>
    );
  }

  return (
    <div className="page doctor-workspace">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.staffTitle")}</h1>
          <p>{t("rch.staffDesc")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/rch/new" className="doctor-primary-button">
            <UserPlus size={16} /> {t("rch.registerPatient")}
          </Link>
        </div>
      </div>

      {items.length === 0 && (
        <EmptyState title={t("rch.emptyTitle")} description={t("rch.emptyDesc")} />
      )}

      {items.map((r) => (
        <RchRequestCard
          key={r.id}
          r={r}
          role={role}
          doctors={availableDoctors}
          onChanged={onChanged}
        />
      ))}
    </div>
  );
}

/** Full "Record details" block (registration summary for one RCH record). */
export function RchRecordDetails({ r }: { r: any }) {
  const { t } = useTranslation();
  return (
    <div className="psych-plan-summary">
      <div className="psych-section-heading">
        <span>
          <CalendarClock size={18} />
        </span>
        <div>
          <h3>{t("rch.requestDetails")}</h3>
          <p>
            {t("rch.requestedOn")}: {rchDay(r.created_at) || "—"}
          </p>
        </div>
      </div>
      <div className="psych-plan-summary__grid">
        <div>
          <small>{t("rch.preferredClinic")}</small>
          <strong>{r.preferred_clinic || t("rch.notRecorded")}</strong>
        </div>
        <div>
          <small>{t("rch.preferredDate")}</small>
          <strong>{rchDay(r.preferred_date) || t("rch.notRecorded")}</strong>
        </div>
        <div>
          <small>{t("rch.phone")}</small>
          <strong>{r.phone || r.patient?.phone || t("rch.notRecorded")}</strong>
        </div>
        {r.accepted_by_name && (
          <div>
            <small>{t("rch.acceptedBy")}</small>
            <strong>{r.accepted_by_name}</strong>
          </div>
        )}
        {r.accepted_at && (
          <div>
            <small>{t("rch.acceptedAt")}</small>
            <strong>{rchDay(r.accepted_at)}</strong>
          </div>
        )}
        {r.completed_at && (
          <div>
            <small>{t("rch.completedAt")}</small>
            <strong>{rchDay(r.completed_at)}</strong>
          </div>
        )}
        {r.notes && (
          <div style={{ gridColumn: "1 / -1" }}>
            <small>{t("rch.notes")}</small>
            <strong>{r.notes}</strong>
          </div>
        )}
      </div>
    </div>
  );
}

export function RchRequestCard({
  r,
  role,
  doctors,
  onChanged,
  detailsHref,
  sectionsBase,
}: {
  r: any;
  role: StaffRole;
  doctors: any[];
  onChanged: () => void;
  /** When set, "Record details" is minimized into a link to the full details page. */
  detailsHref?: string;
  /** When set, the RCH4 record section shows the A–I list linking under this base path. */
  sectionsBase?: string;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [doctorId, setDoctorId] = useState("");
  const [accepting, setAccepting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const meta = rchStatusMeta(r.status);
  const patient = rchPatientName(r);
  const doctor = rchDoctorName(r);
  const initialClosed = rchFirstVisitClosed(r.record);
  // ANC visit records are listed below the Initial Antenatal record, open
  // visit first, then the closed ones in ANC order.
  const visits: any[] = [...(r.record?.visits ?? [])].sort(
    (a: any, b: any) => a.visit_number - b.visit_number
  );
  const openVisit = visits.find((visit: any) => !visit.next_appointment_date);
  const orderedVisits = openVisit
    ? [openVisit, ...visits.filter((visit: any) => visit.id !== openVisit.id)]
    : visits;
  const latestVisit = visits[visits.length - 1];
  const visitsSummary = openVisit
    ? t("rch.openVisit")
    : latestVisit?.next_appointment_date
      ? `${t("rch.fields.next_appointment_date")}: ${rchDay(latestVisit.next_appointment_date)}`
      : t("rch.noVisits");

  async function accept() {
    setAccepting(true);
    try {
      const payload: Record<string, unknown> = { id: r.id };
      if (role === "coordinator" && doctorId) payload.doctor_id = Number(doctorId);
      await apiPost("/rch/?action=accept", payload);
      notify("success", t("rch.acceptSuccess"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.acceptError"));
    } finally {
      setAccepting(false);
    }
  }

  async function complete() {
    if (!window.confirm(t("rch.confirmComplete"))) return;
    setCompleting(true);
    try {
      await apiPost("/rch/?action=complete", { id: r.id });
      notify("success", t("rch.completeSuccess"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.completeError"));
    } finally {
      setCompleting(false);
    }
  }

  async function remove() {
    if (!window.confirm(t("rch.confirmDelete"))) return;
    setDeleting(true);
    try {
      await apiPost("/rch/?action=delete", { id: r.id });
      notify("success", t("rch.deleteSuccess"));
      onChanged();
    } catch (e: any) {
      notify("error", e?.message || t("rch.deleteError"));
    } finally {
      setDeleting(false);
    }
  }

  async function viewCard() {
    try {
      await viewRchCard(r.id);
    } catch (e: any) {
      notify("error", e?.message || t("rch.cardOpenError"));
    }
  }

  async function downloadCard() {
    try {
      await downloadRchCard(r.id);
    } catch (e: any) {
      notify("error", e?.message || t("rch.cardDownloadError"));
    }
  }

  return (
    <Card className="psych-case-card">
      <div className="psych-case-card__head">
        <div className="psych-case-card__title">
          <span className="psych-case-card__icon">
            <Baby size={20} />
          </span>
          <div>
            <span className="psych-case-card__eyebrow">{t("rch.case")}</span>
            <h2>{t("rch.caseNumber", { id: r.id })}</h2>
          </div>
        </div>
        <span className={`psych-case-status psych-case-status--${meta.tone}`}>
          {rchStatusLabel(r.status, t)}
        </span>
      </div>

      <div className="psych-case-people">
        <div className="psych-case-person">
          <span className="psych-case-person__icon">
            <UserRound size={16} />
          </span>
          <div>
            <small>{t("rch.patient")}</small>
            <strong>{patient}</strong>
          </div>
        </div>
        {r.record?.anc_number && (
          <div className="psych-case-person">
            <span className="psych-case-person__icon">
              <FileText size={16} />
            </span>
            <div>
              <small>{t("rch.fields.anc_number")}</small>
              <strong>{r.record.anc_number}</strong>
            </div>
          </div>
        )}
        {doctor && (
          <div className="psych-case-person">
            <span className="psych-case-person__icon">
              <Baby size={16} />
            </span>
            <div>
              <small>{t("rch.doctor")}</small>
              <strong>{doctor}</strong>
            </div>
          </div>
        )}
      </div>

      {detailsHref ? (
        <Link to={detailsHref} className="rch-clinic-row rch-details-link">
          <CalendarClock size={18} />
          <div className="rch-clinic-row__main">
            <strong>{t("rch.requestDetails")}</strong>
            <small>
              {t("rch.requestedOn")}: {rchDay(r.created_at) || "—"}
            </small>
          </div>
          <span className="rch-hint">{t("rch.viewDetails")}</span>
          <ChevronRight size={16} />
        </Link>
      ) : (
        <RchRecordDetails r={r} />
      )}

      {r.status === "pending" && (
        <div className="rch-accept-row">
          {role === "coordinator" && (
            <div className="coordinator-appointment-select coordinator-psychotherapy-select">
              <select
                value={doctorId}
                aria-label={t("rch.selectDoctorOptional")}
                onChange={(e) => setDoctorId(e.target.value)}
              >
                <option value="">{t("rch.selectDoctorOptional")}</option>
                {doctors.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name ? `Dr. ${d.name}` : `Doctor #${d.id}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Button loading={accepting} onClick={() => void accept()}>
            <Check size={16} /> {t("rch.acceptRequest")}
          </Button>
          {role === "coordinator" && doctors.length === 0 && (
            <small className="rch-hint">{t("rch.noDoctors")}</small>
          )}
        </div>
      )}

      {r.status === "accepted" && (
        <div className="rch-record-block">
          <div className="psych-section-heading">
            <span>
              <FileText size={18} />
            </span>
            <div>
              <h3>{t("rch.recordTitle")}</h3>
              <p>{t("rch.recordDesc")}</p>
            </div>
          </div>
          {sectionsBase ? (
            <>
              {INITIAL_SECTION && (
                <Link
                  to={`${sectionsBase}/${INITIAL_SECTION.slug}`}
                  className="rch-clinic-row rch-details-link"
                >
                  <INITIAL_SECTION.icon size={18} />
                  <div className="rch-clinic-row__main">
                    <strong>{rchSectionLabel(INITIAL_SECTION, t)}</strong>
                    <small>
                      {t("rch.requestedOn")}: {rchDay(r.created_at) || "—"}
                    </small>
                  </div>
                  {initialClosed && <span className="rch-closed-badge">{t("rch.closed")}</span>}
                  <span className="rch-hint">{t("rch.viewDetails")}</span>
                  <ChevronRight size={16} />
                </Link>
              )}
              {VISITS_SECTION && (
                <Link
                  to={`${sectionsBase}/${VISITS_SECTION.slug}`}
                  className="rch-clinic-row rch-details-link"
                >
                  <VISITS_SECTION.icon size={18} />
                  <div className="rch-clinic-row__main">
                    <strong>{rchSectionLabel(VISITS_SECTION, t)}</strong>
                    <small>{visitsSummary}</small>
                  </div>
                  <span className="rch-hint">{t("rch.viewDetails")}</span>
                  <ChevronRight size={16} />
                </Link>
              )}
              {orderedVisits.map((visit: any) => (
                <Link
                  key={visit.id}
                  to={`${sectionsBase}/anc/${visit.id}`}
                  className="rch-clinic-row rch-details-link"
                >
                  <CalendarClock size={18} />
                  <div className="rch-clinic-row__main">
                    <strong>{rchVisitLabel(visit.visit_number, t)}</strong>
                    <small>
                      {t("rch.fields.visit_date")}: {rchDay(visit.visit_date) || "—"}
                      {visit.next_appointment_date
                        ? ` · ${t("rch.fields.next_appointment_date")}: ${rchDay(visit.next_appointment_date)}`
                        : ""}
                    </small>
                  </div>
                  {visit.next_appointment_date && (
                    <span className="rch-closed-badge">{t("rch.closed")}</span>
                  )}
                  <span className="rch-hint">{t("rch.viewDetails")}</span>
                  <ChevronRight size={16} />
                </Link>
              ))}
              <div className="rch-section-links">
                {OTHER_SECTIONS.map((section) => {
                  const Icon = section.icon;
                  return (
                    <Link
                      key={section.slug}
                      to={`${sectionsBase}/${section.slug}`}
                      className="rch-section-link rch-section-link--row"
                    >
                      <span className="rch-section-link__icon">
                        <Icon size={18} />
                      </span>
                      <strong>{rchSectionLabel(section, t)}</strong>
                      <ChevronRight size={16} className="rch-section-link__chevron" />
                    </Link>
                  );
                })}
              </div>
            </>
          ) : (
            <RchRecordEditor request={r} onChanged={onChanged} />
          )}
        </div>
      )}

      {r.status === "completed" && (
        <>
          <div className="rch-notice rch-notice--success">
            <CheckCircle2 size={17} />
            <p>{t("rch.completedReadOnly")}</p>
          </div>
          <RchRecordView record={r.record} />
        </>
      )}

      <div className="rch-actions">
        {r.status !== "pending" && (
          <Link to={`/rch/${r.id}`} className="doctor-outline-button">
            <FileText size={16} /> {t("rch.openRecord")}
          </Link>
        )}
        {r.status === "accepted" && (
          <Button variant="secondary" loading={completing} onClick={() => void complete()}>
            <CheckCircle2 size={16} /> {t("rch.completeRequest")}
          </Button>
        )}
        {r.status !== "pending" && (
          <>
            <Button variant="secondary" onClick={() => void viewCard()}>
              <FileText size={16} /> {t("rch.viewCard")}
            </Button>
            <Button variant="secondary" onClick={() => void downloadCard()}>
              <Download size={16} /> {t("rch.downloadCard")}
            </Button>
          </>
        )}
        <Button variant="secondary" loading={deleting} onClick={() => void remove()}>
          <Trash2 size={16} /> {t("rch.delete")}
        </Button>
      </div>
    </Card>
  );
}
