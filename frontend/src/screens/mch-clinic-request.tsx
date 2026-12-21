import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { apiPost } from "../api/client";
import { Card, Button } from "../components/ui";

export function MchClinicRequestScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [preferredClinic, setPreferredClinic] = useState("");
  const [preferredDate, setPreferredDate] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: any) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await apiPost("/rch/?action=create", {
        preferred_clinic: preferredClinic,
        preferred_date: preferredDate,
        phone,
        notes,
      });
      navigate("/mch-clinic/success");
    } catch (err: any) {
      setError(err?.message || t("mch.failed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("mch.service")}</p>
          <h1>{t("mch.requestTitle")}</h1>
          <p>{t("mch.requestSubtitle")}</p>
        </div>
      </div>
      <Card className="admin-form-card">
        <form onSubmit={submit} className="admin-form-grid">
          <div className="admin-field">
            <label htmlFor="mchPreferredClinic">{t("mch.preferredClinic")}</label>
            <input
              id="mchPreferredClinic"
              type="text"
              value={preferredClinic}
              placeholder={t("mch.preferredClinicPlaceholder")}
              onChange={(e) => setPreferredClinic(e.target.value)}
              required
            />
          </div>
          <div className="admin-field">
            <label htmlFor="mchPreferredDate">{t("mch.preferredDate")}</label>
            <input
              id="mchPreferredDate"
              type="date"
              min={new Date().toISOString().slice(0, 10)}
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
              required
            />
          </div>
          <div className="admin-field">
            <label htmlFor="mchPhone">{t("mch.phone")}</label>
            <input
              id="mchPhone"
              type="tel"
              value={phone}
              placeholder={t("mch.phonePlaceholder")}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="admin-field admin-field--wide">
            <label htmlFor="mchNotes">{t("mch.notes")}</label>
            <textarea
              id="mchNotes"
              value={notes}
              placeholder={t("mch.notesPlaceholder")}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          {error && <p className="form-note form-note--error admin-field--wide">{error}</p>}
          <div className="admin-form-actions admin-field--wide">
            <Button type="submit" loading={saving}>
              {t("mch.submit")}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
