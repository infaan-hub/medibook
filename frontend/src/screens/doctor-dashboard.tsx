/**
 * PHASE 12 — Doctor Dashboard (§61): dashboard stats, appointment management
 * with accept/reject/complete/cancel actions, pending/accepted/done tabs.
 */

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "../i18n";
import { formatDate as intlDate } from "../lib/intl";
import {
  cancelAppointment,
  completeAppointment,
  confirmAppointment,
  deleteAppointment,
  listDoctorAppointments,
  rejectAppointment,
  rescheduleAppointment,
  updateAppointment,
} from "../api/appointments";
import { apiGet } from "../api/client";
import { getQueue, startConsultation, checkIn, type QueueSlot } from "../api/queue";
import { respondToEmergency } from "../api/emergency";
import { getMyDoctorProfile } from "../api/doctors";
import { getPatientProfileById } from "../api/patients";
import {
  downloadDoctorSummaryReport,
  viewDoctorSummaryReport,
  type ReportPeriodParams,
} from "../api/reports";
import type { Appointment, DoctorProfile, PatientProfile } from "../api/types";
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { GraduationCap, Brain, Baby } from "lucide-react";
import { useToast } from "../state/app-context";
import { useRealtimeEvent, useRealtimeSync } from "../realtime/socket";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  MoreHorizontal,
  Settings2,
  Stethoscope,
  Users,
  XCircle,
  Ban,
  Pencil,
  User,
  Droplet,
  AlertTriangle,
  UserCheck,
  Play,
  Eye,
  Download,
  House,
  MapPin,
} from "lucide-react";

function message(error: unknown): string {
  return error instanceof Error ? error.message : i18n.t("common.tryAgainError");
}

function formatDate(d: string): string {
  return intlDate(new Date(d + "T00:00:00"), {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatTime(t: string): string {
  const [h, m] = t.split(":");
  const hour = Number(h);
  return `${hour % 12 || 12}:${m} ${hour < 12 ? "AM" : "PM"}`;
}

function localDayKey(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/* ======================================
   PATIENT NAME (lookup by ID)
   ====================================== */

function PatientName({ patientId }: { patientId: number }) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    apiGet<{ first_name: string; last_name: string; email: string }>(`/patients/${patientId}/`)
      .then((r) => {
        const fn = r.data.first_name || "";
        const ln = r.data.last_name || "";
        const full = `${fn} ${ln}`.trim();
        setName(full || r.data.email || i18n.t("appointments.doctorNumber", { id: patientId }));
      })
      .catch(() => setName(`Patient #${patientId}`));
  }, [patientId]);
  return <>{name ?? `Patient #${patientId}`}</>;
}

/* ======================================
   APPOINTMENT ROW (with action buttons)
   ====================================== */

/** Compact waiting-room chip: "#2 in line · 12 min" / "In consultation". */
function QueueChip({ queue }: { queue: QueueSlot }) {
  const { t } = useTranslation();
  if (queue.being_seen) {
    return <span className="queue-badge queue-badge--live">{t("appointments.inConsultation")}</span>;
  }
  if (queue.position === null) {
    return <span className="queue-badge queue-badge--idle">{t("appointments.notCheckedInPatient")}</span>;
  }
  return (
    <span className="queue-badge">
      {t("appointments.queuePosition", { position: queue.position })}
      {queue.waited_minutes !== null ? ` · ${t("appointments.waitedMinutes", { count: queue.waited_minutes })}` : ""}
    </span>
  );
}

function AppointmentRow({
  appointment,
  onAction,
  onChanged,
  queue,
}: {
  appointment: Appointment;
  onAction: (id: number, action: string) => Promise<void>;
  onChanged?: () => void;
  queue?: QueueSlot | null;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [acting, setActing] = useState(false);
  const [queueBusy, setQueueBusy] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState(appointment.notes);
  const [showReschedule, setShowReschedule] = useState(false);
  const [reschedDate, setReschedDate] = useState(appointment.appointment_date);
  const [reschedTime, setReschedTime] = useState("");
  const [reschedBusy, setReschedBusy] = useState(false);
  const [reschedError, setReschedError] = useState<string | null>(null);
  const [showMedical, setShowMedical] = useState(false);
  const [patientMedical, setPatientMedical] = useState<PatientProfile | null>(null);
  const [medicalNote, setMedicalNote] = useState<string | null>(null);
  const [medicalLoading, setMedicalLoading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  async function handleAction(action: string) {
    setActing(true);
    try {
      await onAction(appointment.id, action);
    } finally {
      setActing(false);
    }
  }

  /* ---- Waiting room (phase 11) ---- */

  async function handleCheckIn() {
    setQueueBusy(true);
    try {
      const result = await checkIn(appointment.id);
      notify("success", result.message || t("appointments.checkedInToast"));
      onChanged?.();
    } catch (e) {
      notify("error", message(e));
    } finally {
      setQueueBusy(false);
    }
  }

  async function handleStartConsultation() {
    setQueueBusy(true);
    try {
      if (appointment.appointment_type === "EMERGENCY") {
        await respondToEmergency(appointment.id, "in-progress");
        notify("success", t("appointments.emergencyStartedToast"));
        onChanged?.();
        navigate(`/doctor/medical-treatment/emergency?patient=${appointment.patient}&appointment=${appointment.id}`);
        return;
      }
      await startConsultation(appointment.id);
      notify("success", t("appointments.consultationStartedToast"));
      onChanged?.();
      navigate(`/doctor/medical-treatment?patient=${appointment.patient}&appointment=${appointment.id}`);
    } catch (e) {
      notify("error", message(e));
    } finally {
      setQueueBusy(false);
    }
  }

  async function handleSaveNotes(e: FormEvent) {
    e.preventDefault();
    setActing(true);
    try {
      await updateAppointment(appointment.id, { notes });
    } finally {
      setActing(false);
    }
  }

  function toggleMedical() {
    if (showMedical) {
      setShowMedical(false);
      return;
    }
    setShowMedical(true);
    if (patientMedical) return;
    setMedicalLoading(true);
    getPatientProfileById(appointment.patient)
      .then((r) => {
        const profile = r.data && Object.keys(r.data).length ? r.data : null;
        setPatientMedical(profile);
        setMedicalNote(profile ? null : r.message || null);
      })
      .catch((e) => {
        setPatientMedical(null);
        setMedicalNote(message(e));
      })
      .finally(() => setMedicalLoading(false));
  }

  async function handleReschedule() {
    if (!reschedTime) return;
    setReschedBusy(true);
    setReschedError(null);

    // Compute end time = start + 30 minutes.
    const [startH, startM] = reschedTime.split(":").map(Number);
    const startSec = startH * 3600 + startM * 60;
    const endSec = startSec + 30 * 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    const startTime = `${pad(Math.floor(startSec / 3600))}:${pad(Math.floor((startSec % 3600) / 60))}:00`;
    const endTime = `${pad(Math.floor(endSec / 3600))}:${pad(Math.floor((endSec % 3600) / 60))}:00`;

    try {
      await rescheduleAppointment(appointment.id, {
        appointment_date: reschedDate,
        start_time: startTime,
        end_time: endTime,
      });
      notify("success", t("appointments.rescheduledToast"));
      setShowReschedule(false);
      onChanged?.();
    } catch (e) {
      setReschedError(message(e));
    } finally {
      setReschedBusy(false);
    }
  }

  const canReschedule =
    appointment.status === "pending" || appointment.status === "accepted";

  /* Emergency rows keep their dedicated accept → in-progress → done lifecycle. */
  const isEmergency = appointment.appointment_type === "EMERGENCY";
  const isHomeService = appointment.appointment_type === "HOME_SERVICE";
  const canDelete = !isEmergency || appointment.status === "done";

  const statusConfig = {
    pending: { icon: <Clock3 size={14} />, label: t("appointments.status.pending"), color: "var(--color-status-pending)" },
    accepted: { icon: <CheckCircle2 size={14} />, label: t("appointments.status.accepted"), color: "var(--color-status-accepted)" },
    in_progress: { icon: <Play size={14} />, label: t("appointments.status.in_progress"), color: "var(--color-status-in-progress, #2563eb)" },
    done: { icon: <CheckCircle2 size={14} />, label: t("appointments.status.done"), color: "var(--color-status-done)" },
    cancelled: { icon: <Ban size={14} />, label: t("appointments.status.cancelled"), color: "var(--color-status-cancelled)" },
    rejected: { icon: <XCircle size={14} />, label: t("appointments.status.rejected"), color: "var(--color-status-rejected)" },
    expired: { icon: <Clock3 size={14} />, label: t("appointments.status.expired"), color: "var(--color-status-expired, #6b7280)" },
  };

  const currentStatus = statusConfig[appointment.status] || statusConfig.pending;
  const consultationStarted = Boolean(appointment.consultation_started_at);
  const isAppointmentDay = appointment.appointment_date === localDayKey();

  return (
    <Card className={`appt-card appt-card--${appointment.status}`}>
      <div className="appt-card__top">
        <div className="appt-card__status-line">
          <span className="appt-card__status-dot" style={{ background: currentStatus.color }} />
          <span className="appt-card__status-label">{currentStatus.label}</span>
          <Badge status={appointment.status} />
          {queue && <QueueChip queue={queue} />}
        </div>
        <div className="appt-card__time">
          <CalendarClock size={14} />
          <span>{formatDate(appointment.appointment_date)}</span>
          <span className="appt-card__time-sep">·</span>
          <span>{formatTime(appointment.start_time)} – {formatTime(appointment.end_time)}</span>
        </div>
      </div>

      <div className="appt-card__body">
        <div className="appt-card__patient">
          <span className="appt-card__patient-label">{t("appointments.patient")}</span>
          <span className="appt-card__patient-name">
            <PatientName patientId={appointment.patient} />
          </span>
        </div>
        {appointment.reason && (
          <div className="appt-card__reason">
            <span className="appt-card__reason-label">{t("appointments.reason")}</span>
            <span className="appt-card__reason-text">{appointment.reason}</span>
          </div>
        )}
        {isHomeService && appointment.home_service_latitude != null && appointment.home_service_longitude != null && (
          <div className="appt-card__reason">
            <span className="appt-card__reason-label">{t("appointments.homeLocation")}</span>
            <a href={`https://www.google.com/maps/dir/?api=1&destination=${appointment.home_service_latitude},${appointment.home_service_longitude}`} target="_blank" rel="noreferrer">
              <MapPin size={13} /> {t("appointments.openPatientLocation")}
            </a>
          </div>
        )}
        {appointment.notes && (
          <div className="appt-card__notes">
            <span className="appt-card__notes-label">{t("appointments.clinicalNotes")}</span>
            <span className="appt-card__notes-text">{appointment.notes}</span>
          </div>
        )}

        <div className="appt-card__patient-medical">
          <button type="button" className="appt-card__medical-toggle" onClick={toggleMedical}>
            <User size={13} />
            {showMedical ? t("appointments.hideMedical") : t("appointments.viewMedical")}
          </button>
          {showMedical && (
            <div className="appt-card__medical-details">
              {medicalLoading ? (
                <span className="appt-card__medical-loading">{t("appointments.loadingMedical")}</span>
              ) : !patientMedical ? (
                <span className="appt-card__medical-loading">{medicalNote ?? t("appointments.noMedicalAvailable")}</span>
              ) : (
                <>
                  {patientMedical.blood_group && (
                    <div className="appt-card__medical-row">
                      <span className="appt-card__medical-label"><Droplet size={11} /> {t("appointments.blood")}</span>
                      <span className="appt-card__medical-value">{patientMedical.blood_group}</span>
                    </div>
                  )}
                  {patientMedical.date_of_birth && (
                    <div className="appt-card__medical-row">
                      <span className="appt-card__medical-label"><Clock3 size={11} /> Age</span>
                      <span className="appt-card__medical-value">
                        {Math.floor((Date.now() - new Date(patientMedical.date_of_birth + "T00:00:00").getTime()) / (365.25 * 24 * 60 * 60 * 1000))} {t("appointments.years")}
                      </span>
                    </div>
                  )}
                  {patientMedical.gender && (
                    <div className="appt-card__medical-row">
                      <span className="appt-card__medical-label"><User size={11} /> {t("settings.gender")}</span>
                      <span className="appt-card__medical-value">{patientMedical.gender}</span>
                    </div>
                  )}
                  {patientMedical.allergies && (
                    <div className="appt-card__medical-row">
                      <span className="appt-card__medical-label"><AlertTriangle size={11} /> {t("settings.allergies")}</span>
                      <span className="appt-card__medical-value">{patientMedical.allergies}</span>
                    </div>
                  )}
                  {patientMedical.medical_history && (
                    <div className="appt-card__medical-row">
                      <span className="appt-card__medical-label"><FileText size={11} /> {t("settings.medicalHistory")}</span>
                      <span className="appt-card__medical-value">{patientMedical.medical_history}</span>
                    </div>
                  )}
                  {!patientMedical.blood_group && !patientMedical.allergies && !patientMedical.medical_history && (
                    <span className="appt-card__medical-loading">{t("booking.noMedicalDetails")}</span>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="appt-card__actions">
        {appointment.status === "in_progress" || consultationStarted ? (
          <Link
            to={isEmergency
              ? `/doctor/medical-treatment/emergency?patient=${appointment.patient}&appointment=${appointment.id}`
              : `/doctor/medical-treatment?patient=${appointment.patient}&appointment=${appointment.id}`}
            className="btn btn--secondary"
          >
            <Stethoscope size={14} /> {t("appointments.visitRecord")}
          </Link>
        ) : null}
        {!isEmergency && !isHomeService && appointment.status === "accepted" && !appointment.checked_in_at && (
          <Button variant="secondary" disabled={!isAppointmentDay} loading={queueBusy} onClick={() => void handleCheckIn()}>
            <UserCheck size={14} /> {isAppointmentDay ? t("appointments.checkIn") : t("appointments.checkInOnDay")}
          </Button>
        )}
        {!isEmergency && appointment.status === "accepted" && (isHomeService || appointment.checked_in_at) && !consultationStarted && (
            <Button
              variant="primary"
              disabled={isHomeService && !isAppointmentDay}
              loading={queueBusy}
              onClick={() => void handleStartConsultation()}
            >
              <Play size={14} /> {isHomeService ? isAppointmentDay ? t("appointments.startConsultation") : t("appointments.startOnDay") : t("appointments.startConsultation")}
            </Button>
        )}
        {isEmergency && appointment.status === "accepted" && (
          <Button variant="primary" loading={queueBusy} onClick={() => void handleStartConsultation()}>
            <Play size={14} /> {t("appointments.startEmergency")}
          </Button>
        )}
        {isEmergency && appointment.status === "in_progress" && (
          <Button variant="primary" loading={acting} onClick={() => void handleAction("complete")}>
            <CheckCircle2 size={14} /> {t("appointments.done")}
          </Button>
        )}
        {appointment.status === "pending" && (
          <>
            <Button variant="primary" loading={acting} onClick={() => handleAction("confirm")}>
              <CheckCircle2 size={14} /> {t("appointments.accept")}
            </Button>
            <Button variant="danger" loading={acting} onClick={() => handleAction("reject")}>
              <XCircle size={14} /> {t("appointments.reject")}
            </Button>
          </>
        )}
        {appointment.status === "accepted" && (
          <>
            <Button variant="secondary" loading={acting} onClick={() => setShowNotes(!showNotes)}>
              <Pencil size={14} /> {showNotes ? t("appointments.closeNotes") : t("appointments.notes")}
            </Button>
            <Button variant="danger" loading={acting} onClick={() => handleAction("cancel")}>
              <Ban size={14} /> {t("appointments.cancel")}
            </Button>
          </>
        )}
        {!isEmergency && appointment.status === "accepted" && consultationStarted && (
          <Button variant="primary" loading={acting} onClick={() => handleAction("complete")}>
            <CheckCircle2 size={14} /> {t("appointments.done")}
          </Button>
        )}
        {appointment.status === "done" && (
          <Button variant="secondary" onClick={() => setShowNotes(!showNotes)}>
            <FileText size={14} /> {showNotes ? t("appointments.closeNotes") : t("appointments.viewNotes")}
          </Button>
        )}
        {canReschedule && (
          <Button variant="secondary" onClick={() => setShowReschedule(!showReschedule)}>
            <CalendarClock size={14} /> {showReschedule ? t("appointments.close") : t("appointments.reschedule")}
          </Button>
        )}
        {appointment.status !== "done" && appointment.status !== "cancelled" && appointment.status !== "rejected" && (
          <Link to={`/appointments/${appointment.id}`} className="appt-card__detail-link">
            <Button variant="ghost">
              <ArrowUpRight size={14} /> {t("appointments.details")}
            </Button>
          </Link>
        )}
        {canDelete && (showDeleteConfirm ? (
          <div className="appt-delete-confirm">
            <span>
              {isEmergency
                ? t("appointments.deleteFinishedEmergency")
                : t("appointments.deleteAppointment")}
            </span>
            <Button variant="danger" loading={acting} onClick={() => handleAction("delete")}>
              {t("appointments.yes")}
            </Button>
            <Button variant="secondary" onClick={() => setShowDeleteConfirm(false)}>
              {t("appointments.no")}
            </Button>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setShowDeleteConfirm(true)}>
            {t("appointments.delete")}
          </Button>
        ))}
      </div>

      {showNotes && (
        <form className="appt-row__notes-form" onSubmit={handleSaveNotes}>
          <div className="field">
            <label className="field__label" htmlFor={`notes-${appointment.id}`}>
              {t("appointments.appointmentNotes")}
            </label>
            <textarea
              id={`notes-${appointment.id}`}
              className="field__input"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("appointments.addClinicalNotes")}
            />
          </div>
          <Button type="submit" variant="secondary" loading={acting}>
            {t("appointments.saveNotes")}
          </Button>
        </form>
      )}

      {showReschedule && (
        <div className="appt-reschedule">
          <div className="field">
            <label className="field__label" htmlFor={`resched-date-${appointment.id}`}>
              {t("appointments.newDate")}
            </label>
            <input
              id={`resched-date-${appointment.id}`}
              className="field__input"
              type="date"
              min={new Date().toISOString().slice(0, 10)}
              value={reschedDate}
              onChange={(e) => {
                setReschedDate(e.target.value);
                setReschedError(null);
              }}
            />
          </div>
          <p className="page__subtitle">
            Enter any start time. The appointment lasts 30 minutes; the server checks working hours, breaks, exceptions, and other appointments when you save.
          </p>
          <div className="field">
            <label className="field__label" htmlFor={`resched-time-${appointment.id}`}>{t("appointments.newStartTime")}</label>
            <input
              id={`resched-time-${appointment.id}`}
              className="field__input"
              type="time"
              required
              value={reschedTime}
              onChange={(e) => setReschedTime(e.target.value)}
            />
          </div>
          {reschedTime && (
            <Button loading={reschedBusy} onClick={handleReschedule}>
              {t("appointments.saveNewTime")}
            </Button>
          )}
          {reschedError && <p className="form-note--error">{reschedError}</p>}
        </div>
      )}
    </Card>
  );
}

/* ======================================
   DOCTOR DASHBOARD (main screen)
   ====================================== */

/** Queue entries → appointment-id keyed map (drops anything that is not a queue list). */
function queueMap(entries: unknown): Map<number, QueueSlot> {
  const next = new Map<number, QueueSlot>();
  if (!Array.isArray(entries)) return next;
  for (const entry of entries) {
    const slot = entry as { id?: unknown; queue?: QueueSlot | null };
    if (slot && typeof slot.id === "number" && slot.queue) next.set(slot.id, slot.queue);
  }
  return next;
}

async function queueMapForAppointments(rows: Appointment[]): Promise<Map<number, QueueSlot>> {
  const dates = [...new Set(rows
    .filter((row) => row.status === "accepted" && row.checked_in_at)
    .map((row) => row.appointment_date))];
  const batches = await Promise.all(dates.map((date) => getQueue(date).then((r) => r.data).catch(() => [])));
  return queueMap(batches.flat());
}

export function DoctorDashboardScreen() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [profile, setProfile] = useState<DoctorProfile | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  /** Waiting room (phase 11): today's queue keyed by appointment id. */
  const [queueByAppointment, setQueueByAppointment] = useState<Map<number, QueueSlot>>(
    new Map()
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [psycho, setPsycho] = useState<any[]>([]);
  const refreshPsychotherapy = useCallback(() => {
    void apiGet<any[]>("/psychotherapy").then((res) => setPsycho(res.data ?? [])).catch(() => {});
  }, []);
  useEffect(() => {
    refreshPsychotherapy();
  }, [refreshPsychotherapy]);
  useRealtimeEvent((event) => {
    if (event === "platform.data.updated") refreshPsychotherapy();
  });

  /* ---- Practice summary report (§34) ---- */
  const [summaryBusy, setSummaryBusy] = useState<"download" | "view" | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  /**
   * Generate the doctor's own practice summary — patient, appointment and
   * emergency counts. The scope is always the signed-in doctor: the request
   * carries no doctor id, so nobody can read another doctor's numbers.
   */
  const runSummaryReport = async (action: "download" | "view") => {
    setSummaryBusy(action);
    setSummaryError(null);
    try {
      const params: ReportPeriodParams = { preset: "month" };
      const result =
        action === "view"
          ? await viewDoctorSummaryReport(params)
          : await downloadDoctorSummaryReport(params);
      notify(
        "success",
        action === "view"
          ? `Practice report opened — ${result.filename}`
          : `Practice report downloaded — ${result.filename}`
      );
    } catch (e) {
      const text = message(e);
      setSummaryError(text);
      notify("error", text);
    } finally {
      setSummaryBusy(null);
    }
  };

  const load = useCallback(() => {
    setError(null);
    setLoading(true);
    Promise.all([getMyDoctorProfile(), listDoctorAppointments()])
      .then(async ([profileRes, apptsRes]) => {
        setProfile(profileRes.data);
        setAppointments(apptsRes.data);
        setQueueByAppointment(await queueMapForAppointments(apptsRes.data));
      })
      .catch((e) => setError(message(e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const refresh = useCallback(() => {
    Promise.all([
      listDoctorAppointments({ page_size: 100 }),
      apiGet<DoctorProfile>("/doctors/me/"),
    ])
      .then(async ([appointmentsResponse, profileResponse]) => {
        setAppointments(appointmentsResponse.data);
        setProfile(profileResponse.data);
        setQueueByAppointment(await queueMapForAppointments(appointmentsResponse.data));
      })
      .catch(() => {});
  }, []);

  useRealtimeSync({
    refresh,
    events: ["appointment.created", "appointment.updated", "appointment.deleted"],
    polling: false,
    reconcileOnFocus: false,
  });

  // Optimistic delete + live status updates.
  useRealtimeEvent((event, payload) => {
    if (event === "appointment.deleted" && payload?.id) {
      setAppointments((prev) => prev.filter((a) => a.id !== Number(payload.id)));
    }
    if (event === "appointment.updated" && payload?.id) {
      const id = Number(payload.id);
      const status = payload.status as Appointment["status"] | undefined;
      if (status) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === id ? { ...a, status } : a))
        );
      }
    }
  });

  async function handleAction(id: number, action: string) {
    const nextStatus: Partial<Record<string, Appointment["status"]>> = {
      confirm: "accepted",
      complete: "done",
      reject: "rejected",
      cancel: "cancelled",
    };
    const snapshot = appointments;
    const optimistic = nextStatus[action];

    // Optimistic: update list immediately; roll back on failure.
    if (action === "delete") {
      setAppointments((prev) => prev.filter((a) => a.id !== id));
    } else if (optimistic) {
      setAppointments((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: optimistic } : a))
      );
    }

    try {
      switch (action) {
        case "confirm": await confirmAppointment(id); break;
        case "complete": await completeAppointment(id); break;
        case "reject": await rejectAppointment(id); break;
        case "cancel": await cancelAppointment(id, "Cancelled by doctor"); break;
        case "delete": await deleteAppointment(id); break;
      }
      notify("success", action === "delete" ? "Appointment deleted." : `Appointment ${action === "confirm" ? "accepted" : action === "reject" ? "rejected" : action === "complete" ? "done" : "cancelled"}.`);
      load();
    } catch (e) {
      setAppointments(snapshot);
      notify("error", message(e));
    }
  }

  if (error && !profile) return <div className="page"><ErrorState message={error} onRetry={load} /></div>;
  if (loading) return <div className="page"><Skeleton lines={6} /></div>;

  const today = localDayKey();
  const todayAppts = appointments.filter((a) => a.appointment_date === today);
  const pending = appointments.filter((a) => a.status === "pending");
  const accepted = appointments.filter((a) => a.status === "accepted");
  const done = appointments.filter((a) => a.status === "done");
  const cancelled = appointments.filter((a) => a.status === "cancelled" || a.status === "rejected");
  const statusTotal = Math.max(appointments.length, 1);
  const visibleAppointments = [...todayAppts, ...pending.filter((item) => !todayAppts.some((today) => today.id === item.id))].slice(0, 5);
  const psychotherapySessions = psycho.flatMap((item) => item.sessions ?? []);
  const completedPsychotherapySessions = psychotherapySessions.filter((session: any) => session.status === "completed").length;
  const upcomingPsychotherapySessions = psychotherapySessions.filter((session: any) => session.status === "scheduled").length;
  const expiredPsychotherapySessions = psychotherapySessions.filter((session: any) => session.status === "expired").length;
  const psychotherapyProgress = psychotherapySessions.length
    ? Math.round((completedPsychotherapySessions / psychotherapySessions.length) * 100)
    : 0;

  return (
    <div className="page doctor-workspace">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("doctor.dashboardTitle")}</p>
          <h1>{new Date().getHours() < 12 ? t("home.greeting.morning") : new Date().getHours() < 18 ? t("home.greeting.afternoon") : t("home.greeting.evening")}{profile ? `, Dr. ${profile.first_name}` : ""}</h1>
          <p>{t("doctor.dashboardSubtitle")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/doctor/availability" className="doctor-outline-button"><Settings2 size={16} /> {t("doctor.availability")}</Link>
          <Link to="/doctor/appointments?tab=pending" className="doctor-primary-button"><CalendarDays size={16} /> {t("doctor.reviewRequests")}</Link>
          <Link to="/doctor/training" className="doctor-outline-button"><GraduationCap size={16} /> {t("doctor.training")}</Link>
          <Link to="/doctor/psychotherapy" className="doctor-outline-button"><Brain size={16} /> {t("doctor.psychologyService")}</Link>
          <Link to="/doctor/rch" className="doctor-outline-button"><Baby size={16} /> {t("doctor.rchService")}</Link>
        </div>
      </div>

      <div className="doctor-metrics">
        <Card className="doctor-metric"><span className="doctor-metric__icon doctor-metric__icon--teal"><CalendarDays size={19} /></span><span>{t("doctor.todaysVisits")}</span><strong>{todayAppts.length}</strong><small>{todayAppts.length ? t("doctor.scheduleActive") : t("doctor.noVisitsScheduled")}</small></Card>
        <Card className="doctor-metric"><span className="doctor-metric__icon doctor-metric__icon--amber"><Clock3 size={19} /></span><span>{t("doctor.pendingRequests")}</span><strong>{pending.length}</strong><small>{pending.length ? t("doctor.needsReview") : t("doctor.allCaughtUp")}</small></Card>
        <Card className="doctor-metric"><span className="doctor-metric__icon doctor-metric__icon--blue"><CheckCircle2 size={19} /></span><span>{t("doctor.accepted")}</span><strong>{accepted.length}</strong><small>{t("doctor.upcomingAppointments")}</small></Card>
        <Card className="doctor-metric"><span className="doctor-metric__icon doctor-metric__icon--violet"><Users size={19} /></span><span>{t("doctor.visitsDone")}</span><strong>{done.length}</strong><small>{t("doctor.recordedPractice")}</small></Card>
      </div>

      <Card className="doctor-chart-card" style={{ marginBottom: 16 }}>
        <div className="doctor-card-heading"><div><h3>{t("doctor.psychologyServiceTitle")}</h3><p>{psycho.length} {t("doctor.assignedCases")} · {completedPsychotherapySessions} {t("doctor.sessionsCompleted")} · {upcomingPsychotherapySessions} {t("doctor.upcoming")}{expiredPsychotherapySessions ? ` · ${expiredPsychotherapySessions} ${t("doctor.expired")}` : ""}</p></div><Brain size={18} /></div>
        <div className="doctor-progress" role="img" aria-label={`${psychotherapyProgress}% of psychology service sessions completed`}>
          <span style={{ width: `${psychotherapyProgress}%` }} />
        </div>
      </Card>
      <div className="doctor-dashboard-grid">
        <Card className="doctor-chart-card">
          <div className="doctor-card-heading"><div><h2>{t("doctor.appointmentOverview")}</h2><p>{t("doctor.liveDistribution")}</p></div><span className="doctor-live"><Activity size={14} /> {t("doctor.liveData")}</span></div>
          <div className="doctor-chart-layout">
            <div className="doctor-donut" style={{ "--doctor-donut": `${(done.length / statusTotal) * 100}%` } as CSSProperties}><span>{Math.round((done.length / statusTotal) * 100)}%<small>{t("doctor.done")}</small></span></div>
            <div className="doctor-legend"><span><i className="doctor-dot doctor-dot--teal" /> {t("doctor.acceptedLabel")} <b>{accepted.length}</b></span><span><i className="doctor-dot doctor-dot--amber" /> {t("doctor.pendingLabel")} <b>{pending.length}</b></span><span><i className="doctor-dot doctor-dot--blue" /> {t("doctor.done")} <b>{done.length}</b></span><span><i className="doctor-dot doctor-dot--muted" /> {t("doctor.closed")} <b>{cancelled.length}</b></span></div>
          </div>
        </Card>
        <Card className="doctor-chart-card doctor-workload-card">
          <div className="doctor-card-heading"><div><h2>{t("doctor.practiceWorkload")}</h2><p>{t("doctor.currentVolume")}</p></div><MoreHorizontal size={18} /></div>
          <div className="doctor-workload-number"><strong>{appointments.length}</strong><span>{t("doctor.totalVisits")}</span></div>
          <div className="doctor-progress"><span style={{ width: `${Math.min((accepted.length / statusTotal) * 100, 100)}%` }} /></div>
          <div className="doctor-workload-footer"><span><CheckCircle2 size={14} /> {done.length} {t("doctor.done")}</span><span><Clock3 size={14} /> {pending.length} {t("doctor.pendingLabel")}</span></div>
        </Card>
      </div>

      <Card className="doctor-appointments-card">
        <div className="doctor-card-heading"><div><h2>{t("doctor.todaySchedule")}</h2><p>{t("doctor.todayScheduleDesc")}</p></div><Link to="/doctor/appointments"><span>{t("doctor.viewAll")}</span><ArrowUpRight size={15} /></Link></div>
        {visibleAppointments.length === 0 ? <EmptyState icon={<CalendarDays size={28} />} title={t("doctor.noAppointmentsToday")} description={t("doctor.scheduleClear")} action={<Link to="/doctor/availability">{t("doctor.manageAvailability")}</Link>} /> : <div className="appt-card-list appt-card-list--dashboard">{visibleAppointments.map((appointment) => <AppointmentRow key={appointment.id} appointment={appointment} onAction={handleAction} onChanged={load} queue={queueByAppointment.get(appointment.id) ?? null} />)}</div>}
      </Card>

      <Card className="doctor-reports-card">
        <div className="doctor-card-heading"><div><h2>{t("doctor.reports")}</h2><p>{t("doctor.reportsDesc")}</p></div></div>
        <div className="doctor-report-actions">
          <Button
            variant="secondary"
            loading={summaryBusy === "download"}
            disabled={summaryBusy !== null}
            onClick={() => void runSummaryReport("download")}
          >
            <Download size={16} />
            {summaryBusy === "download" ? t("doctor.downloadingReport") : t("doctor.downloadDoctorReport")}
          </Button>
          <Button
            variant="secondary"
            loading={summaryBusy === "view"}
            disabled={summaryBusy !== null}
            onClick={() => void runSummaryReport("view")}
          >
            <Eye size={16} />
            {summaryBusy === "view" ? t("doctor.openingReport") : t("doctor.viewReport")}
          </Button>
        </div>
        {summaryError && <p className="form-note form-note--error">{summaryError}</p>}
      </Card>

      <div className="doctor-quick-actions"><Link to="/doctor/appointments?tab=pending"><FileText size={18} /><span><b>{t("doctor.pendingRequestsQuick")}</b><small>{pending.length} {t("doctor.waitingReview")}</small></span><ArrowUpRight size={15} /></Link><Link to="/doctor/availability"><Stethoscope size={18} /><span><b>{t("doctor.manageAvailability")}</b><small>{t("doctor.keepScheduleCurrent")}</small></span><ArrowUpRight size={15} /></Link><Link to="/doctor/home-visit"><House size={18} /><span><b>{t("doctor.manageHomeService")}</b><small>{t("doctor.reviewRunHomeVisits")}</small></span><ArrowUpRight size={15} /></Link></div>
    </div>
  );
}

/* ======================================
   DOCTOR APPOINTMENTS (full list with tabs)
   ====================================== */

type Tab = "pending" | "accepted" | "done";

export function DoctorAppointmentsScreen() {
  const { t } = useTranslation();
  const route = useLocation();
  const isHomeVisitPage = route.pathname === "/doctor/home-visit";
  const { notify } = useToast();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>(() => {
    if (typeof window === "undefined") return "pending";
    const requested = new URLSearchParams(window.location.search).get("tab");
    return requested === "accepted" || requested === "done" ? requested : "pending";
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [psycho, setPsycho] = useState<any[]>([]);
  useEffect(() => {
    let active = true;
    apiGet<any[]>("/psychotherapy").then((res) => { if (active) setPsycho(res.data ?? []); }).catch(() => {});
    return () => { active = false; };
  }, []);
  /** Waiting room (phase 11): today's queue keyed by appointment id. */
  const [queueByAppointment, setQueueByAppointment] = useState<Map<number, QueueSlot>>(
    new Map()
  );

  const load = useCallback(() => {
    setError(null);
    setLoading(true);
    listDoctorAppointments()
      .then(async (r) => {
        setAppointments(r.data);
        setQueueByAppointment(await queueMapForAppointments(r.data));
      })
      .catch((e) => setError(message(e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const refresh = useCallback(() => {
    listDoctorAppointments()
      .then(async (r) => {
        setAppointments(r.data);
        setQueueByAppointment(await queueMapForAppointments(r.data));
      })
      .catch(() => {});
  }, []);

  useRealtimeSync({
    refresh,
    events: ["appointment.created", "appointment.updated", "appointment.deleted"],
    polling: false,
    reconcileOnFocus: false,
  });

  // Optimistic delete + live status updates.
  useRealtimeEvent((event, payload) => {
    if (event === "appointment.deleted" && payload?.id) {
      setAppointments((prev) => prev.filter((a) => a.id !== Number(payload.id)));
    }
    if (event === "appointment.updated" && payload?.id) {
      const id = Number(payload.id);
      const status = payload.status as Appointment["status"] | undefined;
      if (status) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === id ? { ...a, status } : a))
        );
      }
    }
  });

  async function handleAction(id: number, action: string) {
    const nextStatus: Partial<Record<string, Appointment["status"]>> = {
      confirm: "accepted",
      complete: "done",
      reject: "rejected",
      cancel: "cancelled",
    };
    const snapshot = appointments;
    const optimistic = nextStatus[action];

    if (action === "delete") {
      setAppointments((prev) => prev.filter((a) => a.id !== id));
    } else if (optimistic) {
      setAppointments((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: optimistic } : a))
      );
    }

    try {
      switch (action) {
        case "confirm": await confirmAppointment(id); break;
        case "complete": await completeAppointment(id); break;
        case "reject": await rejectAppointment(id); break;
        case "cancel": await cancelAppointment(id, "Cancelled by doctor"); break;
        case "delete": await deleteAppointment(id); break;
      }
      notify("success", action === "delete" ? "Appointment deleted." : `Appointment ${action === "confirm" ? "accepted" : action === "reject" ? "rejected" : action === "complete" ? "done" : "cancelled"}.`);
      load();
    } catch (e) {
      setAppointments(snapshot);
      notify("error", message(e));
    }
  }

  const serviceAppointments = appointments.filter((a) => isHomeVisitPage ? a.appointment_type === "HOME_SERVICE" : a.appointment_type !== "HOME_SERVICE");

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "pending", label: t("appointments.status.pending"), count: serviceAppointments.filter((a) => a.status === "pending").length },
    { key: "accepted", label: t("appointments.status.accepted"), count: serviceAppointments.filter((a) => a.status === "accepted").length },
    { key: "done", label: t("appointments.status.done"), count: serviceAppointments.filter((a) => a.status === "done").length },
  ];
  const filtered = serviceAppointments.filter((a) => a.status === activeTab);

  if (error) return <div className="page"><ErrorState message={error} onRetry={load} /></div>;

  return (
    <div className="page">
      <Link to="/doctor/dashboard" className="page-back"><ArrowLeft size={16} /> {t("common.back", { defaultValue: "Back" })}</Link>
      <h1 className="page__title">{isHomeVisitPage ? t("nav.homeService") : t("nav.appointments")}</h1>

      {/* Tabs */}
      <div className="tabs">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            className={`tabs__tab${activeTab === tab.key ? " tabs__tab--active" : ""}`}
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {/* List */}
      {loading ? (
        <Skeleton lines={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={`No ${activeTab} ${isHomeVisitPage ? t("nav.homeService").toLowerCase() : t("nav.appointments").toLowerCase()}`.replace(/^./, (c) => c.toUpperCase())}
          description={
            activeTab === "pending"
              ? t("doctor.noPendingRequests")
              : activeTab === "accepted"
              ? t("appointments.noAccepted")
              : t("appointments.noDoneYet")
          }
        />
      ) : (
        <div className="appt-card-list">
          {filtered.map((a) => (
            <AppointmentRow key={a.id} appointment={a} onAction={handleAction} onChanged={load} queue={queueByAppointment.get(a.id) ?? null} />
          ))}
        </div>
      )}
    </div>
  );
}
