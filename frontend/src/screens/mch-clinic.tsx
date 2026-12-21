/**
 * Maternal and Child Health (MCH) Clinic — patient screen.
 *
 * A patient requests the MCH Clinic; while the request is pending she sees
 * only the request status. Once the RCH team accepts it, her antenatal record
 * (sections A–I and ANC visits) is revealed and she can view or download her
 * auto-filled Zanzibar Ministry of Health RCH4 card.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Baby,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  Lock,
} from "lucide-react";
import { apiGet } from "../api/client";
import { downloadRchCard, viewRchCard } from "../api/reports";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import {
  RchRecordView,
  rchDay,
  rchDoctorName,
  rchStatusLabel,
  rchStatusMeta,
} from "./rch-shared";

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

  const hasActive = items.some((r) => r.status === "pending" || r.status === "accepted");

  return (
    <div className="page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("mch.eyebrow")}</p>
          <h1>{t("mch.service")}</h1>
          <p>{t("mch.subtitle")}</p>
        </div>
        {!hasActive && (
          <Link to="/mch-clinic/request">
            <Button>
              <Baby size={16} /> {t("mch.requestService")}
            </Button>
          </Link>
        )}
      </div>

      {items.length === 0 && (
        <Card className="rch-patient-empty">
          <EmptyState title={t("mch.noRequests")} description={t("mch.noRequestsDesc")} />
          <div className="rch-actions" style={{ justifyContent: "center" }}>
            <Link to="/mch-clinic/request">
              <Button>
                <Baby size={16} /> {t("mch.requestService")}
              </Button>
            </Link>
          </div>
        </Card>
      )}

      {items.map((r) => {
        const meta = rchStatusMeta(r.status);
        const doctor = rchDoctorName(r);
        const revealed = r.status === "accepted" || r.status === "completed";
        return (
          <Card key={r.id} className="psych-case-card">
            <div className="psych-case-card__head">
              <div className="psych-case-card__title">
                <span className="psych-case-card__icon">
                  <Baby size={20} />
                </span>
                <div>
                  <span className="psych-case-card__eyebrow">{t("mch.requestDetails")}</span>
                  <h2>{t("mch.reference", { id: r.id })}</h2>
                </div>
              </div>
              <span className={`psych-case-status psych-case-status--${meta.tone}`}>
                {rchStatusLabel(r.status, t)}
              </span>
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
            {r.status === "accepted" && (
              <div className="rch-notice rch-notice--success">
                <CheckCircle2 size={17} />
                <div>
                  <strong>{t("mch.acceptedTitle")}</strong>
                  <p>{t("mch.acceptedDesc")}</p>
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

            <div className="psych-plan-summary">
              <div className="psych-section-heading">
                <span>
                  <CalendarClock size={18} />
                </span>
                <div>
                  <h3>{t("mch.requestDetails")}</h3>
                  <p>
                    {t("mch.requestedOn")}: {rchDay(r.created_at) || "—"}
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
                    <small>{t("mch.acceptedBy")}</small>
                    <strong>{r.accepted_by_name}</strong>
                  </div>
                )}
                {r.accepted_at && (
                  <div>
                    <small>{t("rch.acceptedAt")}</small>
                    <strong>{rchDay(r.accepted_at)}</strong>
                  </div>
                )}
                {doctor && (
                  <div>
                    <small>{t("mch.doctor")}</small>
                    <strong>{doctor}</strong>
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

            {revealed && (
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

                {r.record && (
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
                    <RchRecordView record={r.record} />
                  </div>
                )}
              </>
            )}

            {r.status === "pending" && (
              <div className="rch-notice">
                <Lock size={17} />
                <p>{t("mch.lockedNote")}</p>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
