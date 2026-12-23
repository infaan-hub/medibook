/**
 * Maternal and Child Health (MCH) Clinic — patient screen.
 *
 * Patients no longer request the clinic themselves: a doctor or coordinator
 * registers them at the clinic. Here she sees her antenatal record (sections
 * A–I and ANC visits) once registered and can view or download her auto-filled
 * Zanzibar Ministry of Health RCH4 card.
 */
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Baby,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Download,
  FileText,
} from "lucide-react";
import { apiGet } from "../api/client";
import { downloadRchCard, viewRchCard } from "../api/reports";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import {
  RchAncVisitView,
  RchInitialAntenatalView,
  rchDay,
  rchFirstVisitClosed,
  rchVisitLabel,
} from "./rch-shared";

/** One expandable ANC record row in the patient's MCH Clinic card. */
function RecordRow({
  icon,
  title,
  detail,
  closed,
  open,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  closed?: boolean;
  open: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={`rch-clinic-row rch-clinic-row--button${open ? " rch-clinic-row--open" : ""}`}
      aria-expanded={open}
      onClick={onClick}
    >
      {icon}
      <div className="rch-clinic-row__main">
        <strong>{title}</strong>
        <small>{detail}</small>
      </div>
      {closed && <span className="rch-closed-badge">{t("rch.closed")}</span>}
      <span className="rch-hint">{t("rch.viewDetails")}</span>
      <ChevronRight
        size={16}
        className={`rch-details-link__chevron${open ? " rch-details-link__chevron--open" : ""}`}
      />
    </button>
  );
}

/**
 * The patient's ANC records: the Initial Antenatal record and every ANC visit,
 * each opening to its read-only record. The open visit is listed first.
 */
function MchAncRecords({ request }: { request: any }) {
  const { t } = useTranslation();
  const record = request.record ?? {};
  const visits: any[] = [...(record.visits ?? [])].sort(
    (a: any, b: any) => a.visit_number - b.visit_number
  );
  const openVisit = visits.find((visit: any) => !visit.next_appointment_date);
  const orderedVisits = openVisit
    ? [openVisit, ...visits.filter((visit: any) => visit.id !== openVisit.id)]
    : visits;
  const initialVisit = visits[0];
  const initialClosed = rchFirstVisitClosed(record);
  const [selected, setSelected] = useState<string | null>(null);

  function toggle(key: string) {
    setSelected((current) => (current === key ? null : key));
  }

  return (
    <div className="rch-record-block">
      <div className="psych-section-heading">
        <span>
          <FileText size={18} />
        </span>
        <div>
          <h3>{t("mch.recordTitle")}</h3>
          <p>{t("mch.recordDesc")}</p>
        </div>
      </div>

      <RecordRow
        icon={<ClipboardCheck size={18} />}
        title={t("rch.initialAntenatal")}
        detail={`${t("rch.requestedOn")}: ${rchDay(request.created_at) || "—"}`}
        closed={initialClosed}
        open={selected === "initial"}
        onClick={() => toggle("initial")}
      />
      {selected === "initial" && (
        <div className="rch-form-stack">
          <RchInitialAntenatalView record={record} />
        </div>
      )}

      {orderedVisits.map((visit: any) => {
        const key = `visit-${visit.id}`;
        return (
          <Fragment key={key}>
            <RecordRow
              icon={<CalendarClock size={18} />}
              title={rchVisitLabel(visit.visit_number, t)}
              detail={
                `${t("rch.fields.visit_date")}: ${rchDay(visit.visit_date) || "—"}` +
                (visit.next_appointment_date
                  ? ` · ${t("rch.fields.next_appointment_date")}: ${rchDay(visit.next_appointment_date)}`
                  : "")
              }
              closed={Boolean(visit.next_appointment_date)}
              open={selected === key}
              onClick={() => toggle(key)}
            />
            {selected === key && (
              <div className="rch-form-stack">
                <RchAncVisitView
                  record={record}
                  visit={visit}
                  isInitial={visit.id === initialVisit?.id}
                />
              </div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

export function MchClinicScreen() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await apiGet<any[]>("/rch/");
        setItems(res.data ?? []);
      } catch (e: any) {
        setError(e?.message || t("mch.unableToLoad"));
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
    resources: ["rch"],
  });

  async function viewReport(id: number) {
    try {
      await viewRchCard(id);
    } catch (e: any) {
      notify("error", e?.message || t("mch.failedToOpenReport"));
    }
  }

  async function downloadReport(id: number) {
    try {
      await downloadRchCard(id);
    } catch (e: any) {
      notify("error", e?.message || t("mch.failedToDownloadReport"));
    }
  }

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
          <p className="doctor-eyebrow">{t("mch.eyebrow")}</p>
          <h1>{t("mch.service")}</h1>
          <p>{t("mch.subtitle")}</p>
        </div>
      </div>

      {items.length === 0 && (
        <Card className="rch-patient-empty">
          <EmptyState title={t("mch.noRequests")} description={t("mch.noRequestsDesc")} />
        </Card>
      )}

      {items.map((r) => {
        const registered = r.status === "accepted" || r.status === "completed";
        return (
          <Card key={r.id} className="psych-case-card">
            <div className="psych-case-card__head">
              <div className="psych-case-card__title">
                <span className="psych-case-card__icon">
                  <Baby size={20} />
                </span>
                <div>
                  <span className="psych-case-card__eyebrow">{t("mch.eyebrow")}</span>
                  <h2>{t("mch.reference", { id: r.id })}</h2>
                </div>
              </div>
            </div>

            {r.status === "pending" && (
              <div className="rch-notice rch-notice--pending">
                <Clock3 size={17} />
                <div>
                  <strong>{t("mch.pendingTitle")}</strong>
                  <p>{t("mch.pendingDesc")}</p>
                </div>
              </div>
            )}
            {r.status === "completed" && (
              <div className="rch-notice rch-notice--success">
                <CheckCircle2 size={17} />
                <div>
                  <strong>{t("mch.completedTitle")}</strong>
                  <p>{t("mch.completedDesc")}</p>
                </div>
              </div>
            )}

            {registered && (
              <>
                <div className="rch-card-panel">
                  <div>
                    <h3>{t("mch.cardTitle")}</h3>
                    <p>{t("mch.cardDesc")}</p>
                  </div>
                  <div className="rch-card-panel__actions">
                    <Button variant="secondary" onClick={() => void viewReport(r.id)}>
                      <FileText size={16} /> {t("mch.viewCard")}
                    </Button>
                    <Button onClick={() => void downloadReport(r.id)}>
                      <Download size={16} /> {t("mch.downloadCard")}
                    </Button>
                  </div>
                </div>

                {r.record && <MchAncRecords request={r} />}
              </>
            )}
          </Card>
        );
      })}
    </div>
  );
}
