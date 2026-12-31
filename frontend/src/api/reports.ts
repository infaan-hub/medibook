/**
 * Reports API — server-generated PDFs (§34).
 *
 * The endpoints return `application/pdf`, not the §28 JSON envelope, so these
 * calls bypass `apiGet` and stream the body straight into a Blob. The JWT still
 * rides along through the shared axios instance.
 *
 * Every report can be either downloaded (saved to disk) or viewed (opened in a
 * preview tab) — both use the same request, only the final Blob handling differs.
 */
import { ApiError, http } from "./client";

export type ReportPreset = "month" | "week" | "custom";

export interface ReportPeriodParams {
  /** Constrain a doctor report to a single appointment visit. */
  appointmentId?: number;
  preset?: ReportPreset;
  /** Custom range start, `YYYY-MM-DD`. */
  from?: string;
  /** Custom range end, `YYYY-MM-DD`. */
  to?: string;
  /** Month preset, `YYYY-MM`. */
  month?: string;
}

export interface ReportResult {
  filename: string;
  size: number;
}

/** Case-insensitive header lookup that tolerates Axios/plain header objects. */
function header(headers: unknown, name: string): unknown {
  if (!headers || typeof headers !== "object") return undefined;
  const record = headers as Record<string, unknown>;
  const key = Object.keys(record).find((candidate) => candidate.toLowerCase() === name);
  return key === undefined ? undefined : record[key];
}

/** Read `filename="…"` (or RFC 5987 `filename*=…`) from a Content-Disposition value. */
export function filenameFrom(disposition: unknown, fallback: string): string {
  if (typeof disposition !== "string") return fallback;
  const extended = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition);
  if (extended?.[1]) {
    try {
      return decodeURIComponent(extended[1].trim().replace(/^"|"$/g, "")) || fallback;
    } catch {
      /* fall through to the plain filename */
    }
  }
  const plain = /filename="([^"]+)"/i.exec(disposition);
  if (plain?.[1]) return plain[1];
  const unquoted = /filename=([^;\s]+)/i.exec(disposition);
  return unquoted?.[1] ?? fallback;
}

/** Save a Blob as a file download using a temporary object URL. */
function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Revoke after the browser has had a chance to start the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/** Show a Blob in a new tab. The tab is opened synchronously (so popup blockers
 * see it inside the click gesture) and pointed at the object URL afterwards.
 */
function showBlob(blob: Blob): boolean {
  const preview = window.open("", "_blank");
  if (!preview) return false;
  const url = URL.createObjectURL(blob);
  preview.location.href = url;
  preview.document.title = "MediBook report";
  window.setTimeout(() => URL.revokeObjectURL(url), 600_000);
  return true;
}

type ReportParams = ReportPeriodParams & { patient?: number; id?: number };

async function fetchReport(url: string, params: ReportParams, fallbackName: string) {
  let response;
  try {
    response = await http.get(url, { params, responseType: "blob" });
  } catch (error) {
    // A 404 here means the DEPLOYED BACKEND has no such route — the report
    // endpoints were added in a later commit than the running server. That is a
    // deployment problem, not something the person clicking the button can fix,
    // so say so plainly instead of the bare "Request failed (404)".
    if (error instanceof ApiError && error.status === 404) {
      throw new Error(
        "Reports are not available on the server yet — the backend needs to be redeployed."
      );
    }
    throw error;
  }
  const blob = new Blob([response.data], { type: "application/pdf" });
  const filename = filenameFrom(header(response.headers, "content-disposition"), fallbackName);
  return { blob, filename, size: blob.size };
}

/** Save a Blob as a file download. */
export async function download(
  url: string,
  params: ReportParams,
  fallbackName: string
): Promise<ReportResult> {
  const { blob, filename, size } = await fetchReport(url, params, fallbackName);
  saveBlob(blob, filename);
  return { filename, size };
}

/** Show a Blob in a preview tab. */
export async function view(
  url: string,
  params: ReportParams,
  fallbackName: string
): Promise<ReportResult> {
  const { blob, filename, size } = await fetchReport(url, params, fallbackName);
  if (!showBlob(blob)) throw new Error("Your browser blocked the report preview tab.");
  return { filename, size };
}

/** GET /api/reports/admin/ — platform administrative report (admin only). */
export function downloadAdminReport(params: ReportPeriodParams = {}): Promise<ReportResult> {
  return download("/reports/admin/", params, "MediBook-Zanzibar-Report.pdf");
}

/** Same report, opened in a preview tab instead of saved. */
export function viewAdminReport(params: ReportPeriodParams = {}): Promise<ReportResult> {
  return view("/reports/admin/", params, "MediBook-Zanzibar-Report.pdf");
}

/** GET /api/reports/doctor/ — medical report for one of the doctor's patients. */
export function downloadDoctorReport(
  patientId: number,
  params: ReportPeriodParams = {}
): Promise<ReportResult> {
  return download("/reports/doctor/", { ...params, patient: patientId }, "MediBook-Zanzibar-Medical-Report.pdf");
}

/** Same doctor's report, opened in a preview tab instead of saved. */
export function viewDoctorReport(
  patientId: number,
  params: ReportPeriodParams = {}
): Promise<ReportResult> {
  return view("/reports/doctor/", { ...params, patient: patientId }, "MediBook-Zanzibar-Medical-Report.pdf");
}

/**
 * GET /api/reports/doctor/summary/ — the doctor's PRACTICE summary: how many
 * patients, appointments and emergency requests they handled.
 *
 * No doctor id is ever sent — the server always reports on the signed-in doctor,
 * so one doctor can never read another's numbers.
 */
export function downloadDoctorSummaryReport(
  params: ReportPeriodParams = {}
): Promise<ReportResult> {
  return download("/reports/doctor/summary/", params, "MediBook-Practice-Summary.pdf");
}

/** Same practice summary, opened in a preview tab instead of saved. */
export function viewDoctorSummaryReport(
  params: ReportPeriodParams = {}
): Promise<ReportResult> {
  return view("/reports/doctor/summary/", params, "MediBook-Practice-Summary.pdf");
}

/** GET /api/reports/patient/ — the signed-in patient's own record. */
export function downloadPatientReport(params: ReportPeriodParams = {}): Promise<ReportResult> {
  return download("/reports/patient/", params, "MediBook-Zanzibar-My-Medical-Report.pdf");
}

/** Same patient report, opened in a preview tab instead of saved. */
export function viewPatientReport(params: ReportPeriodParams = {}): Promise<ReportResult> {
  return view("/reports/patient/", params, "MediBook-Zanzibar-My-Medical-Report.pdf");
}

/**
 * The patient's COMPLETE chart — every appointment, treatment, prescription,
 * vital, lab order and health record they have ever had — downloaded as a PDF.
 *
 * Deliberately sends NO period parameters: the server treats an absent period as
 * "full record" (`fullRecordPeriod()` in reports/data/period.ts), so the document
 * can never be silently truncated to the current calendar month the way a
 * `preset: "month"` request would.
 */
export function downloadFullPatientReport(): Promise<ReportResult> {
  return download("/reports/patient/", {}, "MediBook-My-Full-Medical-Report.pdf");
}

/** The full patient chart, opened in a preview tab instead of saved. */
export function viewFullPatientReport(): Promise<ReportResult> {
  return view("/reports/patient/", {}, "MediBook-My-Full-Medical-Report.pdf");
}

/**
 * GET /api/reports/training/?id=<training id> — one training request as a PDF.
 * Doctors may print only trainings assigned to them; coordinators/admins may
 * print any training; patients may print their own.
 */
export function downloadTrainingReport(trainingId: number): Promise<ReportResult> {
  return download("/reports/training/", { id: trainingId }, "MediBook-Zanzibar-Training-Report.pdf");
}

/** Same training report, opened in a preview tab instead of saved. */
export function viewTrainingReport(trainingId: number): Promise<ReportResult> {
  return view("/reports/training/", { id: trainingId }, "MediBook-Zanzibar-Training-Report.pdf");
}

export function downloadPsychotherapyReport(requestId: number): Promise<ReportResult> {
  return download("/reports/psychotherapy/", { id: requestId }, "MediBook-Zanzibar-Psychotherapy-Report.pdf");
}

export function viewPsychotherapyReport(requestId: number): Promise<ReportResult> {
  return view("/reports/psychotherapy/", { id: requestId }, "MediBook-Zanzibar-Psychotherapy-Report.pdf");
}

/**
 * GET /api/reports/rch/?id=<rch request id> — the auto-filled Zanzibar
 * Ministry of Health RCH4 antenatal card. Patients may download only their own
 * card, and only after their MCH Clinic request has been accepted.
 */
export function downloadRchCard(requestId: number): Promise<ReportResult> {
  return download("/reports/rch/", { id: requestId }, "MediBook-Zanzibar-RCH4-Card.pdf");
}

/** Same RCH4 card, opened in a preview tab instead of saved. */
export function viewRchCard(requestId: number): Promise<ReportResult> {
  return view("/reports/rch/", { id: requestId }, "MediBook-Zanzibar-RCH4-Card.pdf");
}

/** Fetch the RCH4 card PDF blob (for in-page preview). */
export function fetchRchCard(requestId: number): Promise<ReportResult & { blob: Blob }> {
  return fetchReport("/reports/rch/", { id: requestId }, "MediBook-Zanzibar-RCH4-Card.pdf");
}
