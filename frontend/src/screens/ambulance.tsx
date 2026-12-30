import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { createAmbulanceRequest, listAmbulanceRequests, updateAmbulanceRequest } from "../api/ambulance";
import type { AmbulanceRequest } from "../api/types";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast, useSession } from "../state/app-context";
import { captureFix, directionsUrl, LocationError } from "../lib/location";
import { nearestAreaName, searchZanzibarAreas, type ZanzibarArea } from "../lib/zanzibar";
import { formatDateTime as intlDateTime } from "../lib/intl";
import { useRealtimeSync } from "../realtime/socket";
import { Ambulance, Phone, MapPin, Clock3, AlertTriangle, CheckCircle2, XCircle, Navigation } from "lucide-react";

const EMERGENCY_TYPES = [
  "accident",
  "maternity",
  "breathing",
  "severe_bleeding",
  "injury",
  "transfer",
  "other",
] as const;

const OPEN = new Set(["requested", "dispatched", "en_route", "arrived", "transporting"]);

function fmt(iso?: string | null) {
  if (!iso) return "";
  return intlDateTime(new Date(iso), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function labelType(t: (k: string, o?: any) => string, v: string) {
  const key = `ambulance.types.${v}`;
  const out = t(key);
  return out === key ? v.replace(/_/g, " ") : out;
}

function statusLabel(t: (k: string, o?: any) => string, s: string) {
  const key = `ambulance.status.${s}`;
  const out = t(key);
  return out === key ? s.replace(/_/g, " ") : out;
}

export function PatientAmbulanceScreen() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { user } = useSession();
  const [items, setItems] = useState<AmbulanceRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [pickup, setPickup] = useState<{ latitude: number; longitude: number } | null>(null);
  const [pickupAddress, setPickupAddress] = useState("");
  const [pickupSuggestions, setPickupSuggestions] = useState<ZanzibarArea[]>([]);
  const [showPickupSuggestions, setShowPickupSuggestions] = useState(false);
  const [emergencyType, setEmergencyType] = useState<string>("accident");
  const [notes, setNotes] = useState("");
  const [patientCount, setPatientCount] = useState(1);
  const [contactPhone, setContactPhone] = useState(user?.phone || "");

  const load = useCallback(async () => {
    try {
      const res = await listAmbulanceRequests();
      setItems(res.data ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.tryAgainError"));
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["ambulance.created", "ambulance.updated"] });

  const active = useMemo(() => (items ?? []).find((r) => OPEN.has(r.status)) ?? null, [items]);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => { void load(); }, 15000);
    return () => window.clearInterval(id);
  }, [active, load]);

  async function useMyLocation() {
    setLocating(true);
    try {
      const fix = await captureFix();
      setPickup({ latitude: fix.latitude, longitude: fix.longitude });
      const area = nearestAreaName(fix);
      if (area) setPickupAddress(area);
      setPickupSuggestions([]);
      setShowPickupSuggestions(false);
      notify("success", t("ambulance.locationCaptured"));
    } catch (e) {
      notify("error", e instanceof LocationError ? e.message : t("ambulance.locationFailed"));
    } finally {
      setLocating(false);
    }
  }

  function onPickupAddressChange(value: string) {
    setPickupAddress(value);
    const matches = searchZanzibarAreas(value, 6);
    setPickupSuggestions(matches);
    setShowPickupSuggestions(matches.length > 0);
    // typing manually invalidates the previously selected/captured coordinates
    // unless the text still exactly matches the selected place (handled on select)
    setPickup(null);
  }

  function selectPickupSuggestion(area: ZanzibarArea) {
    const label = `${area.name}, ${area.district}`;
    setPickupAddress(label);
    setPickup({ latitude: area.latitude, longitude: area.longitude });
    setPickupSuggestions([]);
    setShowPickupSuggestions(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pickup) { notify("error", t("ambulance.locationRequired")); return; }
    setSaving(true);
    try {
      await createAmbulanceRequest({
        emergency_type: emergencyType,
        notes: notes.trim(),
        patient_count: patientCount,
        contact_phone: contactPhone.trim(),
        pickup_latitude: pickup.latitude,
        pickup_longitude: pickup.longitude,
        pickup_address: pickupAddress.trim(),
      });
      notify("success", t("ambulance.requested"));
      setNotes("");
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("common.tryAgainError"));
    } finally {
      setSaving(false);
    }
  }

  async function cancelRequest() {
    if (!active) return;
    if (!window.confirm(t("ambulance.cancelConfirm"))) return;
    try {
      await updateAmbulanceRequest(active.id, { status: "cancelled", cancelled_reason: "Cancelled by patient" });
      notify("success", t("ambulance.cancelled"));
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("common.tryAgainError"));
    }
  }

  const hotline = ((import.meta as any).env?.VITE_AMBULANCE_HOTLINE as string | undefined) || "112";

  return (
    <div className="page ambulance-page">
      <div className="ambulance__hero">
        <span className="ambulance__hero-icon"><Ambulance size={26} /></span>
        <div>
          <h1 className="page__title">{t("ambulance.title")}</h1>
          <p className="page__subtitle">{t("ambulance.subtitle")}</p>
        </div>
      </div>

      <Card className="ambulance__callout">
        <div className="ambulance__callout-row">
          <AlertTriangle size={18} />
          <div>
            <strong>{t("ambulance.callFirstTitle")}</strong>
            <p>{t("ambulance.callFirstBody")}</p>
          </div>
        </div>
        <a className="btn btn--primary ambulance__call-btn" href={`tel:${hotline}`}>
          <Phone size={16} /> {t("ambulance.callNow", { number: hotline })}
        </a>
      </Card>

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      {items === null ? <Skeleton lines={5} /> : active ? (
        <Card className="ambulance__status">
          <div className="ambulance__status-head">
            <span className={`badge badge--${active.status === "completed" ? "done" : active.status === "cancelled" ? "cancelled" : "pending"}`}>
              {statusLabel(t, active.status)}
            </span>
            <span className="muted"><Clock3 size={14} /> {t("ambulance.requestedAt")} {fmt(active.requested_at)}</span>
          </div>
          <h2 className="ambulance__status-title">{labelType(t, active.emergency_type)}</h2>
          {active.pickup_address && <p className="ambulance__line"><MapPin size={14} /> {active.pickup_address}</p>}
          {active.contact_phone && <p className="ambulance__line"><Phone size={14} /> {active.contact_phone}</p>}
          {active.assigned_unit && (
            <p className="ambulance__line"><Ambulance size={14} /> {t("ambulance.assignedUnit")}: <strong>{active.assigned_unit}</strong>
              {active.assigned_phone ? <> · <a href={`tel:${active.assigned_phone}`}>{active.assigned_phone}</a></> : null}
              {active.eta_minutes != null ? <> · {t("ambulance.eta", { minutes: active.eta_minutes })}</> : null}
            </p>
          )}
          {active.pickup_latitude && active.pickup_longitude && (
            <a className="ambulance__map-link" href={directionsUrl({ latitude: active.pickup_latitude, longitude: active.pickup_longitude }) || "#"} target="_blank" rel="noreferrer">
              <Navigation size={14} /> {t("ambulance.openMap")}
            </a>
          )}
          <div className="ambulance__steps">
            {["requested", "dispatched", "en_route", "arrived", "completed"].map((s) => {
              const order = ["requested", "dispatched", "en_route", "arrived", "transporting", "completed"];
              const currentIdx = order.indexOf(active.status);
              const stepIdx = order.indexOf(s);
              const done = active.status === "cancelled" ? false : stepIdx <= currentIdx;
              return <span key={s} className={`ambulance__step${done ? " is-done" : ""}`}>{done ? <CheckCircle2 size={14} /> : <span className="ambulance__step-dot" />} {statusLabel(t, s)}</span>;
            })}
          </div>
          {active.status !== "completed" && active.status !== "cancelled" && (
            <Button variant="secondary" onClick={() => void cancelRequest()}><XCircle size={15} /> {t("ambulance.cancelRequest")}</Button>
          )}
        </Card>
      ) : (
        <Card className="ambulance__request-card">
          <div className="ambulance__request-head">
            <div className="ambulance__request-icon"><Ambulance size={20} /></div>
            <div>
              <h2 className="ambulance__request-title">{t("ambulance.requestTitle")}</h2>
              <p className="ambulance__request-sub">{t("ambulance.requestHelp")}</p>
            </div>
          </div>

          <form className="ambulance__form" onSubmit={submit}>
            <div className="ambulance__form-grid">
              <label className="form__label ambulance__field">
                <span className="ambulance__label">{t("ambulance.emergencyType")}</span>
                <select className="input ambulance__input" value={emergencyType} onChange={(e) => setEmergencyType(e.target.value)}>
                  {EMERGENCY_TYPES.map((v) => <option key={v} value={v}>{labelType(t, v)}</option>)}
                </select>
              </label>

              <label className="form__label ambulance__field">
                <span className="ambulance__label">{t("ambulance.patientCount")}</span>
                <input className="input ambulance__input" type="number" min={1} max={20} value={patientCount} onChange={(e) => setPatientCount(Number(e.target.value || 1))} />
              </label>

              <label className="form__label ambulance__field">
                <span className="ambulance__label">{t("ambulance.contactPhone")}</span>
                <input className="input ambulance__input" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder={t("ambulance.contactPhonePlaceholder")} />
              </label>

              <label className="form__label ambulance__field ambulance__field--pickup">
                <span className="ambulance__label">{t("ambulance.pickupAddress")}</span>
                <div className="ambulance__pickup-wrap">
                  <input
                    className="input ambulance__input"
                    value={pickupAddress}
                    onChange={(e) => onPickupAddressChange(e.target.value)}
                    onFocus={() => { if (pickupSuggestions.length > 0) setShowPickupSuggestions(true); }}
                    onBlur={() => { window.setTimeout(() => setShowPickupSuggestions(false), 120); }}
                    placeholder={t("ambulance.pickupPlaceholder")}
                    autoComplete="off"
                  />
                  {showPickupSuggestions && pickupSuggestions.length > 0 && (
                    <div className="ambulance__suggestions" role="listbox">
                      {pickupSuggestions.map((area) => (
                        <button
                          key={`${area.name}-${area.latitude}-${area.longitude}`}
                          type="button"
                          className="ambulance__suggestion"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => selectPickupSuggestion(area)}
                        >
                          <MapPin size={14} />
                          <span className="ambulance__suggestion-main">
                            <strong>{area.name}</strong>
                            <small>{area.district}, {area.region}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </label>
            </div>

            <div className={`ambulance__location-box${pickup ? " is-ready" : ""}`}>
              <div className="ambulance__location-box-top">
                <div>
                  <strong><MapPin size={15} /> {pickup ? (pickupAddress || nearestAreaName(pickup) || t("ambulance.locationUpdated")) : t("ambulance.useMyLocation")}</strong>
                  <p className="muted" style={{ margin: "4px 0 0" }}>
                    {pickup
                      ? (pickupAddress ? t("ambulance.locationConfirmed") : t("ambulance.locationCaptured"))
                      : t("ambulance.locationRequired")}
                  </p>
                </div>
                <Button type="button" variant={pickup ? "secondary" : "primary"} onClick={() => void useMyLocation()} loading={locating}>
                  <MapPin size={15} /> {pickup ? t("ambulance.locationUpdated") : t("ambulance.useMyLocation")}
                </Button>
              </div>
            </div>

            <label className="form__label ambulance__field">
              <span className="ambulance__label">{t("ambulance.notes")}</span>
              <textarea className="input ambulance__input ambulance__textarea" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("ambulance.notesPlaceholder")} />
            </label>

            <div className="ambulance__form-actions">
              <p className="muted ambulance__form-note"><AlertTriangle size={14} /> {t("ambulance.callFirstBody")}</p>
              <Button type="submit" loading={saving} disabled={!pickup} className="ambulance__submit">
                <Ambulance size={16} /> {t("ambulance.submit")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {items && items.length > 0 && (
        <section className="ambulance__history">
          <h2 className="section__title">{t("ambulance.recentRequests")}</h2>
          <div className="ambulance__list">
            {items.slice(0, 5).map((r) => (
              <Card key={r.id} className="ambulance__history-card">
                <div className="ambulance__history-top">
                  <strong>{labelType(t, r.emergency_type)}</strong>
                  <span className={`badge badge--${r.status === "completed" ? "done" : r.status === "cancelled" ? "cancelled" : "pending"}`}>{statusLabel(t, r.status)}</span>
                </div>
                <p className="muted">{fmt(r.requested_at)}{r.pickup_address ? ` · ${r.pickup_address}` : ""}</p>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
