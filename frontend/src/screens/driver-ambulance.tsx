import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Ambulance, MapPin, Navigation, Phone, Radio, Square, Clock3, Siren, History, LayoutDashboard, ArrowUpRight } from "lucide-react";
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

function useDriverData(scope: string) {
  const { t } = useTranslation();
  const [unit, setUnit] = useState<AmbulanceUnit | null>(null);
  const [items, setItems] = useState<AmbulanceRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([getDriverUnit(), listAmbulanceRequests(scope)]);
      setUnit(u.data as any);
      setItems(r.data ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.tryAgainError"));
    }
  }, [scope, t]);
  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["ambulance.created", "ambulance.updated"] });
  return { unit, items, setItems, error, load, t };
}

function RequestCard({ item, lastPos, onAction }: { item: AmbulanceRequest; lastPos: { latitude: number; longitude: number } | null; onAction: (id: number, status: AmbulanceRequest["status"]) => void }) {
  const km = lastPos ? haversineKm(lastPos, { latitude: item.pickup_latitude, longitude: item.pickup_longitude }) : null;
  return (
    <Card className="ambulance__queue-card">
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
        {(NEXT[item.status] || []).map((a) => <Button key={a.status} onClick={() => onAction(item.id, a.status)}>{a.label}</Button>)}
      </div>
    </Card>
  );
}

export function DriverDashboardScreen() {
  const { unit, items, error, load, t } = useDriverData("mine");
  const [poolCount, setPoolCount] = useState(0);
  useEffect(() => { listAmbulanceRequests("pool").then((r) => setPoolCount((r.data ?? []).length)).catch(() => {}); }, [items]);
  const active = (items ?? []).filter((i) => !["completed", "cancelled"].includes(i.status));
  const completed = (items ?? []).filter((i) => i.status === "completed").length;
  return (
    <div className="page ambulance-page">
      <div className="ambulance__hero">
        <span className="ambulance__hero-icon"><LayoutDashboard size={26} /></span>
        <div>
          <h1 className="page__title">Driver dashboard</h1>
          <p className="page__subtitle">{unit ? `${unit.name}${unit.plate_number ? ` (${unit.plate_number})` : ""}` : "Your ambulance dispatch overview"}</p>
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {items === null ? <Skeleton lines={4} /> : (
        <>
          <div className="home__stats">
            <Card className="home__stat"><strong>{active.length}</strong><span>Active dispatches</span></Card>
            <Card className="home__stat"><strong>{poolCount}</strong><span>Waiting requests</span></Card>
            <Card className="home__stat"><strong>{completed}</strong><span>Completed</span></Card>
            <Card className="home__stat"><strong>{unit?.is_available ? "Available" : "Busy"}</strong><span>Unit status</span></Card>
          </div>
          <div className="doctor-quick-actions">
            <Link to="/driver/emergency"><Siren size={18} /><span><b>Emergency requests</b><small>{poolCount} waiting for coordinator assignment</small></span><ArrowUpRight size={15} /></Link>
            <Link to="/driver/dispatches"><Ambulance size={18} /><span><b>My dispatches</b><small>{active.length} active</small></span><ArrowUpRight size={15} /></Link>
            <Link to="/driver/emergency-track"><History size={18} /><span><b>Ambulance history</b><small>All requests and assignments</small></span><ArrowUpRight size={15} /></Link>
          </div>
        </>
      )}
    </div>
  );
}

export function DriverEmergencyPoolScreen() {
  const { unit, items, error, load, t } = useDriverData("pool");
  return (
    <div className="page ambulance-page">
      <div className="page__header">
        <div>
          <h1 className="page__title"><Siren size={22} /> Emergency requests</h1>
          <p className="page__subtitle">All new ambulance requests waiting for coordinator assignment. Once assigned to a driver, the request moves to that driver&apos;s dispatches.</p>
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {items === null ? <Skeleton lines={5} /> : items.length === 0 ? <EmptyState title="No waiting emergency requests" description="New unassigned ambulance requests will appear here until a coordinator assigns them." /> : (
        <div className="ambulance__queue">
          {items.map((item) => (
            <Card key={item.id} className="ambulance__queue-card">
              <div className="ambulance__queue-head">
                <div className="ambulance__queue-title"><Siren size={16} /> <strong>#{item.id} · {item.emergency_type.replace(/_/g, " ")}</strong></div>
                <span className="badge badge--pending">Waiting for assignment</span>
              </div>
              <div className="ambulance__queue-meta">
                <span><Clock3 size={14} /> {fmt(item.requested_at)}</span>
                <span><MapPin size={14} /> {item.pickup_address || `${item.pickup_latitude.toFixed(4)}, ${item.pickup_longitude.toFixed(4)}`}</span>
                {item.contact_phone && <span><Phone size={14} /> {item.contact_phone}</span>}
              </div>
              <p className="ambulance__queue-patient"><strong>{item.patient_name || `Patient #${item.patient}`}</strong>{item.notes ? ` — ${item.notes}` : ""}</p>
              <p className="muted">Coordinator will assign this request to an ambulance/driver. It will disappear here once assigned.</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function DriverDispatchesScreen() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { unit, items, error, load } = useDriverData("mine");
  const [tracking, setTracking] = useState(false);
  const [lastPos, setLastPos] = useState<{ latitude: number; longitude: number; at: number } | null>(null);
  const watchRef = useRef<number | null>(null);

  const active = useMemo(() => (items ?? []).filter((i) => !["completed", "cancelled"].includes(i.status)), [items]);

  const pushLocation = useCallback(async (latitude: number, longitude: number) => {
    setLastPos({ latitude, longitude, at: Date.now() });
    try { await updateDriverLocation({ latitude, longitude }); } catch { /* keep trying */ }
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

  async function act(id: number, status: AmbulanceRequest["status"]) {
    try { await updateAmbulanceRequest(id, { status }); notify("success", "Dispatch updated."); await load(); }
    catch (e) { notify("error", e instanceof Error ? e.message : t("common.tryAgainError")); }
  }

  return (
    <div className="page ambulance-page">
      <div className="ambulance__hero">
        <span className="ambulance__hero-icon"><Ambulance size={26} /></span>
        <div>
          <h1 className="page__title">My dispatches</h1>
          <p className="page__subtitle">{unit ? `${unit.name}${unit.plate_number ? ` (${unit.plate_number})` : ""}` : "Assigned ambulance dispatches"}</p>
        </div>
      </div>
      <Card>
        <div className="ambulance__callout-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <div>
            <strong><Radio size={16} /> Live GPS tracking</strong>
            <p className="muted" style={{ margin: "4px 0 0" }}>{tracking ? "Sharing your live location. ETA is updated automatically for active dispatches." : "Start tracking so dispatch and patients can see your live ETA."}</p>
            {lastPos && <p className="muted" style={{ margin: "4px 0 0" }}>Last fix: {lastPos.latitude.toFixed(5)}, {lastPos.longitude.toFixed(5)}</p>}
          </div>
          {tracking ? <Button variant="secondary" onClick={stopTracking}><Square size={14} /> Stop tracking</Button> : <Button onClick={startTracking}><Navigation size={14} /> Start live tracking</Button>}
        </div>
      </Card>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {items === null ? <Skeleton lines={5} /> : active.length === 0 ? <EmptyState title="No active dispatches" description="When coordinator assigns a request to your unit, it will appear here." /> : (
        <div className="ambulance__queue">{active.map((item) => <RequestCard key={item.id} item={item} lastPos={lastPos ? { latitude: lastPos.latitude, longitude: lastPos.longitude } : null} onAction={act} />)}</div>
      )}
    </div>
  );
}

export function DriverAmbulanceHistoryScreen() {
  const { items, error, load } = useDriverData("history");
  return (
    <div className="page ambulance-page">
      <div className="page__header">
        <div>
          <h1 className="page__title"><History size={22} /> Ambulance history</h1>
          <p className="page__subtitle">All ambulance requests and assignment history.</p>
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {items === null ? <Skeleton lines={5} /> : items.length === 0 ? <EmptyState title="No ambulance history" description="Completed and assigned ambulance requests will appear here." /> : (
        <div className="ambulance__queue">
          {items.map((item) => (
            <Card key={item.id} className="ambulance__queue-card">
              <div className="ambulance__queue-head">
                <div className="ambulance__queue-title"><Ambulance size={16} /> <strong>#{item.id} · {item.emergency_type.replace(/_/g, " ")}</strong></div>
                <span className={`badge badge--${item.status === "completed" ? "done" : item.status === "cancelled" ? "cancelled" : "pending"}`}>{item.status.replace(/_/g, " ")}</span>
              </div>
              <div className="ambulance__queue-meta">
                <span><Clock3 size={14} /> Requested {fmt(item.requested_at)}</span>
                {item.dispatched_at && <span>Dispatched {fmt(item.dispatched_at)}</span>}
                {item.completed_at && <span>Completed {fmt(item.completed_at)}</span>}
              </div>
              <p className="ambulance__queue-patient"><strong>{item.patient_name || `Patient #${item.patient}`}</strong>{item.pickup_address ? ` · ${item.pickup_address}` : ""}</p>
              <p className="muted">{item.assigned_unit ? `Assigned: ${item.assigned_unit}` : "Not assigned"}{item.assigned_phone ? ` (${item.assigned_phone})` : ""}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// Backward-compatible export name
export const DriverAmbulanceScreen = DriverDispatchesScreen;
