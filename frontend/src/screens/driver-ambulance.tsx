import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ambulance, MapPin, Navigation, Phone, Radio, Square, Clock3 } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { getDriverUnit, listAmbulanceRequests, updateAmbulanceRequest, updateDriverLocation, type AmbulanceUnit } from "../api/ambulance";
import type { AmbulanceRequest } from "../api/types";
import { directionsUrl, formatDistance, haversineKm } from "../lib/location";
import { formatDateTime as intlDateTime } from "../lib/intl";
import { useRealtimeSync } from "../realtime/socket";

const NEXT: Record<string, { status: AmbulanceRequest["status"]; label: string }[]> = {
  requested: [],
  dispatched: [{ status: "en_route", label: "Start trip (en route)" }],
  en_route: [{ status: "arrived", label: "Arrived at pickup" }],
  arrived: [{ status: "transporting", label: "Transporting patient" }, { status: "completed", label: "Complete" }],
  transporting: [{ status: "completed", label: "Complete" }],
  completed: [],
  cancelled: [],
};

function fmt(iso?: string | null) {
  if (!iso) return "";
  return intlDateTime(new Date(iso), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function DriverAmbulanceScreen() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [unit, setUnit] = useState<AmbulanceUnit | null>(null);
  const [items, setItems] = useState<AmbulanceRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tracking, setTracking] = useState(false);
  const [lastPos, setLastPos] = useState<{ latitude: number; longitude: number; at: number } | null>(null);
  const watchRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([getDriverUnit(), listAmbulanceRequests()]);
      setUnit(u.data as any);
      setItems(r.data ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.tryAgainError"));
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["ambulance.created", "ambulance.updated"] });

  const active = useMemo(() => (items ?? []).filter((i) => !["completed", "cancelled"].includes(i.status)), [items]);

  const pushLocation = useCallback(async (latitude: number, longitude: number) => {
    setLastPos({ latitude, longitude, at: Date.now() });
    try { await updateDriverLocation({ latitude, longitude }); } catch { /* keep trying on next tick */ }
  }, []);

  function startTracking() {
    if (!("geolocation" in navigator)) { notify("error", "Geolocation is not available on this device."); return; }
    const id = navigator.geolocation.watchPosition(
      (pos) => { void pushLocation(pos.coords.latitude, pos.coords.longitude); },
      (err) => { notify("error", err.message || "Could not read location."); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    watchRef.current = id as unknown as number;
    setTracking(true);
    notify("success", "Live GPS tracking started.");
  }

  function stopTracking() {
    if (watchRef.current != null && "geolocation" in navigator) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    setTracking(false);
  }

  useEffect(() => () => { if (watchRef.current != null && "geolocation" in navigator) navigator.geolocation.clearWatch(watchRef.current); }, []);

  async function act(item: AmbulanceRequest, status: AmbulanceRequest["status"]) {
    try {
      await updateAmbulanceRequest(item.id, { status });
      notify("success", "Dispatch updated.");
      await load();
    } catch (e) { notify("error", e instanceof Error ? e.message : t("common.tryAgainError")); }
  }

  return (
    <div className="page ambulance-page">
      <div className="ambulance__hero">
        <span className="ambulance__hero-icon"><Ambulance size={26} /></span>
        <div>
          <h1 className="page__title">Driver dispatch</h1>
          <p className="page__subtitle">{unit ? `${unit.name}${unit.plate_number ? ` (${unit.plate_number})` : ""}` : "Your assigned ambulance unit"}</p>
        </div>
      </div>

      <Card>
        <div className="ambulance__callout-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <div>
            <strong><Radio size={16} /> Live GPS tracking</strong>
            <p className="muted" style={{ margin: "4px 0 0" }}>{tracking ? "Sharing your live location. ETA is updated automatically for active dispatches." : "Start tracking so dispatch and patients can see your live ETA."}</p>
            {lastPos && <p className="muted" style={{ margin: "4px 0 0" }}>Last fix: {lastPos.latitude.toFixed(5)}, {lastPos.longitude.toFixed(5)}</p>}
          </div>
          {tracking ? (
            <Button variant="secondary" onClick={stopTracking}><Square size={14} /> Stop tracking</Button>
          ) : (
            <Button onClick={startTracking}><Navigation size={14} /> Start live tracking</Button>
          )}
        </div>
      </Card>

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {items === null ? <Skeleton lines={5} /> : active.length === 0 ? (
        <EmptyState title="No active dispatches" description="When dispatch assigns you a request, it will appear here." />
      ) : (
        <div className="ambulance__queue">
          {active.map((item) => {
            const km = lastPos ? haversineKm(lastPos, { latitude: item.pickup_latitude, longitude: item.pickup_longitude }) : null;
            return (
              <Card key={item.id} className="ambulance__queue-card">
                <div className="ambulance__queue-head">
                  <div className="ambulance__queue-title"><Ambulance size={16} /> <strong>#{item.id} · {item.emergency_type.replace(/_/g, " ")}</strong></div>
                  <span className={`badge badge--${item.status === "completed" ? "done" : item.status === "cancelled" ? "cancelled" : "pending"}`}>{item.status.replace(/_/g, " ")}</span>
                </div>
                <div className="ambulance__queue-meta">
                  <span><Clock3 size={14} /> {fmt(item.requested_at)}</span>
                  <span><MapPin size={14} /> {item.pickup_address || `${item.pickup_latitude.toFixed(4)}, ${item.pickup_longitude.toFixed(4)}`}</span>
                  {item.contact_phone && <span><Phone size={14} /> <a href={`tel:${item.contact_phone}`}>{item.contact_phone}</a></span>}
                </div>
                <p className="ambulance__queue-patient"><strong>{item.patient_name || `Patient #${item.patient}`}</strong>{item.notes ? ` — ${item.notes}` : ""}</p>
                {km != null && <p className="muted">Distance to pickup: {formatDistance(km)} · ETA ~{Math.max(1, Math.round((km / 30) * 60))} min</p>}
                <div className="ambulance__queue-actions">
                  {item.pickup_latitude && item.pickup_longitude && (
                    <a className="btn btn--secondary" href={directionsUrl({ latitude: item.pickup_latitude, longitude: item.pickup_longitude }) || "#"} target="_blank" rel="noreferrer"><Navigation size={14} /> Navigate</a>
                  )}
                  {(NEXT[item.status] || []).map((a) => <Button key={a.status} onClick={() => void act(item, a.status)}>{a.label}</Button>)}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {items && items.filter((i) => ["completed", "cancelled"].includes(i.status)).length > 0 && (
        <section className="ambulance__history">
          <h2 className="section__title">Recent completed</h2>
          <div className="ambulance__list">
            {items.filter((i) => ["completed", "cancelled"].includes(i.status)).slice(0, 5).map((r) => (
              <Card key={r.id} className="ambulance__history-card">
                <div className="ambulance__history-top"><strong>#{r.id} · {r.emergency_type.replace(/_/g, " ")}</strong><span className={`badge badge--${r.status === "completed" ? "done" : "cancelled"}`}>{r.status}</span></div>
                <p className="muted">{fmt(r.requested_at)}{r.completed_at ? ` → ${fmt(r.completed_at)}` : ""}</p>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
