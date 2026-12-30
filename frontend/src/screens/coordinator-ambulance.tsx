import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ambulance, Phone, MapPin, Clock3, CheckCircle2 } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { updateAmbulanceRequest } from "../api/ambulance";
import type { AmbulanceRequest } from "../api/types";
import { formatDateTime as intlDateTime } from "../lib/intl";

const NEXT: Record<string, { status: AmbulanceRequest["status"]; labelKey: string }[]> = {
  requested: [{ status: "dispatched", labelKey: "ambulance.dispatch" }],
  dispatched: [{ status: "en_route", labelKey: "ambulance.markEnRoute" }],
  en_route: [{ status: "arrived", labelKey: "ambulance.markArrived" }],
  arrived: [{ status: "transporting", labelKey: "ambulance.markTransporting" }, { status: "completed", labelKey: "ambulance.markCompleted" }],
  transporting: [{ status: "completed", labelKey: "ambulance.markCompleted" }],
  completed: [],
  cancelled: [],
};

function fmt(iso?: string | null) {
  if (!iso) return "";
  return intlDateTime(new Date(iso), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function labelType(t: (k: string) => string, v: string) { const k = `ambulance.types.${v}`; const o = t(k); return o === k ? v.replace(/_/g, " ") : o; }
function statusLabel(t: (k: string) => string, s: string) { const k = `ambulance.status.${s}`; const o = t(k); return o === k ? s.replace(/_/g, " ") : o; }

function Row({ item, onChanged }: { item: AmbulanceRequest; onChanged: (r: AmbulanceRequest) => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [unit, setUnit] = useState(item.assigned_unit || "");
  const [phone, setPhone] = useState(item.assigned_phone || "");
  const [eta, setEta] = useState(item.eta_minutes?.toString() || "");
  const [saving, setSaving] = useState<string | null>(null);
  const actions = NEXT[item.status] || [];

  async function act(status: AmbulanceRequest["status"]) {
    setSaving(status);
    try {
      const res = await updateAmbulanceRequest(item.id, {
        status,
        assigned_unit: unit.trim(),
        assigned_phone: phone.trim(),
        eta_minutes: eta ? Number(eta) : null,
      });
      onChanged(res.data);
      notify("success", t("ambulance.updated"));
    } catch (e) { notify("error", e instanceof Error ? e.message : t("common.tryAgainError")); }
    finally { setSaving(null); }
  }

  async function cancel() {
    if (!window.confirm(t("ambulance.cancelConfirm"))) return;
    setSaving("cancelled");
    try {
      const res = await updateAmbulanceRequest(item.id, { status: "cancelled", cancelled_reason: "Cancelled by coordinator" });
      onChanged(res.data);
      notify("success", t("ambulance.cancelled"));
    } catch (e) { notify("error", e instanceof Error ? e.message : t("common.tryAgainError")); }
    finally { setSaving(null); }
  }

  return (
    <Card className="ambulance__queue-card">
      <div className="ambulance__queue-head">
        <div className="ambulance__queue-title"><Ambulance size={16} /> <strong>#{item.id} · {labelType(t, item.emergency_type)}</strong></div>
        <span className={`badge badge--${item.status === "completed" ? "done" : item.status === "cancelled" ? "cancelled" : "pending"}`}>{statusLabel(t, item.status)}</span>
      </div>
      <div className="ambulance__queue-meta">
        <span><Clock3 size={14} /> {fmt(item.requested_at)}</span>
        <span><MapPin size={14} /> {item.pickup_address || `${item.pickup_latitude.toFixed(4)}, ${item.pickup_longitude.toFixed(4)}`}</span>
        <span><Phone size={14} /> {item.contact_phone || item.patient_phone || "-"}</span>
      </div>
      <p className="ambulance__queue-patient"><strong>{item.patient_name || item.patient_email || `Patient #${item.patient}`}</strong>{item.notes ? ` — ${item.notes}` : ""}</p>
      {item.status !== "completed" && item.status !== "cancelled" && (
        <div className="ambulance__dispatch-form">
          <input className="input" placeholder={t("ambulance.unitPlaceholder")} value={unit} onChange={(e) => setUnit(e.target.value)} />
          <input className="input" placeholder={t("ambulance.driverPhonePlaceholder")} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className="input" placeholder={t("ambulance.etaPlaceholder")} value={eta} onChange={(e) => setEta(e.target.value)} type="number" min={0} />
        </div>
      )}
      <div className="ambulance__queue-actions">
        {actions.map((a) => (
          <Button key={a.status} onClick={() => void act(a.status)} loading={saving === a.status} disabled={!!saving}>{t(a.labelKey)}</Button>
        ))}
        {item.status !== "completed" && item.status !== "cancelled" && (
          <Button variant="secondary" onClick={() => void cancel()} loading={saving === "cancelled"} disabled={!!saving}>{t("ambulance.cancelRequest")}</Button>
        )}
      </div>
    </Card>
  );
}

export function CoordinatorAmbulance({ items, loading, error, onRetry, onChanged }: {
  items: AmbulanceRequest[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onChanged: (r: AmbulanceRequest) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState("active");
  const filtered = useMemo(() => {
    if (filter === "all") return items;
    if (filter === "active") return items.filter((i) => !["completed", "cancelled"].includes(i.status));
    return items.filter((i) => i.status === filter);
  }, [items, filter]);
  const activeCount = items.filter((i) => !["completed", "cancelled"].includes(i.status)).length;

  return (
    <div className="page ambulance-page">
      <div className="page__header">
        <div>
          <h1 className="page__title"><Ambulance size={22} /> {t("ambulance.dispatchTitle")}</h1>
          <p className="page__subtitle">{t("ambulance.dispatchSubtitle")}</p>
        </div>
        <div className="ambulance__count"><CheckCircle2 size={16} /> {activeCount} {t("ambulance.active")}</div>
      </div>
      <div className="ambulance__filters">
        {["active", "requested", "dispatched", "en_route", "completed", "cancelled", "all"].map((f) => (
          <button key={f} className={`chip${filter === f ? " chip--active" : ""}`} onClick={() => setFilter(f)}>{t(`ambulance.filter.${f}`)}</button>
        ))}
      </div>
      {error && <ErrorState message={error} onRetry={onRetry} />}
      {loading ? <Skeleton lines={5} /> : filtered.length === 0 ? <EmptyState title={t("ambulance.noRequests")} description={t("ambulance.noRequestsDesc")} /> : (
        <div className="ambulance__queue">{filtered.map((item) => <Row key={item.id} item={item} onChanged={onChanged} />)}</div>
      )}
    </div>
  );
}
