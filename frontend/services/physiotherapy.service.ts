/**
 * Physiotherapy Clinic (children).
 *
 * Lifecycle: pending → accepted → completed.
 *
 * The child is an existing hospital patient account: the clinic record
 * references `patient_id` and never creates a duplicate patient. Staff
 * (doctor, coordinator, admin) register the child, maintain the clinic record
 * (registration details and the physiotherapy assessment), treatment plans,
 * sessions, progress reviews, equipment and appointments, and complete the
 * request. The child's account reads its own record once it is accepted.
 */
import { prisma } from "@/lib/db";
import { badRequest, notFound, conflict, forbidden } from "@/lib/errors";
import { notify, broadcastPlatformDataUpdated } from "@/lib/notify";
import type { AuthUser } from "@/lib/auth";

const STAFF_ROLES = ["doctor", "coordinator", "admin"];

const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

function clinicTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, TX_OPTIONS) as Promise<T>;
}

export const PHYSIOTHERAPY_STATUSES = ["pending", "accepted", "completed"] as const;

export function isPhysiotherapyStaff(actor: AuthUser): boolean {
  return STAFF_ROLES.includes(actor.role);
}

function assertStaff(actor: AuthUser): void {
  if (!isPhysiotherapyStaff(actor)) {
    throw forbidden("Only doctors, coordinators and administrators can manage physiotherapy records.");
  }
}

type AnyRecord = Record<string, any>;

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
        patient: {
          select: {
            date_of_birth: true,
            gender: true,
            blood_group: true,
            emergency_contact_name: true,
            emergency_contact_phone: true,
          },
        },
      },
    },
    doctor: {
      include: {
        user: { select: { id: true, first_name: true, last_name: true, email: true, profile_image_id: true } },
      },
    },
    child: {
      include: {
        plans: { orderBy: { created_at: "asc" as const } },
        sessions: { orderBy: { created_at: "asc" as const } },
        progress: { orderBy: { created_at: "asc" as const } },
        equipment: { orderBy: { created_at: "asc" as const } },
        appointments: { orderBy: { created_at: "asc" as const } },
      },
    },
  };
}

/**
 * Lighter include for the list endpoint: only what the summary cards show,
 * instead of every sub-record with all its columns.
 */
function includeList() {
  return {
    patient: { select: { id: true, first_name: true, last_name: true, phone: true, profile_image_id: true } },
    doctor: {
      include: { user: { select: { id: true, first_name: true, last_name: true, profile_image_id: true } } },
    },
    child: {
      select: {
        id: true,
        request_id: true,
        full_name: true,
        patient_ref: true,
        info_saved_at: true,
        plans: { select: { id: true, plan_number: true }, orderBy: { created_at: "asc" as const } },
        sessions: {
          select: { id: true, session_number: true, session_date: true },
          orderBy: { created_at: "asc" as const },
        },
        progress: {
          select: { id: true, assessment_date: true },
          orderBy: { created_at: "asc" as const },
        },
        equipment: {
          select: { id: true, equipment_name: true, prescription_date: true },
          orderBy: { created_at: "asc" as const },
        },
        appointments: {
          select: { id: true, appointment_date: true },
          orderBy: { created_at: "asc" as const },
        },
      },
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
    doctor: req.doctor ? { id: req.doctor.id, user: req.doctor.user } : null,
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
    child: canSeeRecord && req.child ? req.child : null,
  };
}

/* ------------------------------- validation ------------------------------ */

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

function optInt(
  obj: AnyRecord,
  key: string,
  opts: { min?: number; max?: number; label?: string } = {}
): number | null | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === null || raw === "") return null;
  const value = Number(raw);
  const { min = 0, max = 100000, label = key.replaceAll("_", " ") } = opts;
  if (!Number.isFinite(value) || !Number.isInteger(value)) throw badRequest(`Enter a whole number for ${label}.`);
  if (value < min || value > max) throw badRequest(`Enter a valid ${label} between ${min} and ${max}.`);
  return value;
}

function optFloat(
  obj: AnyRecord,
  key: string,
  opts: { min?: number; max?: number; label?: string } = {}
): number | null | undefined {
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

function optEnum(obj: AnyRecord, key: string, allowed: string[], label = key): string | null | undefined {
  if (!has(obj, key)) return undefined;
  const raw = obj[key];
  if (raw === null || raw === "") return null;
  const value = String(raw).trim();
  if (!allowed.includes(value)) throw badRequest(`Choose a valid ${label}.`);
  return value;
}

/* ----------------------------- child record ------------------------------ */

const CHILD_TEXT_FIELDS: Array<[string, number]> = [
  ["patient_ref", 80],
  ["full_name", 200],
  ["sex", 20],
  ["parent_name", 200],
  ["guardian_phone", 32],
  ["address", 500],
  ["referral_source", 200],
  ["medical_history", 2000],
  ["diagnosis", 2000],
  ["chief_complaint", 1000],
  ["history_present_illness", 2000],
  ["birth_history", 1000],
  ["developmental_history", 1000],
  ["muscle_tone", 100],
  ["muscle_strength", 200],
  ["joint_movement", 500],
  ["balance", 100],
  ["coordination", 100],
  ["posture", 500],
  ["walking_pattern", 100],
  ["functional_ability", 2000],
  ["clinical_findings", 4000],
  ["healthcare_worker_name", 200],
  ["professional_registration_number", 100],
];

const CHILD_DATE_FIELDS: string[] = ["date_of_birth", "referral_date"];

const CHILD_ENUMS: Record<string, string[]> = {
  sex: ["male", "female"],
  muscle_tone: ["normal", "hypotonia", "hypertonia"],
  balance: ["normal", "impaired"],
  coordination: ["normal", "impaired"],
  walking_pattern: ["normal", "abnormal", "unable"],
};

function childUpdateData(rawBody: AnyRecord): Record<string, any> {
  const body = sourceOf(rawBody, "child");
  const data: Record<string, any> = {};
  for (const [key, max] of CHILD_TEXT_FIELDS) {
    const value = optText(body, key, max);
    if (value !== undefined) data[key] = value;
  }
  const age = optInt(body, "age", { min: 0, max: 120, label: "age" });
  if (age !== undefined) data.age = age;
  const pain = optInt(body, "pain_score", { min: 0, max: 10, label: "pain score" });
  if (pain !== undefined) data.pain_score = pain;
  const weight = optFloat(body, "weight_kg", { min: 0.5, max: 400, label: "weight" });
  if (weight !== undefined) data.weight_kg = weight;
  const height = optFloat(body, "height_cm", { min: 10, max: 300, label: "height" });
  if (height !== undefined) data.height_cm = height;
  for (const key of CHILD_DATE_FIELDS) {
    const value = optDate(body, key);
    if (value !== undefined) data[key] = value;
  }
  for (const [key, allowed] of Object.entries(CHILD_ENUMS)) {
    const value = optEnum(body, key, allowed, key.replaceAll("_", " "));
    if (value !== undefined) data[key] = value;
  }
  return data;
}

/* --------------------------- sub-records (plan …) ------------------------ */

export const SUB_KINDS = ["plan", "session", "progress", "equipment", "appointment"] as const;
export type SubKind = (typeof SUB_KINDS)[number];

const SUB_DELEGATES: Record<SubKind, string> = {
  plan: "physiotherapyPlan",
  session: "physiotherapySession",
  progress: "physiotherapyProgress",
  equipment: "physiotherapyEquipment",
  appointment: "physiotherapyAppointment",
};

function parseSubKind(value: unknown): SubKind {
  const kind = String(value ?? "") as SubKind;
  if (!SUB_KINDS.includes(kind)) throw badRequest("Unknown physiotherapy record type.");
  return kind;
}

interface SubConfig {
  text: Array<[string, number]>;
  int: Array<[string, { min: number; max: number; label: string }]>;
  date: string[];
  enums: Record<string, string[]>;
}

const SUB_CONFIG: Record<SubKind, SubConfig> = {
  plan: {
    text: [
      ["plan_number", 80],
      ["clinical_diagnosis", 500],
      ["objectives", 2000],
      ["method", 1000],
      ["physiotherapist", 200],
    ],
    int: [
      ["frequency", { min: 1, max: 14, label: "frequency (sessions per week)" }],
      ["duration", { min: 1, max: 104, label: "duration (weeks)" }],
    ],
    date: ["start_date", "review_date"],
    enums: { status: ["active", "completed", "discontinued"] },
  },
  session: {
    text: [
      ["treatment_performed", 2000],
      ["therapist_notes", 2000],
    ],
    int: [
      ["session_number", { min: 1, max: 99, label: "session number" }],
      ["duration_minutes", { min: 0, max: 600, label: "session duration" }],
      ["pain_before", { min: 0, max: 10, label: "pain before" }],
      ["pain_after", { min: 0, max: 10, label: "pain after" }],
    ],
    date: ["session_date", "next_appointment"],
    enums: {
      child_response: ["good", "fair", "poor"],
      attendance: ["attended", "missed", "cancelled"],
    },
  },
  progress: {
    text: [
      ["previous_condition", 2000],
      ["current_condition", 2000],
      ["motor_development", 1000],
      ["muscle_strength", 200],
      ["mobility", 1000],
      ["functional_improvement", 1000],
      ["therapist_comments", 2000],
    ],
    int: [],
    date: ["assessment_date", "next_review"],
    enums: { goal_achievement: ["achieved", "partially_achieved", "not_achieved"] },
  },
  equipment: {
    text: [
      ["equipment_name", 200],
      ["equipment_type", 100],
      ["assigned_professional", 200],
      ["usage_instructions", 1000],
    ],
    int: [],
    date: ["prescription_date", "review_date"],
    enums: { status: ["active", "returned", "replaced"] },
  },
  appointment: {
    text: [
      ["appointment_time", 8],
      ["assigned_therapist", 200],
      ["referral_department", 200],
      ["referral_notes", 1000],
    ],
    int: [],
    date: ["appointment_date"],
    enums: {
      appointment_type: ["initial", "follow_up"],
      status: ["scheduled", "completed", "missed", "cancelled"],
    },
  },
};

function subUpdateData(kind: SubKind, rawBody: AnyRecord, childId: number): Record<string, any> {
  const config = SUB_CONFIG[kind];
  const body = sourceOf(rawBody, kind);
  const data: Record<string, any> = {};
  for (const [key, max] of config.text) {
    const value = optText(body, key, max);
    if (value !== undefined) data[key] = value;
  }
  for (const [key, opts] of config.int) {
    const value = optInt(body, key, opts);
    if (value !== undefined) data[key] = value;
  }
  for (const key of config.date) {
    const value = optDate(body, key);
    if (value !== undefined) data[key] = value;
  }
  for (const [key, allowed] of Object.entries(config.enums)) {
    const value = optEnum(body, key, allowed, key.replaceAll("_", " "));
    if (value !== undefined) data[key] = value;
  }
  if (kind === "session" && has(body, "plan_id")) {
    const planId = optInt(body, "plan_id", { min: 1, label: "treatment plan" });
    data.plan_id = planId === null ? null : planId;
  }
  return data;
}

/* --------------------------------- access -------------------------------- */

async function findRequest(actor: AuthUser, id: number) {
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid physiotherapy record id.");
  const req = await prisma.physiotherapyRequest.findUnique({ where: { id }, include: includeFull() });
  if (!req) throw notFound("Physiotherapy record not found.");
  if (actor.role === "patient" && req.patient_id !== actor.id) {
    throw notFound("Physiotherapy record not found.");
  }
  if (!["patient", ...STAFF_ROLES].includes(actor.role)) throw forbidden();
  return req;
}

async function findStaffRequest(actor: AuthUser, id: number) {
  assertStaff(actor);
  return findRequest(actor, id);
}

/**
 * The child being written to, loaded with a light select: mutations only need
 * the request status and the child id, not the whole record with every
 * sub-record.
 */
async function findEditableChild(actor: AuthUser, id: number) {
  assertStaff(actor);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid physiotherapy record id.");
  const req = await prisma.physiotherapyRequest.findUnique({
    where: { id },
    select: { id: true, status: true, child: { select: { id: true, info_saved_at: true } } },
  });
  if (!req) throw notFound("Physiotherapy record not found.");
  assertEditable(req);
  const child = req.child;
  if (!child) throw conflict("This physiotherapy record has no child information yet.");
  return { status: req.status, childId: child.id, infoSaved: Boolean(child.info_saved_at) };
}

function assertEditable(req: any): void {
  if (req.status === "pending") throw conflict("Register the patient before editing the clinic record.");
  if (req.status === "completed") throw conflict("Completed physiotherapy records are read-only.");
}

async function reload(id: number) {
  return prisma.physiotherapyRequest.findUniqueOrThrow({ where: { id }, include: includeFull() });
}

/* --------------------------------- queries -------------------------------- */

export async function listPhysiotherapyRequests(
  actor: AuthUser,
  filters: { status?: string; patient_id?: number } = {}
) {
  const where: Record<string, any> = {};
  if (actor.role === "patient") where.patient_id = actor.id;
  else assertStaff(actor);
  if (filters.status) where.status = filters.status;
  if (filters.patient_id) where.patient_id = filters.patient_id;
  const rows = await prisma.physiotherapyRequest.findMany({
    where,
    include: includeList(),
    orderBy: { created_at: "desc" },
  });
  return rows.map((row) => serializeRequest(row, actor));
}

export async function getPhysiotherapyRequest(actor: AuthUser, id: number) {
  return serializeRequest(await findRequest(actor, id), actor);
}

/** Staff-facing patient directory (the child's existing hospital registration). */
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
      patient: { select: { date_of_birth: true, gender: true } },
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
    profile: u.patient,
  }));
}

/* ------------------------------- registration ---------------------------- */

function resolvePatient(input: AnyRecord): number {
  const raw = input.patient_id;
  if (raw === null || raw === undefined || raw === "") throw badRequest("Choose the child's patient account.");
  const patientId = Number(raw);
  if (!Number.isInteger(patientId) || patientId <= 0) throw badRequest("Choose a valid patient.");
  return patientId;
}

async function assertPatientAccount(patientId: number): Promise<void> {
  // The child's existing hospital registration is reused: the account must
  // already exist and be a patient.
  const patient = await prisma.user.findUnique({ where: { id: patientId }, select: { id: true, role: true } });
  if (!patient) throw notFound("Patient not found.");
  if (patient.role !== "patient") throw badRequest("Choose a valid patient.");
}

/**
 * Staff registration of a child at the Physiotherapy Clinic. The existing
 * patient account is reused (never duplicated) and a clinic record is opened
 * for it with the child's registration information and assessment fields.
 */
export async function registerPhysiotherapyChild(actor: AuthUser, body: AnyRecord) {
  assertStaff(actor);
  const input = sourceOf(body, "child");
  const patientId = resolvePatient(input);
  await assertPatientAccount(patientId);
  const childData = childUpdateData(input);
  const preferredClinic = optText(input, "preferred_clinic", 200);
  const preferredDate = optDate(input, "preferred_date");
  const phone = optText(input, "phone", 32);
  const notes = optText(input, "notes", 2000);

  const created = await clinicTransaction(async (tx: any) => {
    const request = await tx.physiotherapyRequest.create({
      data: {
        patient_id: patientId,
        preferred_clinic: preferredClinic ?? null,
        preferred_date: preferredDate ?? null,
        phone: phone ?? null,
        notes: notes ?? null,
      },
    });
    await tx.physiotherapyChild.create({
      data: { request_id: request.id, ...childData },
    });
    return request;
  });
  broadcastPlatformDataUpdated("physiotherapy");
  return serializeRequest(await reload(created.id), actor);
}

/* --------------------------- accept / complete --------------------------- */

export async function acceptPhysiotherapyRequest(actor: AuthUser, id: number, body: AnyRecord = {}) {
  const req = await findStaffRequest(actor, id);
  if (req.status !== "pending") throw conflict("This physiotherapy request has already been registered.");
  const doctorId = body?.doctor_id !== undefined && body?.doctor_id !== null && body?.doctor_id !== ""
    ? Number(body.doctor_id)
    : null;
  if (doctorId !== null) {
    const doctor = await prisma.doctor.findUnique({ where: { id: doctorId }, select: { id: true } });
    if (!doctor) throw badRequest("Choose a valid doctor.");
  }
  const name = `${actor.first_name ?? ""} ${actor.last_name ?? ""}`.trim();
  const changed = await prisma.physiotherapyRequest.updateMany({
    where: { id, status: "pending" },
    data: {
      status: "accepted",
      accepted_by_name: name || null,
      accepted_by_role: actor.role,
      accepted_at: new Date(),
      ...(doctorId !== null ? { doctor_id: doctorId } : {}),
    },
  });
  if (changed.count !== 1) throw conflict("This physiotherapy request changed before it could be registered. Refresh and try again.");
  broadcastPlatformDataUpdated("physiotherapy");
  await notify(
    req.patient_id,
    "appointment_confirmed",
    "Your Physiotherapy Clinic registration has been accepted. You can now view your child's record.",
    null,
    "Physiotherapy Clinic registered"
  ).catch((error) => console.error("[physiotherapy] accept notification failed", error));
  return serializeRequest(await reload(id), actor);
}

export async function completePhysiotherapyRequest(actor: AuthUser, id: number) {
  const req = await findStaffRequest(actor, id);
  if (req.status === "pending") throw conflict("Register the patient before completing the record.");
  if (req.status === "completed") throw conflict("This physiotherapy record is already completed.");
  const changed = await prisma.physiotherapyRequest.updateMany({
    where: { id, status: "accepted" },
    data: { status: "completed", completed_at: new Date() },
  });
  if (changed.count !== 1) throw conflict("This physiotherapy record changed before it could be completed. Refresh and try again.");
  broadcastPlatformDataUpdated("physiotherapy");
  await notify(
    req.patient_id,
    "appointment_confirmed",
    "Your Physiotherapy Clinic record has been completed. You can still view your child's information.",
    null,
    "Physiotherapy Clinic completed"
  ).catch((error) => console.error("[physiotherapy] completion notification failed", error));
  return serializeRequest(await reload(id), actor);
}

export async function deletePhysiotherapyRequest(actor: AuthUser, id: number) {
  assertStaff(actor);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid physiotherapy record id.");
  const req = await prisma.physiotherapyRequest.findUnique({ where: { id }, select: { id: true } });
  if (!req) throw notFound("Physiotherapy record not found.");
  await prisma.physiotherapyRequest.delete({ where: { id } });
  broadcastPlatformDataUpdated("physiotherapy");
  return { id };
}

/* ------------------------------ child record ----------------------------- */

/**
 * One-time child information (identity, background, first worker signature).
 * Once saved it moves to the Child information page and leaves the assessment
 * section.
 */
const ONE_TIME_INFO_KEYS = [
  "full_name",
  "date_of_birth",
  "age",
  "sex",
  "parent_name",
  "guardian_phone",
  "address",
  "referral_source",
  "referral_date",
  "birth_history",
  "medical_history",
  "developmental_history",
  "healthcare_worker_name",
  "professional_registration_number",
];

export async function updatePhysiotherapyChild(actor: AuthUser, id: number, body: AnyRecord) {
  const { childId, infoSaved } = await findEditableChild(actor, id);
  const data = childUpdateData(body);
  // The first save of the child's information marks it as stored so it is
  // only shown on the Child information page afterwards.
  const infoFilled = ONE_TIME_INFO_KEYS.some(
    (key) => data[key] !== undefined && data[key] !== null && data[key] !== ""
  );
  if (!infoSaved && infoFilled) data.info_saved_at = new Date();
  if (Object.keys(data).length > 0) {
    await prisma.physiotherapyChild.update({ where: { id: childId }, data });
  }
  broadcastPlatformDataUpdated("physiotherapy");
  return serializeRequest(await reload(id), actor);
}

/* ------------------------------ sub-records ------------------------------ */

function subDelegate(kind: SubKind): any {
  return (prisma as any)[SUB_DELEGATES[kind]];
}

async function assertPlanOfChild(childId: number, planId: number | null | undefined): Promise<void> {
  if (planId === null || planId === undefined) return;
  const plan = await prisma.physiotherapyPlan.findUnique({ where: { id: planId }, select: { child_id: true } });
  if (!plan || plan.child_id !== childId) throw badRequest("Choose a treatment plan of this child.");
}

export async function addPhysiotherapySubRecord(actor: AuthUser, id: number, rawKind: unknown, body: AnyRecord) {
  const { childId } = await findEditableChild(actor, id);
  const kind = parseSubKind(rawKind);
  const data = subUpdateData(kind, body, childId);
  if (kind === "session") await assertPlanOfChild(childId, data.plan_id);
  await subDelegate(kind).create({ data: { child_id: childId, ...data } });
  broadcastPlatformDataUpdated("physiotherapy");
  return serializeRequest(await reload(id), actor);
}

export async function updatePhysiotherapySubRecord(
  actor: AuthUser,
  id: number,
  rawKind: unknown,
  subId: number,
  body: AnyRecord
) {
  const { childId } = await findEditableChild(actor, id);
  const kind = parseSubKind(rawKind);
  if (!Number.isInteger(subId) || subId <= 0) throw badRequest("Invalid physiotherapy sub-record id.");
  const existing = await subDelegate(kind).findUnique({ where: { id: subId } });
  if (!existing || existing.child_id !== childId) throw notFound("Physiotherapy record not found.");
  const data = subUpdateData(kind, body, childId);
  if (kind === "session") await assertPlanOfChild(childId, data.plan_id);
  await subDelegate(kind).update({ where: { id: subId }, data });
  broadcastPlatformDataUpdated("physiotherapy");
  return serializeRequest(await reload(id), actor);
}

export async function deletePhysiotherapySubRecord(
  actor: AuthUser,
  id: number,
  rawKind: unknown,
  subId: number
) {
  const { childId } = await findEditableChild(actor, id);
  const kind = parseSubKind(rawKind);
  if (!Number.isInteger(subId) || subId <= 0) throw badRequest("Invalid physiotherapy sub-record id.");
  const existing = await subDelegate(kind).findUnique({ where: { id: subId } });
  if (!existing || existing.child_id !== childId) throw notFound("Physiotherapy record not found.");
  await subDelegate(kind).delete({ where: { id: subId } });
  broadcastPlatformDataUpdated("physiotherapy");
  return serializeRequest(await reload(id), actor);
}
