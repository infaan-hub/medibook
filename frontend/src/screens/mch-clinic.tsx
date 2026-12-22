/**
 * Maternal and Child Health (MCH) Clinic — patient screen.
 *
 * Patients no longer request the clinic themselves: a doctor or coordinator
 * registers them at the clinic. Here she sees her antenatal record (sections
 * A–I and ANC visits) once registered and can view or download her auto-filled
 * Zanzibar Ministry of Health RCH4 card.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Baby, CheckCircle2, Clock3, Download, FileText } from "lucide-react";
import { apiGet } from "../api/client";
import { downloadRchCard, viewRchCard } from "../api/reports";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import { RchRecordView } from "./rch-shared";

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
          </Card>
        );
      })}
    </div>
  );
}
