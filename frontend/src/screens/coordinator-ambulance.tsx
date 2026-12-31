import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ambulance, Phone, MapPin, Clock3, CheckCircle2 } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { listAmbulanceUnits, updateAmbulanceRequest, type AmbulanceUnit } from "../api/ambulance";
import type { AmbulanceRequest } from "../api/types";
import { formatDateTime as intlDateTime } from "../lib/intl";
import { haversineKm, formatDistance } from "../lib/location";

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

function Row({ item, units, onChanged }: { item: AmbulanceRequest; units: AmbulanceUnit[]; onChanged: (r: AmbulanceRequest) => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [unitId, setUnitId] = useState<number | "">("");
  const [unit, setUnit] = useState(item.assigned_unit || "");
  const [phone, setPhone] = useState(item.assigned_phone || "");
  const [eta, setEta] = useState(item.eta_minutes?.toString() || "");
  const [saving, setSaving] = useState<string | null>(null);
  const actions = NEXT[item.status] || [];

  const rankedUnits = useMemo(() => {
    return units
      .map((u) => {
        const km = (u.latitude != null && u.longitude != null)
          ? haversineKm({ latitude: u.latitude, longitude: u.longitude }, { latitude: item.pickup_latitude, longitude: item.pickup_longitude })
          : null;
        return { ...u, _km: km };
      })
      .sort((a, b) => {
        if (a.is_available !== b.is_available) return a.is_available ? -1 : 1;
        if (a._km == null && b._km == null) return a.name.localeCompare(b.name);
        if (a._km == null) return 1;
        if (b._km == null) return -1;
        return a._km - b._km;
      });
  }, [units, item.pickup_latitude, item.pickup_longitude]);

  useEffect(() => {
    if (unitId !== "" || item.status !== "requested") return;
    const first = rankedUnits.find((u) => u.is_available);
    if (first) {
      setUnitId(first.id);
      setUnit([first.name, first.plate_number].filter(Boolean).join(" - "));
      setPhone(first.phone || "");
    }
  }, [rankedUnits, unitId, item.status]);

  function pickUnit(id: string) {
    const n = id ? Number(id) : "";
    setUnitId(n);
    if (n) {
      const u = units.find((x) => x.id === n);
      if (u) {
        setUnit([u.name, u.plate_number].filter(Boolean).join(" - "));
        setPhone(u.phone || "");
      }
    }
  }

  async function act(status: AmbulanceRequest["status"]) {
    setSaving(status);
    try {
      const res = await updateAmbulanceRequest(item.id, {
        status,
        unit_id: unitId === "" ? undefined : unitId,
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
    <Card className="ambulance__queue-card ambulance__queue-card--dispatch">
      <div className="ambulance__queue-head">
        <div className="ambulance__queue-title-wrap">
          <span className="ambulance__queue-icon"><Ambulance size={16} /></span>
          <div>
            <div className="ambulance__queue-title"><strong>#{item.id} · {labelType(t, item.emergency_type)}</strong></div>
            <div className="ambulance__queue-sub">{fmt(item.requested_at)}</div>
          </div>
        </div>
        <span className={`badge badge--${item.status === "completed" ? "done" : item.status === "cancelled" ? "cancelled" : "pending"}`}>{statusLabel(t, item.status)}</span>
      </div>

      <div className="ambulance__queue-meta">
        <span><MapPin size={14} /> {item.pickup_address || `${item.pickup_latitude.toFixed(4)}, ${item.pickup_longitude.toFixed(4)}`}</span>
        <span><Phone size={14} /> {item.contact_phone || item.patient_phone || "-"}</span>
        <span><Clock3 size={14} /> {t("ambulance.requestedAt")} {fmt(item.requested_at)}</span>
      </div>

      <div className="ambulance__queue-patient">
        <strong>{item.patient_name || item.patient_email || `Patient #${item.patient}`}</strong>
        {item.notes ? <p className="ambulance__queue-notes">{item.notes}</p> : null}
      </div>

      {item.status !== "completed" && item.status !== "cancelled" && (
        <div className="ambulance__dispatch-box">
          <div className="ambulance__dispatch-box-head">
            <strong>Assignment</strong>
            <span className="muted">Nearest available units are shown first</span>
          </div>
          <div className="ambulance__dispatch-form">
            <label className="ambulance__field">
              <span className="ambulance__label">{t("ambulance.selectUnit")}</span>
              <select className="input ambulance__input" value={unitId} onChange={(e) => pickUnit(e.target.value)}>
                <option value="">{t("ambulance.selectUnit")}</option>
                {rankedUnits.map((u) => <option key={u.id} value={u.id} disabled={!u.is_available}>{u.name}{u.plate_number ? ` (${u.plate_number})` : ""}{u._km != null ? ` · ${formatDistance(u._km)}` : ""}{!u.is_available ? ` — ${t("ambulance.unavailable")}` : ""}</option>)}
              </select>
            </label>
            <label className="ambulance__field">
              <span className="ambulance__label">Unit / driver</span>
              <input className="input ambulance__input" placeholder={t("ambulance.unitPlaceholder")} value={unit} onChange={(e) => setUnit(e.target.value)} />
            </label>
            <label className="ambulance__field">
              <span className="ambulance__label">Driver phone</span>
              <input className="input ambulance__input" placeholder={t("ambulance.driverPhonePlaceholder")} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className="ambulance__field">
              <span className="ambulance__label">ETA (minutes)</span>
              <input className="input ambulance__input" placeholder={t("ambulance.etaPlaceholder")} value={eta} onChange={(e) => setEta(e.target.value)} type="number" min={0} />
            </label>
          </div>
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
  const [units, setUnits] = useState<AmbulanceUnit[]>([]);
  useEffect(() => { listAmbulanceUnits(false).then((r) => setUnits(r.data ?? [])).catch(() => {}); }, []);
  const filtered = useMemo(() => {
    if (filter === "all") return items;
    if (filter === "active") return items.filter((i) => !["completed", "cancelled"].includes(i.status));
    return items.filter((i) => i.status === filter);
  }, [items, filter]);
  const activeCount = items.filter((i) => !["completed", "cancelled"].includes(i.status)).length;
  const metrics = useMemo(() => {
    const avg = (vals: number[]) => vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    const mins = (a?: string | null, b?: string | null) => (a && b ? (Date.parse(a) - Date.parse(b)) / 60000 : null);
    const dispatch = items.map((i) => mins(i.dispatched_at, i.requested_at)).filter((n): n is number => n != null && Number.isFinite(n) && n >= 0);
    const arrival = items.map((i) => mins(i.arrived_at, i.requested_at)).filter((n): n is number => n != null && Number.isFinite(n) && n >= 0);
    const completion = items.map((i) => mins(i.completed_at, i.requested_at)).filter((n): n is number => n != null && Number.isFinite(n) && n >= 0);
    const completed = items.filter((i) => i.status === "completed").length;
    const cancelled = items.filter((i) => i.status === "cancelled").length;
    return { avgDispatch: avg(dispatch), avgArrival: avg(arrival), avgCompletion: avg(completion), completed, cancelled, total: items.length };
  }, [items]);

  return (
    <div className="page ambulance-page">
      <div className="ambulance__hero ambulance__hero--dispatch">
        <span className="ambulance__hero-icon"><Ambulance size={26} /></span>
        <div className="ambulance__hero-copy">
          <h1 className="page__title">{t("ambulance.dispatchTitle")}</h1>
          <p className="page__subtitle">{t("ambulance.dispatchSubtitle")}</p>
        </div>
        <div className="ambulance__hero-badge"><span className="ambulance__hero-badge-dot" />{activeCount} {t("ambulance.active")}</div>
      </div>

      <div className="ambulance__metrics">
        <div className="ambulance__metric-card"><span className="ambulance__metric-label">Total requests</span><strong className="ambulance__metric-value">{metrics.total}</strong></div>
        <div className="ambulance__metric-card"><span className="ambulance__metric-label">Completed</span><strong className="ambulance__metric-value is-good">{metrics.completed}</strong></div>
        <div className="ambulance__metric-card"><span className="ambulance__metric-label">Avg dispatch</span><strong className="ambulance__metric-value">{metrics.avgDispatch != null ? `${metrics.avgDispatch} min` : "—"}</strong></div>
        <div className="ambulance__metric-card"><span className="ambulance__metric-label">Avg arrival</span><strong className="ambulance__metric-value">{metrics.avgArrival != null ? `${metrics.avgArrival} min` : "—"}</strong></div>
        <div className="ambulance__metric-card"><span className="ambulance__metric-label">Avg completion</span><strong className="ambulance__metric-value">{metrics.avgCompletion != null ? `${metrics.avgCompletion} min` : "—"}</strong></div>
        <div className="ambulance__metric-card"><span className="ambulance__metric-label">Cancelled</span><strong className="ambulance__metric-value is-warn">{metrics.cancelled}</strong></div>
      </div>

      <div className="ambulance__panel">
        <div className="ambulance__panel-head">
          <div>
            <h2 className="ambulance__panel-title">Dispatch queue</h2>
            <p className="muted" style={{ margin: 0 }}>Assign units, update status, and track active emergency requests.</p>
          </div>
        </div>
        <div className="ambulance__filters">
          {["active", "requested", "dispatched", "en_route", "completed", "cancelled", "all"].map((f) => (
            <button key={f} className={`ambulance__filter${filter === f ? " is-active" : ""}`} onClick={() => setFilter(f)}>{t(`ambulance.filter.${f}`)}</button>
          ))}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={onRetry} />}
      {loading ? <Skeleton lines={5} /> : filtered.length === 0 ? <EmptyState title={t("ambulance.noRequests")} description={t("ambulance.noRequestsDesc")} /> : (
        <div className="ambulance__queue">{filtered.map((item) => <Row key={item.id} item={item} units={units} onChanged={onChanged} />)}</div>
      )}
    </div>
  );
}
