/**
 * RCH registration (/rch/new) + RCH entry redirect (/rch).
 *
 * Staff (doctor, coordinator, admin) register an MCH Clinic request for a
 * chosen patient: the patient picker is backed by the staff patient directory
 * (GET /api/rch/patients/). The request starts as pending; accepting it creates
 * the RCH4 record with a seeded ANC 1 visit. Patients are sent to their own
 * MCH Clinic screens, where they request for themselves.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Search } from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { Button, Card } from "../components/ui";
import { useSession, useToast } from "../state/app-context";

/** /rch → the signed-in user's RCH home. */
export function RchHomeRedirect() {
  const { user } = useSession();
  // RequireSession already sends guests to /login.
  if (!user) return null;
  if (user.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (user.role === "doctor") return <Navigate to="/doctor/rch" replace />;
  if (user.role === "coordinator") return <Navigate to="/coordinator/rch" replace />;
  if (user.role === "admin") return <Navigate to="/admin/rch" replace />;
  return <Navigate to="/dashboard" replace />;
}

interface PatientOption {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  phone: string | null;
}

export function RchRegisterScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useSession();
  const { notify } = useToast();
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [patientsLoading, setPatientsLoading] = useState(true);
  const [patientSearch, setPatientSearch] = useState("");
  const [patientId, setPatientId] = useState("");
  const [preferredClinic, setPreferredClinic] = useState("");
  const [preferredDate, setPreferredDate] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const isStaff = !!user && user.role !== "patient";

  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    (async () => {
      setPatientsLoading(true);
      try {
        const res = await apiGet<PatientOption[]>("/rch/patients/");
        if (!cancelled) setPatients(res.data ?? []);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || t("rch.registerPatientsError"));
      } finally {
        if (!cancelled) setPatientsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isStaff, t]);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) =>
      [p.first_name, p.last_name, p.username, p.phone ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [patients, patientSearch]);

  function choosePatient(value: string) {
    setPatientId(value);
    const chosen = patients.find((p) => String(p.id) === value);
    // Offer the patient's on-file phone number, never overwriting typed input.
    if (chosen?.phone && !phone) setPhone(chosen.phone);
  }

  async function submit(e: any) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (!patientId) throw new Error(t("rch.selectPatientRequired"));
      const res = await apiPost<any>("/rch/?action=create", {
        patient_id: Number(patientId),
        preferred_clinic: preferredClinic,
        preferred_date: preferredDate,
        phone,
        notes,
      });
      notify("success", t("rch.registerSuccess", { id: res?.data?.id ?? "" }));
      navigate("/rch");
    } catch (err: any) {
      setError(err?.message || t("rch.registerError"));
    } finally {
      setSaving(false);
    }
  }

  // The register form is a staff tool; patients request for themselves.
  if (user?.role === "patient") return <Navigate to="/mch-clinic/request" replace />;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.registerTitle")}</h1>
          <p>{t("rch.registerSubtitle")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/rch" className="doctor-outline-button">
            <ArrowLeft size={16} /> {t("rch.backToRch")}
          </Link>
        </div>
      </div>
      <Card className="admin-form-card">
        <form onSubmit={submit} className="admin-form-grid">
          <div className="admin-field admin-field--wide">
            <label htmlFor="rchPatientSearch">{t("rch.searchPatient")}</label>
            <div className="admin-search">
              <Search size={16} />
              <input
                id="rchPatientSearch"
                type="search"
                value={patientSearch}
                placeholder={t("rch.searchPatientPlaceholder")}
                onChange={(e) => setPatientSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="admin-field admin-field--wide">
            <label htmlFor="rchPatient">{t("rch.selectPatient")}</label>
            <select
              id="rchPatient"
              value={patientId}
              onChange={(e) => choosePatient(e.target.value)}
              required
            >
              <option value="">
                {patientsLoading ? t("rch.loadingPatients") : t("rch.selectPatientPlaceholder")}
              </option>
              {filteredPatients.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {`${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || p.username} · {p.username}
                </option>
              ))}
            </select>
            {!patientsLoading && filteredPatients.length === 0 && (
              <small>{t("rch.noPatients")}</small>
            )}
          </div>
          <div className="admin-field">
            <label htmlFor="rchPreferredClinic">{t("rch.preferredClinic")}</label>
            <input
              id="rchPreferredClinic"
              type="text"
              value={preferredClinic}
              placeholder={t("mch.preferredClinicPlaceholder")}
              onChange={(e) => setPreferredClinic(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label htmlFor="rchPreferredDate">{t("rch.preferredDate")}</label>
            <input
              id="rchPreferredDate"
              type="date"
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label htmlFor="rchPhone">{t("rch.phone")}</label>
            <input
              id="rchPhone"
              type="tel"
              value={phone}
              placeholder={t("mch.phonePlaceholder")}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="admin-field admin-field--wide">
            <label htmlFor="rchNotes">{t("rch.notes")}</label>
            <textarea
              id="rchNotes"
              value={notes}
              placeholder={t("rch.registerNotesPlaceholder")}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          {error && <p className="form-note form-note--error admin-field--wide">{error}</p>}
          <div className="admin-form-actions admin-field--wide">
            <Button type="submit" loading={saving} disabled={patientsLoading}>
              {t("rch.registerSubmit")}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
