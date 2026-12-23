/**
 * Reproductive and Child Health (RCH) service / Maternal and Child Health
 * (MCH) Clinic.
 *
 * Lifecycle:
 *   request: pending → accepted → completed
 *
 * A patient requests the MCH Clinic. Staff (doctor, coordinator or admin)
 * accept the request; accepting creates the linked RCH4 antenatal record
 * (sections A–I). Only after acceptance can the patient read her information
 * and download the auto-filled RCH4 card. Staff can maintain the record and
 * ANC 1–6+ visits, complete the request and download the card at any time.
 */
import { prisma } from "@/lib/db";
import { badRequest, notFound, conflict, forbidden } from "@/lib/errors";
import { notify, broadcastPlatformDataUpdated } from "@/lib/notify";
import type { AuthUser } from "@/lib/auth";
import { mediaUrl } from "@/lib/serialize";
import * as doctorsRepo from "@/repositories/doctors.repo";

const ACTIVE_STATUSES = ["pending", "accepted"];
const STAFF_ROLES = ["doctor", "coordinator", "admin"];

/**
 * RCH transactions run several statements (advisory lock, reads, record and
 * visit writes) against a remote Postgres; Prisma's 5 s interactive default
 * times out on a slow link and surfaces as a P2028 500.
 */
const RCH_TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

function rchTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, RCH_TX_OPTIONS) as Promise<T>;
}

export const RCH_STATUSES = ["pending", "accepted", "completed"] as const;

export function isRchStaff(actor: AuthUser): boolean {
  return STAFF_ROLES.includes(actor.role);
}

function assertStaff(actor: AuthUser): void {
  if (!isRchStaff(actor)) throw forbidden("Only doctors, coordinators and administrators can manage RCH records.");
}

function includeFull() {
  return {
    patient: {
      select: {
        id: true,
        first_name: true,
        last_name: true,
        email: true,
        phone: true,
        profile_image_id: true,
        patient: { select: { date_of_birth: true, gender: true, blood_group: true, emergency_contact_name: true, emergency_contact_phone: true } },
      },
    },
    doctor: {
      include: { user: { select: { id: true, first_name: true, last_name: true, email: true, profile_image_id: true } } },
    },
    record: {
      include: { visits: { orderBy: { visit_number: "asc" as const } } },
    },
  };
}

function serializeRequest(req: any, actor: AuthUser) {
  const isPatient = actor.role === "patient";
  const canSeeRecord = !isPatient || ["accepted", "completed"].includes(req.status);
  return {
    id: req.id,
    patient_id: req.patient_id,
    patient: req.patient ?? null,
    doctor_id: req.doctor_id ?? null,
    doctor: req.doctor
      ? {
          id: req.doctor.id,
          user: req.doctor.user,
        }
      : null,
    preferred_clinic: req.preferred_clinic ?? null,
    preferred_date: req.preferred_date ?? null,
    phone: req.phone ?? null,
    notes: req.notes ?? null,
    status: req.status,
    accepted_by_name: req.accepted_by_name ?? null,
    accepted_by_role: req.accepted_by_role ?? null,
    accepted_at: req.accepted_at ?? null,
    completed_at: req.completed_at ?? null,
    created_at: req.created_at,
    updated_at: req.updated_at,
    record: canSeeRecord && req.record
      ? {
          ...req.record,
          visits: (req.record.visits ?? []).slice().sort((a: any, b: any) => a.visit_number - b.visit_number),
        }
      : null,
  };
}

/* ------------------------------- validation ------------------------------ */

type AnyRecord = Record<string, any>;

function sourceOf(body: AnyRecord, nestedKey?: string): AnyRecord {
  if (nestedKey && body?.[nestedKey] && typeof body[nestedKey] === "object" && !Array.isArray(body[nestedKey])) {
    return { ...body, ...body[nestedKey] };
  }
  return body ?? {};
}

function has(obj: AnyRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;
}

function optText(obj: AnyRecord, key: string, max = 500): string | null | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === null) return null;
  const value = String(raw).trim();
  if (!value) return null;
  return value.slice(0, max);
}

function optInt(obj: AnyRecord, key: string, opts: { min?: number; max?: number; label?: string } = {}): number | null | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === null || raw === "") return null;
  const value = Number(raw);
  const { min = 0, max = 100000, label = key.replaceAll("_", " ") } = opts;
  if (!Number.isFinite(value) || !Number.isInteger(value)) throw badRequest(`Enter a whole number for ${label}.`);
  if (value < min || value > max) throw badRequest(`Enter a valid ${label} between ${min} and ${max}.`);
  return value;
}

function optFloat(obj: AnyRecord, key: string, opts: { min?: number; max?: number; label?: string } = {}): number | null | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === null || raw === "") return null;
  const value = Number(raw);
  const { min = 0, max = 100000, label = key.replaceAll("_", " ") } = opts;
  if (!Number.isFinite(value)) throw badRequest(`Enter a number for ${label}.`);
  if (value < min || value > max) throw badRequest(`Enter a valid ${label} between ${min} and ${max}.`);
  return Math.round(value * 100) / 100;
}

function optDate(obj: AnyRecord, key: string, label?: string): Date | null | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === null || raw === "") return null;
  const text = String(raw).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) throw badRequest(`Enter a valid ${label ?? key.replaceAll("_", " ")}.`);
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw badRequest(`Enter a valid ${label ?? key.replaceAll("_", " ")}.`);
  }
  return date;
}

function optBool(obj: AnyRecord, key: string): boolean | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === true || raw === "true" || raw === 1 || raw === "1") return true;
  if (raw === false || raw === "false" || raw === 0 || raw === "0" || raw === null || raw === "") return false;
  return Boolean(raw);
}

function optEnum(obj: AnyRecord, key: string, allowed: string[], label = key): string | null | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === null || raw === "") return null;
  const value = String(raw).trim();
  if (!allowed.includes(value)) throw badRequest(`Choose a valid ${label}.`);
  return value;
}

const TRIMESTERS = ["first", "second", "third"];
const PREGNANCY_TYPES = ["singleton", "multiple"];

/** Laboratory test tracking: a result exists only when the test was done. */
export const LAB_STATUSES = ["not_done", "pending", "done"] as const;

const LAB_STATUS_FIELDS = [
  "haemoglobin_status",
  "blood_group_status",
  "hiv_status",
  "syphilis_status",
  "hepatitis_b_status",
  "malaria_status",
  "urine_status",
  "blood_glucose_status",
] as const;

/* --------------------------- record field mapping ------------------------- */

const TEXT_FIELDS: Array<[string, number]> = [
  // A
  ["anc_number", 80],
  ["full_name", 200],
  ["phone", 32],
  ["region", 120],
  ["district", 120],
  ["ward", 120],
  ["village", 120],
  ["residential_address", 500],
  ["education", 120],
  ["occupation", 120],
  ["marital_status", 80],
  ["partner_name", 200],
  ["partner_phone", 32],
  ["clinic_facility", 200],
  // B
  ["stillbirth_history", 1000],
  ["previous_c_section", 1000],
  ["previous_complications", 1000],
  // C
  ["pregnancy_confirmation", 500],
  ["ultrasound", 2000],
  ["fetal_heartbeat", 200],
  ["fetal_movement", 200],
  ["fundal_height", 100],
  // D
  ["blood_pressure", 50],
  ["urine_exam", 1000],
  ["oedema", 200],
  ["general_findings", 4000],
  ["abdominal_exam", 2000],
  // E
  ["hiv", 500],
  ["syphilis", 500],
  ["hepatitis_b", 500],
  ["blood_group", 20],
  ["rhesus_factor", 20],
  ["malaria_rdt", 200],
  ["urinalysis", 1000],
  ["lab_ultrasound", 2000],
  // F
  ["iron_supplements", 500],
  ["folic_acid", 500],
  ["iptp_sp", 500],
  ["tt_vaccination", 500],
  ["llin", 500],
  ["calcium", 500],
  ["other_medication", 2000],
  // H
  ["preferred_delivery_facility", 200],
  ["planned_transport", 500],
  ["emergency_contact", 200],
  ["accompanying_person", 200],
  ["essential_delivery_supplies", 1000],
  ["referral_facility", 200],
  // I
  ["health_education_notes", 2000],
  // J
  ["doctor_assessment", 4000],
  ["advice_health_education", 4000],
  ["referral_details", 2000],
  // K
  ["healthcare_worker_name", 200],
  ["professional_registration_number", 100],
  ["clinical_notes", 4000],
];

const DANGER_FIELDS = [
  "danger_vaginal_bleeding",
  "danger_headache_vision",
  "danger_convulsions",
  "danger_abdominal_pain",
  "danger_fever",
  "danger_breathing",
  "danger_fetal_movement",
  "danger_fluid_leak",
] as const;

const INT_FIELDS: Array<[string, { min: number; max: number; label: string }]> = [
  ["age", { min: 0, max: 120, label: "age" }],
  ["gravida", { min: 0, max: 30, label: "gravida" }],
  ["para", { min: 0, max: 30, label: "para" }],
  ["abortions", { min: 0, max: 30, label: "abortions" }],
  ["living_children", { min: 0, max: 30, label: "living children" }],
  ["gestational_age_weeks", { min: 0, max: 60, label: "gestational age" }],
  ["pulse", { min: 20, max: 250, label: "pulse" }],
];

const FLOAT_FIELDS: Array<[string, { min: number; max: number; label: string }]> = [
  ["weight_kg", { min: 1, max: 400, label: "weight" }],
  ["height_cm", { min: 30, max: 250, label: "height" }],
  ["bmi", { min: 5, max: 100, label: "BMI" }],
  ["temperature", { min: 20, max: 45, label: "temperature" }],
  ["muac", { min: 5, max: 50, label: "MUAC" }],
  ["haemoglobin", { min: 1, max: 25, label: "haemoglobin" }],
  ["lab_haemoglobin", { min: 1, max: 25, label: "laboratory haemoglobin" }],
  ["blood_glucose", { min: 0.5, max: 50, label: "blood glucose" }],
];

const DATE_FIELDS: Array<[string, string]> = [
  ["date_of_birth", "date of birth"],
  ["last_delivery_date", "last delivery date"],
  ["lmp", "last menstrual period"],
  ["edd", "expected delivery date"],
  ["next_anc_date", "next ANC visit date"],
];

function recordUpdateData(rawBody: AnyRecord): Record<string, any> {
  const body = sourceOf(rawBody, "record");
  const data: Record<string, any> = {};
  for (const [key, max] of TEXT_FIELDS) {
    const value = optText(body, key, max);
    if (value !== undefined) data[key] = value;
  }
  for (const [key, opts] of INT_FIELDS) {
    const value = optInt(body, key, opts);
    if (value !== undefined) data[key] = value;
  }
  for (const [key, opts] of FLOAT_FIELDS) {
    const value = optFloat(body, key, opts);
    if (value !== undefined) data[key] = value;
  }
  for (const [key, label] of DATE_FIELDS) {
    const value = optDate(body, key, label);
    if (value !== undefined) data[key] = value;
  }
  const trimester = optEnum(body, "trimester", TRIMESTERS, "trimester");
  if (trimester !== undefined) data.trimester = trimester;
  const pregnancyType = optEnum(body, "pregnancy_type", PREGNANCY_TYPES, "pregnancy type");
  if (pregnancyType !== undefined) data.pregnancy_type = pregnancyType;
  for (const key of DANGER_FIELDS) {
    const value = optBool(body, key);
    if (value !== undefined) data[key] = value;
  }
  for (const key of LAB_STATUS_FIELDS) {
    const value = optEnum(body, key, [...LAB_STATUSES], "laboratory status");
    if (value !== undefined) data[key] = value;
  }
  const referralRequired = optBool(body, "referral_required");
  if (referralRequired !== undefined) data.referral_required = referralRequired;
  return data;
}

const VISIT_TEXT_FIELDS: Array<[string, number]> = [
  ["blood_pressure", 50],
  ["fundal_height", 100],
  ["fetal_heartbeat", 200],
  ["lab_results", 2000],
  ["medication_given", 2000],
  ["clinical_observations", 4000],
  ["healthcare_worker_name", 200],
  ["healthcare_worker_signature", 200],
];

function visitUpdateData(rawBody: AnyRecord): Record<string, any> {
  const body = sourceOf(rawBody, "visit");
  const data: Record<string, any> = {};
  for (const [key, max] of VISIT_TEXT_FIELDS) {
    const value = optText(body, key, max);
    if (value !== undefined) data[key] = value;
  }
  const ga = optInt(body, "gestational_age_weeks", { min: 0, max: 60, label: "gestational age" });
  if (ga !== undefined) data.gestational_age_weeks = ga;
  const weight = optFloat(body, "weight_kg", { min: 1, max: 400, label: "weight" });
  if (weight !== undefined) data.weight_kg = weight;
  const visitDate = optDate(body, "visit_date", "visit date");
  if (visitDate !== undefined) data.visit_date = visitDate;
  const nextDate = optDate(body, "next_appointment_date", "next appointment date");
  if (nextDate !== undefined) data.next_appointment_date = nextDate;
  return data;
}

/**
 * ANC 1 is the initial visit: the Initial Antenatal record holds its baseline
 * information, so only the next appointment date may be recorded on it.
 */
function assertFirstVisitUpdate(data: Record<string, any>): void {
  const disallowed = Object.keys(data).filter((key) => key !== "next_appointment_date");
  if (disallowed.length > 0) {
    throw badRequest("Only the next appointment date can be recorded on ANC 1.");
  }
}

/** A visit is closed once its next appointment date has been saved. */
function isVisitClosed(visit: any): boolean {
  return Boolean(visit?.next_appointment_date);
}

function dateText(value: any): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

function autoBmi(data: Record<string, any>, existing?: any): void {
  // An explicit non-null BMI from the caller wins; otherwise derive it whenever
  // weight and height are both available (including after the caller cleared it).
  if (data.bmi !== undefined && data.bmi !== null) return;
  const weight = data.weight_kg !== undefined ? data.weight_kg : existing?.weight_kg;
  const height = data.height_cm !== undefined ? data.height_cm : existing?.height_cm;
  if (typeof weight === "number" && typeof height === "number" && weight > 0 && height > 0) {
    const metres = height / 100;
    data.bmi = Math.round((weight / (metres * metres)) * 10) / 10;
  } else if (data.bmi === null || data.weight_kg === null || data.height_cm === null) {
    data.bmi = null;
  }
}

/* ------------------------------ create request --------------------------- */

/** The patient an RCH request is for: chosen by the registering staff member. */
async function resolveRequestPatient(input: AnyRecord, missingMessage: string): Promise<number> {
  const raw = input.patient_id;
  if (raw === null || raw === undefined || raw === "") throw badRequest(missingMessage);
  const patientId = Number(raw);
  if (!Number.isInteger(patientId) || patientId <= 0) throw badRequest("Choose a valid patient.");
  const patient = await prisma.user.findUnique({ where: { id: patientId }, select: { id: true, role: true } });
  if (!patient) throw notFound("Patient not found.");
  if (patient.role !== "patient") throw badRequest("Choose a valid patient.");
  return patientId;
}

export async function createRchRequest(actor: AuthUser, body: any) {
  // Patients no longer request the MCH Clinic themselves: a doctor or
  // coordinator registers them at the clinic for the chosen patient.
  assertStaff(actor);
  const input = body ?? {};
  const preferredClinic = optText(input, "preferred_clinic", 200) ?? null;
  const preferredDate = optDate(input, "preferred_date", "preferred date") ?? null;
  const phone = optText(input, "phone", 32) ?? null;
  const notes = optText(input, "notes", 5000) ?? null;
  const targetPatientId = await resolveRequestPatient(input, "Choose the patient for this RCH record.");

  const request = await rchTransaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medibook:rch-patient:${targetPatientId}`}))`;
    const active = await tx.rchRequest.findFirst({
      where: { patient_id: targetPatientId, status: { in: ACTIVE_STATUSES } },
      select: { id: true },
    });
    if (active) throw conflict(`Patient ${targetPatientId} already has an active Maternal and Child Health (MCH) Clinic request. Complete it before requesting another.`);
    return tx.rchRequest.create({
      data: {
        patient_id: targetPatientId,
        preferred_clinic: preferredClinic,
        preferred_date: preferredDate,
        phone,
        notes,
        status: "pending",
      },
      include: includeFull(),
    });
  });
  broadcastPlatformDataUpdated("rch");
  return serializeRequest(request, actor);
}

/* --------------------------- ANC-RCH4 registration ----------------------- */

/**
 * Register a pregnant mother into the ANC / RCH4 clinic (the /rch/new
 * wizard): opens the RCH request in `accepted` state (staff is registering her
 * in person), creates her RCH4 record from the registration steps, and
 * seeds the first ANC visit (which only records the next appointment date
 * that closes it; the baseline information lives in the Initial Antenatal
 * record).
 */
export async function registerRchPatient(actor: AuthUser, body: any) {
  assertStaff(actor);
  const input = body ?? {};
  const patientId = await resolveRequestPatient(input, "Choose the patient to register.");

  const data = recordUpdateData(input);
  if (!data.anc_number) throw badRequest("Enter the ANC registration number.");
  if (!data.full_name) throw badRequest("Enter the mother's full name.");
  if (!data.phone) throw badRequest("Enter the mother's phone number.");
  const visitDate = optDate(input, "visit_date", "visit date");
  if (!visitDate) throw badRequest("Enter the registration visit date.");
  let visitNumber = optInt(input, "visit_number", { min: 1, max: 99, label: "ANC visit number" });
  if (visitNumber === undefined || visitNumber === null) visitNumber = 1;
  autoBmi(data);

  let doctorId: number | null = null;
  if (actor.role === "doctor") {
    const own = await doctorsRepo.findDoctorByUserId(actor.id);
    if (!own) throw forbidden("Your doctor profile could not be found.");
    doctorId = own.id;
  }
  const acceptedByName = `${actor.first_name ?? ""} ${actor.last_name ?? ""}`.trim() || actor.username;

  const request = await rchTransaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medibook:rch-patient:${patientId}`}))`;
    const active = await tx.rchRequest.findFirst({
      where: { patient_id: patientId, status: { in: ACTIVE_STATUSES } },
      select: { id: true },
    });
    if (active) throw conflict("This patient already has an active Maternal and Child Health (MCH) Clinic request. Complete it before registering another.");
    const created = await tx.rchRequest.create({
      data: {
        patient_id: patientId,
        doctor_id: doctorId,
        preferred_clinic: data.clinic_facility ?? null,
        preferred_date: visitDate,
        phone: data.phone ?? null,
        status: "accepted",
        accepted_by_name: acceptedByName,
        accepted_by_role: actor.role,
        accepted_at: new Date(),
      },
    });
    const record = await tx.rchRecord.create({
      data: { request_id: created.id, ...data },
    });
    // The first ANC visit of the record only records the next appointment
    // date (which closes it); its baseline information lives in the Initial
    // Antenatal record.
    await tx.rchVisit.create({
      data: { record_id: record.id, visit_number: visitNumber },
    });
    return tx.rchRequest.findUniqueOrThrow({ where: { id: created.id }, include: includeFull() });
  });
  broadcastPlatformDataUpdated("rch");
  return serializeRequest(request, actor);
}

/* --------------------------------- listing -------------------------------- */

export async function listRchRequests(
  actor: AuthUser,
  filters?: { status?: string; patient_id?: number }
) {
  const where: any = {};
  if (actor.role === "patient") where.patient_id = actor.id;
  else assertStaff(actor);
  if (filters?.status) where.status = filters.status;
  if (filters?.patient_id && (actor.role === "coordinator" || actor.role === "admin")) {
    where.patient_id = filters.patient_id;
  }
  const rows = await prisma.rchRequest.findMany({
    where,
    include: includeFull(),
    orderBy: { created_at: "desc" },
    take: 200,
  });
  return rows.map((row: any) => serializeRequest(row, actor));
}

export async function getRchRequest(actor: AuthUser, id: number) {
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid RCH record id.");
  const req = await prisma.rchRequest.findUnique({ where: { id }, include: includeFull() });
  if (!req) throw notFound("RCH record not found.");
  if (actor.role === "patient" && req.patient_id !== actor.id) throw forbidden();
  if (actor.role !== "patient") assertStaff(actor);
  return serializeRequest(req, actor);
}

/* ------------------------------ staff patient list ----------------------- */

/**
 * Patient directory for staff (doctors, coordinators, administrators) — the
 * picker behind the register form on the MCH Clinic request screen.
 * Mirrors coordinator.service.listPatients.
 */
export async function listPatients(search = "") {
  const q = search.trim();
  const users = await prisma.user.findMany({
    where: {
      role: "patient",
      ...(q
        ? {
            OR: [
              { first_name: { contains: q, mode: "insensitive" } },
              { last_name: { contains: q, mode: "insensitive" } },
              { username: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      username: true,
      email: true,
      first_name: true,
      last_name: true,
      phone: true,
      profile_image_id: true,
      patient: { select: { date_of_birth: true, gender: true, blood_group: true, allergies: true, medical_history: true } },
    },
    orderBy: [{ first_name: "asc" }, { last_name: "asc" }],
    take: 100,
  });
  return users.map((u) => ({
    id: u.id,
    username: u.username,
    email: u.email,
    first_name: u.first_name,
    last_name: u.last_name,
    phone: u.phone,
    profile_image: mediaUrl(u.profile_image_id),
    profile: u.patient,
  }));
}

/* ---------------------------------- accept -------------------------------- */

export async function acceptRchRequest(actor: AuthUser, id: number, body: any = {}) {
  assertStaff(actor);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid RCH record id.");
  const existing = await prisma.rchRequest.findUnique({
    where: { id },
    include: { patient: { include: { patient: true } }, doctor: { include: { user: true } } },
  });
  if (!existing) throw notFound("RCH record not found.");
  if (existing.status !== "pending") throw conflict("This RCH record has already been registered or completed.");

  let doctorId: number | null = existing.doctor_id ?? null;
  if (actor.role === "doctor") {
    const own = await doctorsRepo.findDoctorByUserId(actor.id);
    if (!own) throw forbidden("Your doctor profile could not be found.");
    doctorId = own.id;
  } else if (body?.doctor_id !== undefined && body.doctor_id !== null && body.doctor_id !== "") {
    const requested = Number(body.doctor_id);
    if (!Number.isInteger(requested) || requested <= 0) throw badRequest("Choose a valid doctor.");
    const doctor = await prisma.doctor.findUnique({ where: { id: requested }, include: { user: true } });
    if (!doctor) throw badRequest("Choose a valid doctor.");
    doctorId = doctor.id;
  }

  const acceptedByName = `${actor.first_name ?? ""} ${actor.last_name ?? ""}`.trim() || actor.username;
  const patientUser = existing.patient as any;
  const patientProfile = patientUser?.patient;
  const fullName = `${patientUser?.first_name ?? ""} ${patientUser?.last_name ?? ""}`.trim() || null;
  const year = new Date().getUTCFullYear();

  const updated = await rchTransaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medibook:rch-request:${id}`}))`;
    const current = await tx.rchRequest.findUnique({ where: { id }, select: { status: true, doctor_id: true } });
    if (!current) throw notFound("RCH record not found.");
    if (current.status !== "pending") throw conflict("This RCH record has already been registered or completed.");
    const changed = await tx.rchRequest.updateMany({
      where: { id, status: "pending" },
      data: {
        status: "accepted",
        doctor_id: doctorId,
        accepted_by_name: acceptedByName,
        accepted_by_role: actor.role,
        accepted_at: new Date(),
      },
    });
    if (changed.count !== 1) throw conflict("This RCH record changed before it could be registered. Refresh and try again.");
    const existingRecord = await tx.rchRecord.findUnique({
      where: { request_id: id },
      select: { id: true },
    });
    const record = await tx.rchRecord.upsert({
      where: { request_id: id },
      create: {
        request_id: id,
        anc_number: `ANC-${year}-${String(id).padStart(5, "0")}`,
        full_name: fullName,
        date_of_birth: patientProfile?.date_of_birth ?? null,
        phone: existing.phone ?? patientUser?.phone ?? null,
        clinic_facility: existing.preferred_clinic ?? "MCH Clinic",
        emergency_contact: patientProfile?.emergency_contact_name || patientProfile?.emergency_contact_phone
          ? [patientProfile?.emergency_contact_name, patientProfile?.emergency_contact_phone].filter(Boolean).join(" · ")
          : null,
        blood_group: patientProfile?.blood_group || null,
      },
      update: {},
    });
    if (!existingRecord) await seedAnc1Visit(tx, record.id);
    return tx.rchRequest.findUniqueOrThrow({ where: { id }, include: includeFull() });
  });

  broadcastPlatformDataUpdated("rch");
  const effects = await Promise.allSettled([
    notify(
      existing.patient_id,
      "appointment_confirmed",
      "Your MCH Clinic registration is complete. You can now view your information and download your RCH4 card.",
      null,
      "MCH Clinic registration complete"
    ),
    ...(doctorId && doctorId !== (actor.role === "doctor" ? doctorId : -1) && updated.doctor?.user?.id && actor.role !== "doctor"
      ? [
          notify(
            updated.doctor.user.id,
            "appointment_request",
            "An RCH record has been assigned to you. Open the Reproductive and Child Health (RCH) Service to maintain the RCH4 record.",
            null,
            "RCH record assigned"
          ),
        ]
      : []),
  ]);
  effects.forEach((effect) => {
    if (effect.status === "rejected") console.error("[rch] acceptance notification failed", effect.reason);
  });
  return serializeRequest(updated, actor);
}

/* ----------------------------- record editing ---------------------------- */

async function findStaffRequest(actor: AuthUser, id: number) {
  assertStaff(actor);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid RCH record id.");
  const req = await prisma.rchRequest.findUnique({ where: { id }, include: includeFull() });
  if (!req) throw notFound("RCH record not found.");
  return req;
}

async function ensureRecordForRequest(tx: any, req: any): Promise<any> {
  if (req.record) return req.record;
  const patientUser = req.patient as any;
  const fullName = `${patientUser?.first_name ?? ""} ${patientUser?.last_name ?? ""}`.trim() || null;
  const year = new Date().getUTCFullYear();
  const record = await tx.rchRecord.create({
    data: {
      request_id: req.id,
      anc_number: `ANC-${year}-${String(req.id).padStart(5, "0")}`,
      full_name: fullName,
      phone: req.phone ?? patientUser?.phone ?? null,
      clinic_facility: req.preferred_clinic ?? "MCH Clinic",
    },
  });
  await seedAnc1Visit(tx, record.id);
  return record;
}

export async function updateRchRecord(actor: AuthUser, id: number, body: any) {
  const req = await findStaffRequest(actor, id);
  if (req.status === "pending") throw conflict("Register the patient before editing the RCH4 record.");
  if (req.status === "completed") throw conflict("Completed RCH records are read-only.");
  const data = recordUpdateData(body ?? {});
  if (Object.keys(data).length === 0) return serializeRequest(req, actor);
  autoBmi(data, req.record);

  await rchTransaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medibook:rch-request:${id}`}))`;
    const current = await tx.rchRequest.findUnique({ where: { id }, select: { status: true } });
    if (!current || current.status !== "accepted") throw conflict("This RCH record is no longer editable. Refresh and try again.");
    const existingRecord = await tx.rchRecord.findUnique({
      where: { request_id: id },
      select: { id: true },
    });
    const record = await tx.rchRecord.upsert({
      where: { request_id: id },
      create: {
        request_id: id,
        anc_number: `ANC-${new Date().getUTCFullYear()}-${String(id).padStart(5, "0")}`,
        ...data,
      },
      update: data,
    });
    if (!existingRecord) await seedAnc1Visit(tx, record.id);
  });
  const updated = await prisma.rchRequest.findUniqueOrThrow({ where: { id }, include: includeFull() });
  broadcastPlatformDataUpdated("rch");
  return serializeRequest(updated, actor);
}

/* ------------------------------- ANC visits ------------------------------- */

/**
 * Seed the ANC 1 visit for a freshly created RCH record. The first visit
 * only records the next appointment date (which closes it); its baseline
 * information lives in the Initial Antenatal record.
 */
async function seedAnc1Visit(tx: any, recordId: number): Promise<void> {
  await tx.rchVisit.create({
    data: {
      record_id: recordId,
      visit_number: 1,
    },
  });
}

/** The record's first ANC visit (lowest visit number) is the initial visit. */
function initialVisitOf(req: any): any | null {
  const visits: any[] = req.record?.visits ?? [];
  if (visits.length === 0) return null;
  return visits.reduce((first: any, visit: any) =>
    visit.visit_number < first.visit_number ? visit : first
  );
}

export async function addRchVisit(actor: AuthUser, id: number, body: any) {
  const req = await findStaffRequest(actor, id);
  if (req.status === "pending") throw conflict("Register the patient before recording ANC visits.");
  if (req.status === "completed") throw conflict("Completed RCH records are read-only.");
  const input = sourceOf(body ?? {}, "visit");
  const data = visitUpdateData(input);
  let visitNumber = optInt(input, "visit_number", { min: 1, max: 99, label: "ANC visit number" });
  if (visitNumber === undefined || visitNumber === null) {
    const existing = req.record?.visits ?? [];
    const max = existing.reduce((highest: number, visit: any) => Math.max(highest, visit.visit_number), 0);
    visitNumber = max + 1;
  }
  if (visitNumber < 1 || visitNumber > 99) throw badRequest("Enter an ANC visit number between 1 and 99.");
  const initial = initialVisitOf(req);
  const initialNumber = initial?.visit_number ?? 1;
  if (visitNumber === initialNumber) {
    if (initial && isVisitClosed(initial)) {
      throw conflict(`ANC ${visitNumber} is closed. Add the next ANC visit instead.`);
    }
    assertFirstVisitUpdate(data);
  }
  // Only one ANC visit is open at a time: the previous visit has to be
  // closed (next appointment date saved) before a new one is established.
  const openVisit = (req.record?.visits ?? []).find((visit: any) => !isVisitClosed(visit));
  if (openVisit && openVisit.visit_number !== visitNumber) {
    throw conflict("Close the open ANC visit before opening a new one.");
  }
  if ((req.record?.visits ?? []).some((visit: any) => visit.visit_number === visitNumber)) {
    throw conflict(`ANC ${visitNumber} already exists for this RCH record.`);
  }

  await rchTransaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medibook:rch-request:${id}`}))`;
    const current = await tx.rchRequest.findUnique({ where: { id }, select: { status: true } });
    if (!current || current.status !== "accepted") throw conflict("This RCH record is no longer editable. Refresh and try again.");
    const record = await ensureRecordForRequest(tx, req);
    // A freshly created record is seeded with ANC 1; adding a visit for
    // that already-seeded number folds the new data into the seed visit
    // instead of duplicating visit number 1.
    const existingVisit = await tx.rchVisit.findFirst({
      where: { record_id: record.id, visit_number: visitNumber },
      select: { id: true },
    });
    if (existingVisit) {
      if (Object.keys(data).length > 0) {
        await tx.rchVisit.update({ where: { id: existingVisit.id }, data });
      }
    } else {
      await tx.rchVisit.create({
        data: {
          record_id: record.id,
          visit_number: visitNumber,
          // A new visit is dated the day it is opened; the initial visit only
          // records its next appointment date.
          ...(visitNumber === initialNumber ? {} : { visit_date: new Date() }),
          ...data,
        },
      });
    }
  });
  const updated = await prisma.rchRequest.findUniqueOrThrow({ where: { id }, include: includeFull() });
  broadcastPlatformDataUpdated("rch");
  return serializeRequest(updated, actor);
}

async function resolveVisit(req: any, body: any): Promise<any> {
  const input = body ?? {};
  const visitId = input.visit_id !== undefined ? Number(input.visit_id) : null;
  const visitNumber = input.visit_number !== undefined && input.visit_number !== null && input.visit_number !== ""
    ? Number(input.visit_number)
    : null;
  const visits = req.record?.visits ?? [];
  let visit: any = null;
  if (visitId !== null && Number.isInteger(visitId)) {
    visit = visits.find((item: any) => item.id === visitId) ?? null;
  } else if (visitNumber !== null && Number.isInteger(visitNumber)) {
    visit = visits.find((item: any) => item.visit_number === visitNumber) ?? null;
  }
  if (!visit) throw notFound("ANC visit not found.");
  return visit;
}

export async function updateRchVisit(actor: AuthUser, id: number, body: any) {
  const req = await findStaffRequest(actor, id);
  if (req.status === "pending") throw conflict("Register the patient before editing ANC visits.");
  if (req.status === "completed") throw conflict("Completed RCH records are read-only.");
  const visit = await resolveVisit(req, body);
  const data = visitUpdateData(body ?? {});
  if (Object.keys(data).length === 0) return serializeRequest(req, actor);
  // A closed visit is locked unless it is explicitly reopened for editing.
  // Reopening allows changing its data; the next appointment date is only
  // kept if a new one is submitted, so the visit closes again on save.
  const reopen = body?.reopen === true;
  if (isVisitClosed(visit) && !reopen) throw conflict("This ANC visit is closed and cannot be edited.");
  const initial = initialVisitOf(req);
  if (initial && visit.id === initial.id && !reopen) assertFirstVisitUpdate(data);

  await rchTransaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medibook:rch-request:${id}`}))`;
    const current = await tx.rchRequest.findUnique({ where: { id }, select: { status: true } });
    if (!current || current.status !== "accepted") throw conflict("This RCH record is no longer editable. Refresh and try again.");
    await tx.rchVisit.update({ where: { id: visit.id }, data });
  });
  const updated = await prisma.rchRequest.findUniqueOrThrow({ where: { id }, include: includeFull() });
  broadcastPlatformDataUpdated("rch");
  return serializeRequest(updated, actor);
}

export async function deleteRchVisit(actor: AuthUser, id: number, body: any) {
  const req = await findStaffRequest(actor, id);
  if (req.status === "pending") throw conflict("Register the patient before editing ANC visits.");
  if (req.status === "completed") throw conflict("Completed RCH records are read-only.");
  const visit = await resolveVisit(req, body);
  if (isVisitClosed(visit)) throw conflict("This ANC visit is closed and cannot be deleted.");

  await rchTransaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`medibook:rch-request:${id}`}))`;
    const current = await tx.rchRequest.findUnique({ where: { id }, select: { status: true } });
    if (!current || current.status !== "accepted") throw conflict("This RCH record is no longer editable. Refresh and try again.");
    await tx.rchVisit.delete({ where: { id: visit.id } });
  });
  const updated = await prisma.rchRequest.findUniqueOrThrow({ where: { id }, include: includeFull() });
  broadcastPlatformDataUpdated("rch");
  return serializeRequest(updated, actor);
}

/* ------------------------- complete / delete request ---------------------- */

export async function completeRchRequest(actor: AuthUser, id: number) {
  const req = await findStaffRequest(actor, id);
  if (req.status === "pending") throw conflict("Register the patient before completing the record.");
  if (req.status === "completed") throw conflict("This RCH record is already completed.");
  const changed = await prisma.rchRequest.updateMany({
    where: { id, status: "accepted" },
    data: { status: "completed", completed_at: new Date() },
  });
  if (changed.count !== 1) throw conflict("This RCH record changed before it could be completed. Refresh and try again.");
  const updated = await prisma.rchRequest.findUniqueOrThrow({ where: { id }, include: includeFull() });
  broadcastPlatformDataUpdated("rch");
  await notify(
    req.patient_id,
    "appointment_confirmed",
    "Your Maternal and Child Health (MCH) Clinic record has been completed. You can still view your information and download your RCH4 card.",
    null,
    "MCH Clinic record completed"
  ).catch((error) => console.error("[rch] completion notification failed", error));
  return serializeRequest(updated, actor);
}

export async function deleteRchRequest(actor: AuthUser, id: number) {
  // Doctors, coordinators and administrators may delete an RCH record.
  assertStaff(actor);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid RCH record id.");
  const req = await prisma.rchRequest.findUnique({ where: { id } });
  if (!req) throw notFound("RCH record not found.");
  await prisma.rchRequest.delete({ where: { id } });
  broadcastPlatformDataUpdated("rch");
  return { id };
}

export { dateText };
