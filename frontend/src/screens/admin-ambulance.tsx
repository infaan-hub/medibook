import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Ambulance, Plus, Save } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";
import { createAmbulanceUnit, listAmbulanceUnits, updateAmbulanceUnit, type AmbulanceUnit } from "../api/ambulance";

const empty = { name: "", plate_number: "", driver_name: "", phone: "", unit_type: "basic", base_name: "", is_active: true, is_available: true };

export function AdminAmbulanceUnitsScreen() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [items, setItems] = useState<AmbulanceUnit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<any>(empty);
  const [saving, setSaving] = useState(false);

  async function load() {
    try { const r = await listAmbulanceUnits(false); setItems(r.data ?? []); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : t("common.tryAgainError")); }
  }
  useEffect(() => { void load(); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createAmbulanceUnit(form);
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

  return (
    <div className="page ambulance-page">
      <div className="page__header">
        <div>
          <h1 className="page__title"><Ambulance size={22} /> Ambulance units</h1>
          <p className="page__subtitle">Manage ambulance units and drivers for fast-track dispatch.</p>
        </div>
      </div>

      <Card>
        <h2 className="section__title"><Plus size={16} /> Add unit</h2>
        <form className="form" onSubmit={submit}>
          <div className="ambulance__dispatch-form">
            <input className="input" placeholder="Unit name (e.g. Ambulance 01)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <input className="input" placeholder="Plate number" value={form.plate_number} onChange={(e) => setForm({ ...form, plate_number: e.target.value })} />
            <input className="input" placeholder="Driver name" value={form.driver_name} onChange={(e) => setForm({ ...form, driver_name: e.target.value })} />
            <input className="input" placeholder="Driver phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <select className="input" value={form.unit_type} onChange={(e) => setForm({ ...form, unit_type: e.target.value })}>
              <option value="basic">Basic</option><option value="icu">ICU</option><option value="neonatal">Neonatal</option><option value="maternity">Maternity</option>
            </select>
            <input className="input" placeholder="Base / station" value={form.base_name} onChange={(e) => setForm({ ...form, base_name: e.target.value })} />
          </div>
          <Button type="submit" loading={saving}><Save size={15} /> Save unit</Button>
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
              <p className="muted">{u.driver_name || "No driver"} {u.phone ? `· ${u.phone}` : ""} {u.base_name ? `· ${u.base_name}` : ""} · {u.unit_type}</p>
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
