import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Ambulance, Plus, Save } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { createAmbulanceUnit, listAmbulanceUnits, updateAmbulanceUnit, type AmbulanceUnit } from "../api/ambulance";
import { apiGet } from "../api/client";

type DriverUser = { id: number; first_name: string; last_name: string; username: string; email: string; role: string };
const empty = { name: "", plate_number: "", driver_name: "", phone: "", unit_type: "basic", base_name: "", is_active: true, is_available: true, driver_user_id: "" as string | number };

export function AdminAmbulanceUnitsScreen() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [items, setItems] = useState<AmbulanceUnit[] | null>(null);
  const [drivers, setDrivers] = useState<DriverUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<any>(empty);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const [r, d] = await Promise.all([
        listAmbulanceUnits(false),
        apiGet<DriverUser[]>("/admin/users/", { role: "driver" }).catch(() => ({ data: [] as any })),
      ]);
      setItems(r.data ?? []);
      const dr = (d as any).data;
      setDrivers(Array.isArray(dr) ? dr : (dr?.results ?? []));
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : t("common.tryAgainError")); }
  }
  useEffect(() => { void load(); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form, driver_user_id: form.driver_user_id ? Number(form.driver_user_id) : null };
      await createAmbulanceUnit(payload);
      notify("success", "Ambulance unit saved.");
      setForm(empty);
      await load();
    } catch (e) { notify("error", e instanceof Error ? e.message : t("common.tryAgainError")); }
    finally { setSaving(false); }
  }

  async function toggle(unit: AmbulanceUnit, patch: Partial<AmbulanceUnit>) {
    try { await updateAmbulanceUnit(unit.id, patch); await load(); }
    catch (e) { notify("error", e instanceof Error ? e.message : t("common.tryAgainError")); }
  }

  async function assignDriver(unit: AmbulanceUnit, driverUserId: string) {
    try {
      await updateAmbulanceUnit(unit.id, { driver_user_id: driverUserId ? Number(driverUserId) : null } as any);
      notify("success", "Driver assignment updated.");
      await load();
    } catch (e) { notify("error", e instanceof Error ? e.message : t("common.tryAgainError")); }
  }

  const driverLabel = (id?: number | null) => {
    if (!id) return "No driver account assigned";
    const d = drivers.find((x) => x.id === id);
    return d ? `${d.first_name} ${d.last_name}`.trim() || d.username || d.email : `Driver #${id}`;
  };

  return (
    <div className="page ambulance-page">
      <div className="page__header">
        <div>
          <h1 className="page__title"><Ambulance size={22} /> Ambulance units</h1>
          <p className="page__subtitle">Manage ambulance units and drivers for fast-track dispatch.</p>
        </div>
      </div>

      <Card className="ambulance__request-card ambulance-unit-form">
        <div className="ambulance__request-head">
          <div className="ambulance__request-icon"><Plus size={20} /></div>
          <div>
            <h2 className="ambulance__request-title">Add unit</h2>
            <p className="ambulance__request-sub">Register an ambulance unit so coordinators can assign it to fast-track requests.</p>
          </div>
        </div>

        <form className="ambulance__form" onSubmit={submit}>
          <div className="ambulance__form-grid">
            <label className="form__label ambulance__field">
              <span className="ambulance__label">Unit name</span>
              <input className="input ambulance__input" placeholder="e.g. Ambulance 01" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </label>
            <label className="form__label ambulance__field">
              <span className="ambulance__label">Plate number</span>
              <input className="input ambulance__input" placeholder="e.g. T 123 ABC" value={form.plate_number} onChange={(e) => setForm({ ...form, plate_number: e.target.value })} />
            </label>
            <label className="form__label ambulance__field">
              <span className="ambulance__label">Driver name</span>
              <input className="input ambulance__input" placeholder="Driver full name" value={form.driver_name} onChange={(e) => setForm({ ...form, driver_name: e.target.value })} />
            </label>
            <label className="form__label ambulance__field">
              <span className="ambulance__label">Driver phone</span>
              <input className="input ambulance__input" placeholder="+255..." value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </label>
            <label className="form__label ambulance__field">
              <span className="ambulance__label">Unit type</span>
              <select className="input ambulance__input" value={form.unit_type} onChange={(e) => setForm({ ...form, unit_type: e.target.value })}>
                <option value="basic">Basic</option>
                <option value="icu">ICU</option>
                <option value="neonatal">Neonatal</option>
                <option value="maternity">Maternity</option>
              </select>
            </label>
            <label className="form__label ambulance__field">
              <span className="ambulance__label">Base / station</span>
              <input className="input ambulance__input" placeholder="Hospital or station name" value={form.base_name} onChange={(e) => setForm({ ...form, base_name: e.target.value })} />
            </label>
            <label className="form__label ambulance__field">
              <span className="ambulance__label">Driver account (for /driver app)</span>
              <select className="input ambulance__input" value={form.driver_user_id} onChange={(e) => setForm({ ...form, driver_user_id: e.target.value })}>
                <option value="">No driver account linked</option>
                {drivers.map((d) => <option key={d.id} value={d.id}>{(d.first_name || d.username)} {d.last_name} ({d.email})</option>)}
              </select>
            </label>
          </div>

          <div className="ambulance__form-actions">
            <p className="muted ambulance__form-note"><Ambulance size={14} /> Saved units appear below and can be assigned by coordinators during dispatch.</p>
            <Button type="submit" loading={saving} className="ambulance-unit-form__submit"><Save size={15} /> Save unit</Button>
          </div>
        </form>
      </Card>

      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {items === null ? <Skeleton lines={4} /> : items.length === 0 ? <EmptyState title="No ambulance units" description="Add your first ambulance unit to enable fast dispatch assignment." /> : (
        <div className="ambulance__queue">
          {items.map((u) => (
            <Card key={u.id} className="ambulance__queue-card">
              <div className="ambulance__queue-head">
                <div className="ambulance__queue-title"><Ambulance size={16} /> <strong>{u.name}</strong> {u.plate_number ? <span className="muted">({u.plate_number})</span> : null}</div>
                <span className={`badge badge--${u.is_available ? "done" : "cancelled"}`}>{u.is_available ? "Available" : "Busy"}</span>
              </div>
              <p className="muted">{u.driver_name || "No driver name"} {u.phone ? `· ${u.phone}` : ""} {u.base_name ? `· ${u.base_name}` : ""} · {u.unit_type}</p>
              <p className="muted"><strong>Driver app account:</strong> {driverLabel((u as any).driver_user_id)}</p>
              <div className="ambulance__dispatch-form" style={{ marginTop: 10 }}>
                <select className="input" value={(u as any).driver_user_id ?? ""} onChange={(e) => void assignDriver(u, e.target.value)}>
                  <option value="">No driver account linked</option>
                  {drivers.map((d) => <option key={d.id} value={d.id}>{(d.first_name || d.username)} {d.last_name} ({d.email})</option>)}
                </select>
              </div>
              <div className="ambulance__queue-actions">
                <Button variant="secondary" onClick={() => void toggle(u, { is_available: !u.is_available })}>{u.is_available ? "Mark busy" : "Mark available"}</Button>
                <Button variant="secondary" onClick={() => void toggle(u, { is_active: !u.is_active })}>{u.is_active ? "Deactivate" : "Activate"}</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
