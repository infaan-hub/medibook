/**
 * Reproductive and Child Health (RCH) service / Maternal and Child Health
 * (MCH) Clinic.
 *
 * Covers the whole feature without a database:
 *  - the request → accepted → completed lifecycle, role gates, auto-filled
 *    RCH4 record, section A–I editing and ANC 1–6+ visit management;
 *  - `collectRchReport` authorization (patients only after acceptance, staff
 *    never on a pending request) and the auto-filled card view model;
 *  - the rendered Zanzibar Ministry of Health RCH4 card PDF content.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFParse } from "pdf-parse";

import { ApiError } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as rch from "@/services/rch.service";
import { collectRchReport, type RchCardVisit, type RchReportData } from "@/reports/data/rch";
import { ageFrom } from "@/reports/data/format";
import { RCH4_CARD_TITLE, renderRch4Card } from "@/reports/pdf/rch";

/* ------------------------------- test doubles ------------------------------ */

const db = vi.hoisted(() => {
  const fn = () => vi.fn();
  const models = () => ({
    rchRequest: {
      findUnique: fn(),
      findUniqueOrThrow: fn(),
      findFirst: fn(),
      findMany: fn(),
      create: fn(),
      updateMany: fn(),
      delete: fn(),
    },
    rchRecord: { upsert: fn(), create: fn(), findUnique: fn() },
    rchVisit: { create: fn(), update: fn(), delete: fn(), findFirst: fn() },
  });
  return {
    $transaction: fn(),
    doctor: { findUnique: fn() },
    user: { findUnique: fn(), findMany: fn() },
    ...models(),
    tx: { $executeRaw: fn(), ...models() },
  };
});

const notify = vi.hoisted(() => vi.fn());
const broadcastPlatformDataUpdated = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/notify", () => ({ notify, broadcastPlatformDataUpdated }));

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (cb: (tx: typeof db.tx) => unknown) => cb(db.tx));
  db.tx.$executeRaw.mockResolvedValue(1);
  notify.mockResolvedValue({ id: 1 });
  db.rchRequest.findUnique.mockResolvedValue(null);
  db.rchRequest.findMany.mockResolvedValue([]);
  db.doctor.findUnique.mockResolvedValue(null);
});

/* ---------------------------------- actors -------------------------------- */

function actor(id: number, role: string, first_name: string, last_name: string): AuthUser {
  return {
    id,
    role,
    first_name,
    last_name,
    username: `u${id}`,
    email: `u${id}@example.com`,
    phone: "",
    is_superuser: false,
  } as unknown as AuthUser;
}

const PATIENT_ACTOR = actor(7, "patient", "Salma", "Juma");
const OTHER_PATIENT_ACTOR = actor(8, "patient", "Zainab", "Ali");
const DOCTOR_ACTOR = actor(3, "doctor", "Amina", "Hassan");
const COORDINATOR_ACTOR = actor(20, "coordinator", "Neema", "Omar");
const ADMIN_ACTOR = actor(1, "admin", "Admin", "MediBook");
const UNKNOWN_ACTOR = actor(99, "receptionist", "Reception", "Desk");

/* --------------------------------- fixtures ------------------------------- */

const T0 = new Date("2026-11-27T13:40:00.000Z");

const PATIENT_USER = {
  id: 7,
  username: "salma",
  email: "salma@example.com",
  phone: "+255777000111",
  first_name: "Salma",
  last_name: "Juma",
  profile_image_id: null,
  created_at: new Date("2025-11-14T08:00:00.000Z"),
  patient: {
    date_of_birth: new Date("1996-04-11T00:00:00.000Z"),
    gender: "female",
    blood_group: "O+",
    emergency_contact_name: "Amina Juma",
    emergency_contact_phone: "+255777000222",
  },
};

const DOCTOR_USER = {
  id: 12,
  username: "amina",
  email: "amina@example.com",
  first_name: "Amina",
  last_name: "Hassan",
  profile_image_id: null,
};

const DOCTOR_ROW = {
  id: 3,
  user_id: 12,
  user: DOCTOR_USER,
  specialties: [],
  hospitals: [],
};

function visitRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    record_id: 31,
    visit_number: 1,
    visit_date: new Date("2026-11-28T00:00:00.000Z"),
    gestational_age_weeks: 14,
    weight_kg: 61.5,
    blood_pressure: "112/70",
    fundal_height: "14 cm",
    fetal_heartbeat: "148 bpm",
    lab_results: "Hb 11.8",
    medication_given: "Ferrous sulphate",
    clinical_observations: "Well",
    healthcare_worker_name: "Nurse Fatma Said",
    healthcare_worker_signature: "F. Said",
    next_appointment_date: new Date("2026-12-26T00:00:00.000Z"),
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

function recordRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 31,
    request_id: 7,
    anc_number: "ANC-2026-00007",
    full_name: "Salma Juma",
    date_of_birth: new Date("1996-04-11T00:00:00.000Z"),
    age: 30,
    phone: "+255777000111",
    region: "Kaskazini Unguja",
    district: "Kaskazini A",
    ward: "Kivunge",
    village: "Kivunge Mjini",
    education: "Secondary",
    occupation: "Farmer",
    marital_status: "Married",
    partner_name: "Juma Ali",
    partner_phone: "+255777000222",
    clinic_facility: "Kivunge MCH Clinic",
    gravida: 2,
    para: 1,
    abortions: 0,
    living_children: 1,
    stillbirth_history: "None",
    previous_c_section: "No",
    previous_complications: "None",
    last_delivery_date: new Date("2023-06-18T00:00:00.000Z"),
    lmp: new Date("2026-09-20T00:00:00.000Z"),
    edd: new Date("2027-06-27T00:00:00.000Z"),
    pregnancy_confirmation: "Positive urine hCG",
    gestational_age_weeks: 14,
    trimester: "second",
    pregnancy_type: "singleton",
    ultrasound: "Single live intrauterine fetus, GA 14w2d",
    fetal_heartbeat: "Present (148 bpm)",
    fetal_movement: "Not yet felt",
    fundal_height: "14 cm",
    blood_pressure: "112/70",
    weight_kg: 61.5,
    height_cm: 162,
    bmi: 23.4,
    temperature: 36.7,
    haemoglobin: 11.8,
    urine_exam: "Protein negative, glucose negative",
    oedema: "None",
    abdominal_exam: "Soft, non-tender",
    hiv: "Negative (tested 28 Nov 2026)",
    syphilis: "Negative",
    hepatitis_b: "Negative",
    blood_group: "O",
    rhesus_factor: "Positive",
    lab_haemoglobin: 11.8,
    malaria_rdt: "Negative",
    urinalysis: "Normal",
    blood_glucose: 4.6,
    lab_ultrasound: "Single live fetus, GA 14w2d",
    iron_supplements: "Ferrous sulphate 200 mg daily",
    folic_acid: "5 mg daily",
    iptp_sp: "SP 3 tablets at 16 weeks",
    tt_vaccination: "TT1 given 28 Nov 2026",
    llin: "One ITN issued",
    calcium: "Calcium 1 g daily",
    other_medication: "Mebendazole 500 mg single dose",
    preferred_delivery_facility: "Kivunge MCH Clinic",
    planned_transport: "Neighbour's car",
    emergency_contact: "Juma Ali · +255777000222",
    accompanying_person: "Mother-in-law",
    essential_delivery_supplies: "Kitenge, baby clothes, pads",
    referral_facility: "Mnazi Mmoja Hospital",
    danger_vaginal_bleeding: false,
    danger_headache_vision: true,
    danger_convulsions: false,
    danger_abdominal_pain: false,
    danger_fever: false,
    danger_breathing: false,
    danger_fetal_movement: true,
    danger_fluid_leak: false,
    health_education_notes: "Counselled on nutrition and danger signs.",
    residential_address: "Kivunge Mjini, Kaskazini A",
    pulse: 82,
    muac: 24.5,
    general_findings: "Healthy, no oedema, no pallor",
    haemoglobin_status: "done",
    blood_group_status: "done",
    hiv_status: "done",
    syphilis_status: "done",
    hepatitis_b_status: "done",
    malaria_status: "done",
    urine_status: "done",
    blood_glucose_status: "done",
    doctor_assessment: "Normal pregnancy, second trimester",
    advice_health_education: "Balanced diet and danger signs",
    referral_required: false,
    referral_details: null,
    next_anc_date: new Date("2026-12-26T00:00:00.000Z"),
    healthcare_worker_name: "Nurse Fatma Said",
    professional_registration_number: "ZN-12345",
    clinical_notes: "Healthy mother, no complications.",
    visits: [],
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

function requestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    patient_id: 7,
    patient: PATIENT_USER,
    doctor_id: null,
    doctor: null,
    preferred_clinic: "Kivunge MCH Clinic",
    preferred_date: new Date("2026-12-01T00:00:00.000Z"),
    phone: "+255777000111",
    notes: "First pregnancy, referred from Unguja Ukuu health post.",
    status: "pending",
    accepted_by_name: null,
    accepted_by_role: null,
    accepted_at: null,
    completed_at: null,
    record: null,
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

/** Assert a rejection carries the HTTP status the route would answer with. */
async function expectStatus(promise: Promise<unknown>, status: number): Promise<ApiError> {
  let caught: unknown = null;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ApiError);
  expect((caught as ApiError).status).toBe(status);
  return caught as ApiError;
}

/* ============================ request creation ============================ */

describe("createRchRequest — staff-only MCH Clinic request", () => {
  it("creates a pending request with trimmed details and broadcasts", async () => {
    db.user.findUnique.mockResolvedValue({ id: 7, role: "patient" });
    db.tx.rchRequest.findFirst.mockResolvedValue(null);
    db.tx.rchRequest.create.mockResolvedValue(requestRow({ notes: "First pregnancy" }));

    const result = await rch.createRchRequest(DOCTOR_ACTOR, {
      patient_id: 7,
      preferred_clinic: "  Kivunge MCH Clinic  ",
      preferred_date: "2026-12-01",
      phone: " +255777000111 ",
      notes: "First pregnancy",
    });

    expect(result.status).toBe("pending");
    expect(result.patient_id).toBe(7);
    expect(result.record).toBeNull();
    expect(result.preferred_clinic).toBe("Kivunge MCH Clinic");
    expect(db.tx.rchRequest.findFirst).toHaveBeenCalledWith({
      where: { patient_id: 7, status: { in: ["pending", "accepted"] } },
      select: { id: true },
    });
    expect(db.tx.rchRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          patient_id: 7,
          preferred_clinic: "Kivunge MCH Clinic",
          preferred_date: new Date("2026-12-01T00:00:00.000Z"),
          phone: "+255777000111",
          notes: "First pregnancy",
          status: "pending",
        },
      })
    );
    expect(db.tx.$executeRaw).toHaveBeenCalled();
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
  });

  it("refuses a second active request while one is pending or accepted", async () => {
    db.user.findUnique.mockResolvedValue({ id: 7, role: "patient" });
    db.tx.rchRequest.findFirst.mockResolvedValue({ id: 9 });

    const error = await expectStatus(rch.createRchRequest(DOCTOR_ACTOR, { patient_id: 7 }), 409);

    expect(error.message).toMatch(/active Maternal and Child Health/i);
    expect(db.tx.rchRequest.create).not.toHaveBeenCalled();
    expect(broadcastPlatformDataUpdated).not.toHaveBeenCalled();
  });

  it("refuses patients and unknown roles, and staff need a patient_id", async () => {
    // Patients no longer request for themselves: the clinic registers them.
    await expectStatus(rch.createRchRequest(PATIENT_ACTOR, {}), 403);
    await expectStatus(rch.createRchRequest(UNKNOWN_ACTOR, {}), 403);
    // Staff may register for a chosen patient, but must choose one.
    for (const staff of [DOCTOR_ACTOR, COORDINATOR_ACTOR, ADMIN_ACTOR]) {
      const error = await expectStatus(rch.createRchRequest(staff, {}), 400);
      expect(error.message).toMatch(/Choose the patient/);
    }
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("lets staff register a request for a chosen patient", async () => {
    db.user.findUnique.mockResolvedValue({ id: 7, role: "patient" });
    db.tx.rchRequest.findFirst.mockResolvedValue(null);
    db.tx.rchRequest.create.mockResolvedValue(requestRow());

    const result = await rch.createRchRequest(DOCTOR_ACTOR, {
      patient_id: 7,
      preferred_clinic: "  Kivunge MCH Clinic  ",
    });

    expect(result.status).toBe("pending");
    expect(result.patient_id).toBe(7);
    expect(db.user.findUnique).toHaveBeenCalledWith({
      where: { id: 7 },
      select: { id: true, role: true },
    });
    // The duplicate-active check is keyed on the target patient.
    expect(db.tx.rchRequest.findFirst).toHaveBeenCalledWith({
      where: { patient_id: 7, status: { in: ["pending", "accepted"] } },
      select: { id: true },
    });
    expect(db.tx.rchRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ patient_id: 7, status: "pending", preferred_clinic: "Kivunge MCH Clinic" }),
      })
    );
  });

  it("refuses a staff registration without a patient, for an unknown patient, or for a non-patient", async () => {
    await expectStatus(rch.createRchRequest(COORDINATOR_ACTOR, {}), 400);
    await expectStatus(rch.createRchRequest(COORDINATOR_ACTOR, { patient_id: "abc" }), 400);
    await expectStatus(rch.createRchRequest(COORDINATOR_ACTOR, { patient_id: 999 }), 404);
    db.user.findUnique.mockResolvedValue({ id: 3, role: "doctor" });
    await expectStatus(rch.createRchRequest(COORDINATOR_ACTOR, { patient_id: 3 }), 400);
  });

  it("rejects an impossible preferred date before opening a transaction", async () => {
    const error = await expectStatus(
      rch.createRchRequest(DOCTOR_ACTOR, { patient_id: 7, preferred_date: "2026-02-30" }),
      400
    );
    expect(error.message).toMatch(/preferred date/i);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

/* ======================== ANC-RCH4 registration ========================== */

describe("registerRchPatient — the /rch/new wizard", () => {
  const REGISTRATION = {
    patient_id: 7,
    anc_number: "ANC-2026-00042",
    visit_number: "2",
    visit_date: "2026-12-01",
    clinic_facility: "Kivunge MCH Clinic",
    full_name: "Salma Juma",
    date_of_birth: "1996-04-11",
    age: "30",
    phone: "+255777000111",
    marital_status: "married",
    residential_address: "Kivunge Mjini",
    gravida: "2",
    para: "1",
    abortions: "0",
    living_children: "1",
    lmp: "2026-09-20",
    pregnancy_confirmation: "Positive",
    last_delivery_date: "2023-06-18",
    previous_complications: "None",
    gestational_age_weeks: "14",
    trimester: "second",
    edd: "2027-06-27",
    pregnancy_type: "singleton",
    blood_pressure: "112/70",
    weight_kg: "61.5",
    height_cm: "162",
    temperature: "36.7",
    pulse: "82",
    muac: "24.5",
    general_findings: "Healthy",
  };

  function setupRegistration(actorRow: any = DOCTOR_ACTOR) {
    db.user.findUnique.mockResolvedValue({ id: 7, role: "patient" });
    if (actorRow.role === "doctor") db.doctor.findUnique.mockResolvedValue(DOCTOR_ROW);
    db.tx.rchRequest.findFirst.mockResolvedValue(null);
    db.tx.rchRequest.create.mockResolvedValue({ id: 7 });
    db.tx.rchRecord.create.mockResolvedValue({ id: 31, request_id: 7 });
    db.tx.rchVisit.create.mockResolvedValue({ id: 11 });
    db.tx.rchRequest.findUniqueOrThrow.mockResolvedValue(requestRow({ status: "accepted" }));
  }

  it("opens an accepted request, creates the RCH4 record and seeds the registration visit", async () => {
    setupRegistration();

    const result = await rch.registerRchPatient(DOCTOR_ACTOR, REGISTRATION);

    expect(db.tx.rchRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        patient_id: 7,
        doctor_id: 3,
        preferred_clinic: "Kivunge MCH Clinic",
        preferred_date: new Date("2026-12-01T00:00:00.000Z"),
        phone: "+255777000111",
        status: "accepted",
        accepted_by_name: "Amina Hassan",
        accepted_by_role: "doctor",
        accepted_at: expect.any(Date),
      }),
    });
    expect(db.tx.rchRecord.create).toHaveBeenCalledWith({
      data: {
        request_id: 7,
        anc_number: "ANC-2026-00042",
        full_name: "Salma Juma",
        date_of_birth: new Date("1996-04-11T00:00:00.000Z"),
        age: 30,
        phone: "+255777000111",
        marital_status: "married",
        residential_address: "Kivunge Mjini",
        gravida: 2,
        para: 1,
        abortions: 0,
        living_children: 1,
        lmp: new Date("2026-09-20T00:00:00.000Z"),
        pregnancy_confirmation: "Positive",
        last_delivery_date: new Date("2023-06-18T00:00:00.000Z"),
        previous_complications: "None",
        gestational_age_weeks: 14,
        trimester: "second",
        edd: new Date("2027-06-27T00:00:00.000Z"),
        pregnancy_type: "singleton",
        blood_pressure: "112/70",
        weight_kg: 61.5,
        height_cm: 162,
        bmi: 23.4,
        temperature: 36.7,
        pulse: 82,
        muac: 24.5,
        general_findings: "Healthy",
        clinic_facility: "Kivunge MCH Clinic",
      },
    });
    expect(db.tx.rchVisit.create).toHaveBeenCalledWith({
      data: {
        record_id: 31,
        visit_number: 2,
      },
    });
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
    expect(result.status).toBe("accepted");
  });

  it("leaves the doctor unassigned when a coordinator registers", async () => {
    setupRegistration(COORDINATOR_ACTOR);

    await rch.registerRchPatient(COORDINATOR_ACTOR, REGISTRATION);

    expect(db.doctor.findUnique).not.toHaveBeenCalled();
    expect(db.tx.rchRequest.create.mock.calls[0][0].data.doctor_id).toBeNull();
    expect(db.tx.rchRequest.create.mock.calls[0][0].data.accepted_by_role).toBe("coordinator");
  });

  it("defaults the registration visit to ANC 1", async () => {
    setupRegistration();

    await rch.registerRchPatient(DOCTOR_ACTOR, { ...REGISTRATION, visit_number: "" });

    expect(db.tx.rchVisit.create.mock.calls[0][0].data.visit_number).toBe(1);
  });

  it("refuses non-staff, a missing or invalid patient, and missing required registration data", async () => {
    await expectStatus(rch.registerRchPatient(PATIENT_ACTOR, REGISTRATION), 403);

    await expectStatus(rch.registerRchPatient(COORDINATOR_ACTOR, { ...REGISTRATION, patient_id: "" }), 400);
    db.user.findUnique.mockResolvedValue(null);
    await expectStatus(rch.registerRchPatient(COORDINATOR_ACTOR, REGISTRATION), 404);
    db.user.findUnique.mockResolvedValue({ id: 3, role: "doctor" });
    await expectStatus(rch.registerRchPatient(COORDINATOR_ACTOR, REGISTRATION), 400);

    db.user.findUnique.mockResolvedValue({ id: 7, role: "patient" });
    await expectStatus(rch.registerRchPatient(COORDINATOR_ACTOR, { ...REGISTRATION, anc_number: "" }), 400);
    await expectStatus(rch.registerRchPatient(COORDINATOR_ACTOR, { ...REGISTRATION, full_name: "" }), 400);
    await expectStatus(rch.registerRchPatient(COORDINATOR_ACTOR, { ...REGISTRATION, phone: "" }), 400);
    await expectStatus(rch.registerRchPatient(COORDINATOR_ACTOR, { ...REGISTRATION, visit_date: "" }), 400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a patient who already has an active request", async () => {
    setupRegistration();
    db.tx.rchRequest.findFirst.mockResolvedValue({ id: 9 });

    const error = await expectStatus(rch.registerRchPatient(DOCTOR_ACTOR, REGISTRATION), 409);

    expect(error.message).toMatch(/active Maternal and Child Health/i);
    expect(db.tx.rchRecord.create).not.toHaveBeenCalled();
  });
});

/* ============================ staff patient list ======================= */

describe("listPatients — staff patient directory", () => {
  const PATIENT_DIRECTORY_ROW = {
    id: 7,
    username: "salma",
    email: "salma@example.com",
    first_name: "Salma",
    last_name: "Juma",
    phone: "+255777000111",
    profile_image_id: null,
    patient: {
      date_of_birth: new Date("1996-04-11T00:00:00.000Z"),
      gender: "female",
      blood_group: "O+",
      allergies: [],
      medical_history: [],
    },
  };

  it("lists patients with profile data", async () => {
    db.user.findMany.mockResolvedValue([PATIENT_DIRECTORY_ROW]);

    const rows = await rch.listPatients();

    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { role: "patient" },
        orderBy: [{ first_name: "asc" }, { last_name: "asc" }],
        take: 100,
      })
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 7,
      username: "salma",
      first_name: "Salma",
      last_name: "Juma",
      profile: PATIENT_DIRECTORY_ROW.patient,
    });
  });

  it("filters by search", async () => {
    db.user.findMany.mockResolvedValue([]);

    await rch.listPatients("sal");

    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { role: "patient", OR: expect.any(Array) },
      })
    );
  });
});

/* ========================== listing and reading =========================== */

describe("listRchRequests / getRchRequest — scoping and record visibility", () => {
  it("scopes a patient to her own requests and hides the record while pending", async () => {
    const acceptedRecord = recordRow({
      id: 32,
      request_id: 8,
      visits: [visitRow({ id: 12, visit_number: 2 }), visitRow({ id: 11, visit_number: 1 })],
    });
    db.rchRequest.findMany.mockResolvedValue([
      requestRow({ id: 7, status: "pending", record: recordRow() }),
      requestRow({ id: 8, status: "accepted", record: acceptedRecord }),
    ]);

    const rows = await rch.listRchRequests(PATIENT_ACTOR, { patient_id: 999, status: "accepted" });

    expect(db.rchRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { patient_id: 7, status: "accepted" },
        orderBy: { created_at: "desc" },
        take: 200,
      })
    );
    expect(rows[0].record).toBeNull();
    expect(rows[1].record).not.toBeNull();
    expect(rows[1].record.visits.map((visit: any) => visit.visit_number)).toEqual([1, 2]);
  });

  it("lets staff list every request and filter by patient", async () => {
    db.rchRequest.findMany.mockResolvedValue([requestRow({ status: "accepted", record: recordRow() })]);

    const rows = await rch.listRchRequests(DOCTOR_ACTOR);
    expect(db.rchRequest.findMany.mock.calls[0][0].where).toEqual({});
    expect(rows[0].record).not.toBeNull();

    await rch.listRchRequests(COORDINATOR_ACTOR, { patient_id: 7 });
    expect(db.rchRequest.findMany.mock.calls[1][0].where).toEqual({ patient_id: 7 });

    await rch.listRchRequests(ADMIN_ACTOR, { status: "completed" });
    expect(db.rchRequest.findMany.mock.calls[2][0].where).toEqual({ status: "completed" });
  });

  it("refuses list access to unknown roles", async () => {
    await expectStatus(rch.listRchRequests(UNKNOWN_ACTOR), 403);
    expect(db.rchRequest.findMany).not.toHaveBeenCalled();
  });

  it("404s a missing request and 400s a bad id", async () => {
    await expectStatus(rch.getRchRequest(PATIENT_ACTOR, 0), 400);
    db.rchRequest.findUnique.mockResolvedValue(null);
    await expectStatus(rch.getRchRequest(PATIENT_ACTOR, 999), 404);
  });

  it("refuses another patient's request", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted", record: recordRow() }));
    await expectStatus(rch.getRchRequest(OTHER_PATIENT_ACTOR, 7), 403);
  });

  it("shows a patient her record only after acceptance, while staff see it at any status", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "pending", record: recordRow() }));

    const pendingForPatient = await rch.getRchRequest(PATIENT_ACTOR, 7);
    expect(pendingForPatient.record).toBeNull();

    const pendingForStaff = await rch.getRchRequest(DOCTOR_ACTOR, 7);
    expect(pendingForStaff.record).not.toBeNull();

    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted", record: recordRow() }));
    const acceptedForPatient = await rch.getRchRequest(PATIENT_ACTOR, 7);
    expect(acceptedForPatient.record).not.toBeNull();
  });

  it("refuses unknown roles", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow());
    await expectStatus(rch.getRchRequest(UNKNOWN_ACTOR, 7), 403);
  });
});

/* ============================== acceptance ================================ */

describe("acceptRchRequest — staff acceptance and RCH4 record auto-fill", () => {
  const YEAR = new Date().getUTCFullYear();

  function setupAccept(updated?: Record<string, unknown>) {
    db.rchRequest.findUnique.mockResolvedValue(requestRow());
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "pending", doctor_id: null });
    db.tx.rchRequest.updateMany.mockResolvedValue({ count: 1 });
    db.tx.rchRecord.findUnique.mockResolvedValue(null);
    db.tx.rchRecord.upsert.mockResolvedValue(recordRow());
    db.tx.rchRequest.findUniqueOrThrow.mockResolvedValue(
      updated ?? requestRow({ status: "accepted", accepted_at: new Date("2026-11-28T06:12:00.000Z") })
    );
  }

  it("lets a doctor accept and assign the request to herself", async () => {
    setupAccept(
      requestRow({
        status: "accepted",
        doctor_id: 3,
        doctor: DOCTOR_ROW,
        accepted_by_name: "Amina Hassan",
        accepted_by_role: "doctor",
        accepted_at: new Date("2026-11-28T06:12:00.000Z"),
      })
    );
    db.doctor.findUnique.mockResolvedValue(DOCTOR_ROW);

    const result = await rch.acceptRchRequest(DOCTOR_ACTOR, 7);

    expect(db.doctor.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id: 3 } }));
    expect(db.tx.rchRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: "pending" },
      data: expect.objectContaining({
        status: "accepted",
        doctor_id: 3,
        accepted_by_name: "Amina Hassan",
        accepted_by_role: "doctor",
        accepted_at: expect.any(Date),
      }),
    });
    expect(db.tx.rchRecord.upsert).toHaveBeenCalledWith({
      where: { request_id: 7 },
      create: {
        request_id: 7,
        anc_number: `ANC-${YEAR}-00007`,
        full_name: "Salma Juma",
        date_of_birth: PATIENT_USER.patient.date_of_birth,
        phone: "+255777000111",
        clinic_facility: "Kivunge MCH Clinic",
        emergency_contact: "Amina Juma · +255777000222",
        blood_group: "O+",
      },
      update: {},
    });
    // A freshly created record is seeded with the ANC 1 visit.
    expect(db.tx.rchVisit.create).toHaveBeenCalledWith({
      data: {
        record_id: 31,
        visit_number: 1,
      },
    });
    expect(result.status).toBe("accepted");
    expect(result.doctor_id).toBe(3);
    expect(result.doctor).toEqual({ id: 3, user: DOCTOR_USER });
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      7,
      "appointment_confirmed",
      expect.stringMatching(/registration is complete/i),
      null,
      "MCH Clinic registration complete"
    );
  });

  it("does not seed the ANC 1 visit when the record already exists", async () => {
    setupAccept();
    db.tx.rchRecord.findUnique.mockResolvedValue({ id: 31 });
    db.doctor.findUnique.mockResolvedValue(DOCTOR_ROW);

    await rch.acceptRchRequest(DOCTOR_ACTOR, 7);

    expect(db.tx.rchVisit.create).not.toHaveBeenCalled();
  });

  it("lets a coordinator assign an available doctor and notifies both", async () => {
    setupAccept(
      requestRow({
        status: "accepted",
        doctor_id: 4,
        doctor: { id: 4, user: DOCTOR_USER },
        accepted_by_name: "Neema Omar",
        accepted_by_role: "coordinator",
      })
    );
    db.doctor.findUnique.mockResolvedValue({ id: 4, user: DOCTOR_USER });

    const result = await rch.acceptRchRequest(COORDINATOR_ACTOR, 7, { doctor_id: "4" });

    expect(db.doctor.findUnique).toHaveBeenCalledWith({ where: { id: 4 }, include: { user: true } });
    expect(db.tx.rchRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: "pending" },
      data: expect.objectContaining({
        doctor_id: 4,
        accepted_by_name: "Neema Omar",
        accepted_by_role: "coordinator",
      }),
    });
    expect(result.doctor_id).toBe(4);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenNthCalledWith(
      1,
      7,
      "appointment_confirmed",
      expect.stringMatching(/registration is complete/i),
      null,
      "MCH Clinic registration complete"
    );
    expect(notify).toHaveBeenNthCalledWith(
      2,
      12,
      "appointment_request",
      expect.stringMatching(/assigned/i),
      null,
      "RCH record assigned"
    );
  });

  it("lets an admin accept without assigning a doctor", async () => {
    setupAccept(
      requestRow({ status: "accepted", accepted_by_name: "Admin MediBook", accepted_by_role: "admin" })
    );

    const result = await rch.acceptRchRequest(ADMIN_ACTOR, 7);

    expect(db.doctor.findUnique).not.toHaveBeenCalled();
    expect(db.tx.rchRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: "pending" },
      data: expect.objectContaining({
        doctor_id: null,
        accepted_by_name: "Admin MediBook",
        accepted_by_role: "admin",
      }),
    });
    expect(result.status).toBe("accepted");
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid or unknown doctor chosen by a coordinator", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow());

    await expectStatus(rch.acceptRchRequest(COORDINATOR_ACTOR, 7, { doctor_id: "abc" }), 400);
    expect(db.$transaction).not.toHaveBeenCalled();

    db.doctor.findUnique.mockResolvedValue(null);
    const error = await expectStatus(rch.acceptRchRequest(COORDINATOR_ACTOR, 7, { doctor_id: 999 }), 400);
    expect(error.message).toMatch(/valid doctor/i);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("refuses to accept a request that is not pending", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted" }));

    const error = await expectStatus(rch.acceptRchRequest(COORDINATOR_ACTOR, 7), 409);

    expect(error.message).toMatch(/already been registered or completed/i);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("loses cleanly when another staff member accepts first", async () => {
    setupAccept();
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "accepted", doctor_id: 3 });

    await expectStatus(rch.acceptRchRequest(COORDINATOR_ACTOR, 7), 409);

    expect(db.tx.rchRequest.updateMany).not.toHaveBeenCalled();
    expect(db.tx.rchRecord.upsert).not.toHaveBeenCalled();
  });

  it("loses cleanly when the conditional update matches no row", async () => {
    setupAccept();
    db.tx.rchRequest.updateMany.mockResolvedValue({ count: 0 });

    const error = await expectStatus(rch.acceptRchRequest(COORDINATOR_ACTOR, 7), 409);

    expect(error.message).toMatch(/changed before/i);
    expect(db.tx.rchRecord.upsert).not.toHaveBeenCalled();
  });

  it("404s a missing request, 403s a doctor without a profile, and 403s patients", async () => {
    db.rchRequest.findUnique.mockResolvedValue(null);
    await expectStatus(rch.acceptRchRequest(COORDINATOR_ACTOR, 999), 404);

    db.rchRequest.findUnique.mockResolvedValue(requestRow());
    db.doctor.findUnique.mockResolvedValue(null);
    const doctorError = await expectStatus(rch.acceptRchRequest(DOCTOR_ACTOR, 7), 403);
    expect(doctorError.message).toMatch(/doctor profile/i);

    await expectStatus(rch.acceptRchRequest(PATIENT_ACTOR, 7), 403);
    await expectStatus(rch.acceptRchRequest(COORDINATOR_ACTOR, 0), 400);
  });
});

/* ============================ record editing ============================== */

describe("updateRchRecord — sections A–I editing, validation and auto BMI", () => {
  const YEAR = new Date().getUTCFullYear();

  function setupUpdate(req?: Record<string, unknown>) {
    const row = req ?? requestRow({ status: "accepted", record: recordRow() });
    db.rchRequest.findUnique.mockResolvedValue(row);
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "accepted" });
    db.tx.rchRecord.upsert.mockResolvedValue(recordRow());
    db.rchRequest.findUniqueOrThrow.mockResolvedValue(row);
    return row;
  }

  it("parses strings, numbers, dates, enums and booleans, and derives BMI", async () => {
    setupUpdate();

    await rch.updateRchRecord(DOCTOR_ACTOR, 7, {
      record: {
        full_name: "  Salma Juma  ",
        age: "30",
        gravida: "2",
        weight_kg: "61.5",
        height_cm: "162",
        temperature: "36.7",
        lmp: "2026-09-20",
        edd: "2027-06-27",
        trimester: "second",
        pregnancy_type: "singleton",
        danger_vaginal_bleeding: "true",
        danger_fever: "0",
        region: "",
      },
    });

    const data = {
      full_name: "Salma Juma",
      age: 30,
      gravida: 2,
      weight_kg: 61.5,
      height_cm: 162,
      bmi: 23.4,
      temperature: 36.7,
      lmp: new Date("2026-09-20T00:00:00.000Z"),
      edd: new Date("2027-06-27T00:00:00.000Z"),
      trimester: "second",
      pregnancy_type: "singleton",
      danger_vaginal_bleeding: true,
      danger_fever: false,
      region: null,
    };
    expect(db.tx.rchRecord.upsert).toHaveBeenCalledWith({
      where: { request_id: 7 },
      create: {
        request_id: 7,
        anc_number: `ANC-${YEAR}-00007`,
        ...data,
      },
      update: data,
    });
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
  });

  it("seeds the ANC 1 visit when the record is created by an update", async () => {
    setupUpdate();
    db.tx.rchRecord.findUnique.mockResolvedValue(null);

    await rch.updateRchRecord(DOCTOR_ACTOR, 7, { region: "Kigoma" });

    expect(db.tx.rchVisit.create).toHaveBeenCalledWith({
      data: {
        record_id: 31,
        visit_number: 1,
      },
    });
  });

  it("keeps an explicit BMI over the derived value", async () => {
    setupUpdate();

    await rch.updateRchRecord(DOCTOR_ACTOR, 7, { weight_kg: 70, height_cm: 170, bmi: "25.5" });

    expect(db.tx.rchRecord.upsert.mock.calls[0][0].update).toEqual({
      weight_kg: 70,
      height_cm: 170,
      bmi: 25.5,
    });
  });

  it("recomputes BMI when the caller clears it while weight and height remain", async () => {
    setupUpdate(
      requestRow({ status: "accepted", record: recordRow({ weight_kg: 61.5, height_cm: 162, bmi: 23.4 }) })
    );

    await rch.updateRchRecord(DOCTOR_ACTOR, 7, { bmi: "" });

    expect(db.tx.rchRecord.upsert.mock.calls[0][0].update).toEqual({ bmi: 23.4 });
  });

  it("clears BMI when weight is cleared", async () => {
    setupUpdate(
      requestRow({ status: "accepted", record: recordRow({ weight_kg: 61.5, height_cm: 162, bmi: 23.4 }) })
    );

    await rch.updateRchRecord(DOCTOR_ACTOR, 7, { weight_kg: "" });

    expect(db.tx.rchRecord.upsert.mock.calls[0][0].update).toEqual({ weight_kg: null, bmi: null });
  });

  it("derives BMI from the existing weight when only height is supplied", async () => {
    setupUpdate(
      requestRow({ status: "accepted", record: recordRow({ weight_kg: 70, height_cm: 150, bmi: 31.1 }) })
    );

    await rch.updateRchRecord(DOCTOR_ACTOR, 7, { height_cm: "175" });

    // 70 / 1.75² = 22.857… → 22.9
    expect(db.tx.rchRecord.upsert.mock.calls[0][0].update).toEqual({ height_cm: 175, bmi: 22.9 });
  });

  it("returns the request unchanged when nothing editable was supplied", async () => {
    const row = setupUpdate(
      requestRow({
        status: "accepted",
        record: recordRow({
          visits: [visitRow({ id: 12, visit_number: 2 }), visitRow({ id: 11, visit_number: 1 })],
        }),
      })
    );

    const result = await rch.updateRchRecord(DOCTOR_ACTOR, 7, { unrelated: "value" });

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(result.id).toBe(row.id);
    expect(result.record.visits.map((visit: any) => visit.visit_number)).toEqual([1, 2]);
  });

  it("rejects invalid numbers, dates and enums before touching the record", async () => {
    setupUpdate();

    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { age: "abc" }), 400);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { age: "150" }), 400);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { weight_kg: "0" }), 400);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { gravida: "-1" }), 400);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { edd: "2026-02-30" }), 400);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { trimester: "fourth" }), 400);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { pregnancy_type: "triplets" }), 400);

    expect(db.tx.rchRecord.upsert).not.toHaveBeenCalled();
  });

  it("refuses editing while pending or completed", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "pending", record: recordRow() }));
    const pending = await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { age: 30 }), 409);
    expect(pending.message).toMatch(/Register the patient before editing/i);
    expect(db.$transaction).not.toHaveBeenCalled();

    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "completed", record: recordRow() }));
    const completed = await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { age: 30 }), 409);
    expect(completed.message).toMatch(/read-only/i);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("loses cleanly when the request is completed mid-edit", async () => {
    setupUpdate();
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "completed" });

    const error = await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 7, { age: 30 }), 409);

    expect(error.message).toMatch(/no longer editable/i);
    expect(db.tx.rchRecord.upsert).not.toHaveBeenCalled();
  });

  it("allows only staff and requires an existing request", async () => {
    await expectStatus(rch.updateRchRecord(PATIENT_ACTOR, 7, { age: 30 }), 403);

    db.rchRequest.findUnique.mockResolvedValue(null);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 999, { age: 30 }), 404);
    await expectStatus(rch.updateRchRecord(DOCTOR_ACTOR, 0, { age: 30 }), 400);
  });
});

/* ============================== ANC visits ================================ */

describe("addRchVisit — ANC 1–6+ auto-numbering and validation", () => {
  const YEAR = new Date().getUTCFullYear();

  function setupVisit(req?: Record<string, unknown>) {
    const row = req ?? requestRow({ status: "accepted", record: recordRow() });
    db.rchRequest.findUnique.mockResolvedValue(row);
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "accepted" });
    db.tx.rchVisit.create.mockResolvedValue(visitRow());
    db.rchRequest.findUniqueOrThrow.mockResolvedValue(row);
    return row;
  }

  it("auto-numbers the next visit from the existing ANC visits", async () => {
    setupVisit(
      requestRow({
        status: "accepted",
        record: recordRow({
          visits: [visitRow({ id: 11, visit_number: 1 }), visitRow({ id: 12, visit_number: 2 })],
        }),
      })
    );

    await rch.addRchVisit(DOCTOR_ACTOR, 7, {
      visit: {
        visit_date: "2026-12-26",
        gestational_age_weeks: "18",
        weight_kg: "62.8",
        blood_pressure: " 110/68 ",
        fetal_heartbeat: "142 bpm",
        next_appointment_date: "2027-01-23",
      },
    });

    expect(db.tx.rchVisit.create).toHaveBeenCalledWith({
      data: {
        record_id: 31,
        visit_number: 3,
        visit_date: new Date("2026-12-26T00:00:00.000Z"),
        gestational_age_weeks: 18,
        weight_kg: 62.8,
        blood_pressure: "110/68",
        fetal_heartbeat: "142 bpm",
        next_appointment_date: new Date("2027-01-23T00:00:00.000Z"),
      },
    });
    expect(db.tx.rchRecord.create).not.toHaveBeenCalled();
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
  });

  it("honours an explicit visit number", async () => {
    setupVisit();

    await rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: "4", blood_pressure: "120/80" });

    expect(db.tx.rchVisit.create.mock.calls[0][0].data).toMatchObject({
      record_id: 31,
      visit_number: 4,
      blood_pressure: "120/80",
    });
  });

  it("rejects a duplicate ANC visit number", async () => {
    setupVisit(
      requestRow({
        status: "accepted",
        record: recordRow({ visits: [visitRow({ id: 11, visit_number: 2, next_appointment_date: null })] }),
      })
    );

    const error = await expectStatus(rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: 2 }), 409);

    expect(error.message).toMatch(/ANC 2 already exists/i);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects out-of-range visit numbers", async () => {
    setupVisit();

    await expectStatus(rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: 0 }), 400);
    await expectStatus(rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: "abc" }), 400);
    await expectStatus(rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: 100 }), 400);

    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("restricts a new ANC 1 visit to the next appointment date", async () => {
    setupVisit(requestRow({ status: "accepted", record: recordRow() }));

    const error = await expectStatus(
      rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, visit_date: "2026-11-28" }),
      400
    );

    expect(error.message).toMatch(/Only the next appointment date/i);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("creates the RCH4 record when accepting never produced one", async () => {
    setupVisit(requestRow({ status: "accepted", record: null }));
    db.tx.rchRecord.create.mockResolvedValue({ id: 55, request_id: 7 });
    // The record creation seeds ANC 1; adding visit number 1 folds into it.
    db.tx.rchVisit.findFirst.mockResolvedValue({ id: 11 });

    await rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, next_appointment_date: "2026-12-26" });

    expect(db.tx.rchRecord.create).toHaveBeenCalledWith({
      data: {
        request_id: 7,
        anc_number: `ANC-${YEAR}-00007`,
        full_name: "Salma Juma",
        phone: "+255777000111",
        clinic_facility: "Kivunge MCH Clinic",
      },
    });
    // The seeded ANC 1 visit is created without any visit data.
    expect(db.tx.rchVisit.create).toHaveBeenCalledWith({
      data: {
        record_id: 55,
        visit_number: 1,
      },
    });
    // The visit being added merges into the seeded ANC 1 visit.
    expect(db.tx.rchVisit.update).toHaveBeenCalledWith({
      where: { id: 11 },
      data: { next_appointment_date: new Date("2026-12-26T00:00:00.000Z") },
    });
  });

  it("refuses visits while pending or completed and for non-staff", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "pending", record: recordRow() }));
    await expectStatus(rch.addRchVisit(DOCTOR_ACTOR, 7, {}), 409);

    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "completed", record: recordRow() }));
    await expectStatus(rch.addRchVisit(DOCTOR_ACTOR, 7, {}), 409);

    await expectStatus(rch.addRchVisit(PATIENT_ACTOR, 7, {}), 403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("refuses to open a new visit while one is still open", async () => {
    setupVisit(
      requestRow({
        status: "accepted",
        record: recordRow({ visits: [visitRow({ id: 11, visit_number: 1, next_appointment_date: null })] }),
      })
    );

    const error = await expectStatus(
      rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: 2, blood_pressure: "120/80" }),
      409
    );

    expect(error.message).toMatch(/Close the open ANC visit/i);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("loses cleanly when the request stops being editable mid-add", async () => {
    setupVisit();
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "completed" });

    await expectStatus(rch.addRchVisit(DOCTOR_ACTOR, 7, {}), 409);

    expect(db.tx.rchVisit.create).not.toHaveBeenCalled();
  });
});

describe("updateRchVisit / deleteRchVisit — ANC visit editing by id or number", () => {
  function setupVisitEdit(req?: Record<string, unknown>) {
    const row = req ?? requestRow({
      status: "accepted",
      record: recordRow({
        visits: [
          visitRow({ id: 11, visit_number: 1, next_appointment_date: null }),
          visitRow({ id: 12, visit_number: 2, next_appointment_date: null }),
        ],
      }),
    });
    db.rchRequest.findUnique.mockResolvedValue(row);
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "accepted" });
    db.tx.rchVisit.update.mockResolvedValue(visitRow({ id: 12 }));
    db.tx.rchVisit.delete.mockResolvedValue(visitRow({ id: 12 }));
    db.rchRequest.findUniqueOrThrow.mockResolvedValue(row);
    return row;
  }

  it("updates a visit by visit_id with parsed values", async () => {
    setupVisitEdit();

    await rch.updateRchVisit(DOCTOR_ACTOR, 7, {
      visit_id: "12",
      visit: { blood_pressure: "118/74", weight_kg: "64", next_appointment_date: "2027-02-20" },
    });

    expect(db.tx.rchVisit.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: {
        blood_pressure: "118/74",
        weight_kg: 64,
        next_appointment_date: new Date("2027-02-20T00:00:00.000Z"),
      },
    });
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
  });

  it("falls back to visit_number and prefers visit_id when both are sent", async () => {
    setupVisitEdit();

    await rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 2, clinical_observations: "Improved" });
    expect(db.tx.rchVisit.update.mock.calls[0][0].where).toEqual({ id: 12 });

    await rch.updateRchVisit(DOCTOR_ACTOR, 7, {
      visit_id: 11,
      visit_number: 2,
      next_appointment_date: "2027-01-05",
    });
    expect(db.tx.rchVisit.update.mock.calls[1][0]).toEqual({
      where: { id: 11 },
      data: { next_appointment_date: new Date("2027-01-05T00:00:00.000Z") },
    });
  });

  it("404s a missing visit and does not fall back when visit_id misses", async () => {
    setupVisitEdit();

    await expectStatus(
      rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_id: 999, visit_number: 1, blood_pressure: "120/80" }),
      404
    );
    await expectStatus(rch.deleteRchVisit(DOCTOR_ACTOR, 7, { visit_number: 9 }), 404);

    expect(db.tx.rchVisit.update).not.toHaveBeenCalled();
    expect(db.tx.rchVisit.delete).not.toHaveBeenCalled();
  });

  it("returns the request unchanged when an update carries no editable fields", async () => {
    setupVisitEdit();

    const result = await rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, unrelated: "x" });

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(result.record.visits.map((visit: any) => visit.visit_number)).toEqual([1, 2]);
  });

  it("deletes a visit by visit_id and by visit_number", async () => {
    setupVisitEdit();

    await rch.deleteRchVisit(DOCTOR_ACTOR, 7, { visit_id: 12 });
    expect(db.tx.rchVisit.delete).toHaveBeenCalledWith({ where: { id: 12 } });

    await rch.deleteRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1 });
    expect(db.tx.rchVisit.delete.mock.calls[1][0]).toEqual({ where: { id: 11 } });
  });

  it("restricts ANC 1 to the next appointment date", async () => {
    setupVisitEdit();

    const error = await expectStatus(
      rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, blood_pressure: "120/80" }),
      400
    );
    expect(error.message).toMatch(/Only the next appointment date/i);
    expect(db.$transaction).not.toHaveBeenCalled();

    await rch.updateRchVisit(DOCTOR_ACTOR, 7, {
      visit_number: 1,
      next_appointment_date: "2027-01-05",
    });
    expect(db.tx.rchVisit.update).toHaveBeenCalledWith({
      where: { id: 11 },
      data: { next_appointment_date: new Date("2027-01-05T00:00:00.000Z") },
    });
  });

  it("locks ANC 1 once its next appointment date is saved", async () => {
    const closedRow = requestRow({
      status: "accepted",
      record: recordRow({
        visits: [
          visitRow({ id: 11, visit_number: 1, next_appointment_date: new Date("2027-01-05T00:00:00.000Z") }),
          visitRow({ id: 12, visit_number: 2 }),
        ],
      }),
    });
    db.rchRequest.findUnique.mockResolvedValue(closedRow);

    const updated = await expectStatus(
      rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, next_appointment_date: "2027-02-05" }),
      409
    );
    expect(updated.message).toMatch(/closed/i);
    const deleted = await expectStatus(rch.deleteRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1 }), 409);
    expect(deleted.message).toMatch(/cannot be deleted/i);
    const added = await expectStatus(
      rch.addRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, next_appointment_date: "2027-02-05" }),
      409
    );
    expect(added.message).toMatch(/ANC 1 is closed/i);

    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("restricts the record's first visit to the next appointment date whatever its number", async () => {
    setupVisitEdit(
      requestRow({
        status: "accepted",
        record: recordRow({
          visits: [visitRow({ id: 12, visit_number: 2, next_appointment_date: null })],
        }),
      })
    );

    const error = await expectStatus(
      rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 2, blood_pressure: "120/80" }),
      400
    );
    expect(error.message).toMatch(/Only the next appointment date/i);
    expect(db.$transaction).not.toHaveBeenCalled();

    await rch.updateRchVisit(DOCTOR_ACTOR, 7, {
      visit_number: 2,
      next_appointment_date: "2027-01-05",
    });
    expect(db.tx.rchVisit.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: { next_appointment_date: new Date("2027-01-05T00:00:00.000Z") },
    });
  });

  it("locks any visit once its next appointment date is saved", async () => {
    const closedRow = requestRow({
      status: "accepted",
      record: recordRow({
        visits: [
          visitRow({ id: 11, visit_number: 1, next_appointment_date: new Date("2027-01-05T00:00:00.000Z") }),
          visitRow({ id: 12, visit_number: 2, next_appointment_date: new Date("2027-02-05T00:00:00.000Z") }),
        ],
      }),
    });
    db.rchRequest.findUnique.mockResolvedValue(closedRow);

    const updated = await expectStatus(
      rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 2, blood_pressure: "120/80" }),
      409
    );
    expect(updated.message).toMatch(/closed/i);
    const deleted = await expectStatus(rch.deleteRchVisit(DOCTOR_ACTOR, 7, { visit_number: 2 }), 409);
    expect(deleted.message).toMatch(/cannot be deleted/i);

    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("reopens a closed visit for editing when reopen is requested", async () => {
    const row = requestRow({
      status: "accepted",
      record: recordRow({
        visits: [
          visitRow({ id: 12, visit_number: 2, next_appointment_date: new Date("2027-02-05T00:00:00.000Z") }),
        ],
      }),
    });
    db.rchRequest.findUnique.mockResolvedValue(row);
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "accepted" });
    db.tx.rchVisit.update.mockResolvedValue(visitRow({ id: 12 }));
    db.rchRequest.findUniqueOrThrow.mockResolvedValue(row);

    await rch.updateRchVisit(DOCTOR_ACTOR, 7, {
      visit_number: 2,
      reopen: true,
      blood_pressure: "118/74",
      next_appointment_date: "2027-02-05",
    });

    expect(db.tx.rchVisit.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: {
        blood_pressure: "118/74",
        next_appointment_date: new Date("2027-02-05T00:00:00.000Z"),
      },
    });
  });

  it("clears a closed visit's next appointment date when reopening with a null date", async () => {
    const row = requestRow({
      status: "accepted",
      record: recordRow({
        visits: [
          visitRow({ id: 12, visit_number: 2, next_appointment_date: new Date("2027-02-05T00:00:00.000Z") }),
        ],
      }),
    });
    db.rchRequest.findUnique.mockResolvedValue(row);
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "accepted" });
    db.tx.rchVisit.update.mockResolvedValue(visitRow({ id: 12 }));
    db.rchRequest.findUniqueOrThrow.mockResolvedValue(row);

    await rch.updateRchVisit(DOCTOR_ACTOR, 7, {
      visit_number: 2,
      reopen: true,
      next_appointment_date: null,
    });

    expect(db.tx.rchVisit.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: {
        next_appointment_date: null,
      },
    });
  });

  it("refuses visit edits while pending or completed and loses cleanly on a race", async () => {
    db.rchRequest.findUnique.mockResolvedValue(
      requestRow({
        status: "pending",
        record: recordRow({ visits: [visitRow({ next_appointment_date: null })] }),
      })
    );
    await expectStatus(
      rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, next_appointment_date: "2027-01-05" }),
      409
    );
    await expectStatus(rch.deleteRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1 }), 409);

    setupVisitEdit();
    db.tx.rchRequest.findUnique.mockResolvedValue({ status: "completed" });
    await expectStatus(
      rch.updateRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1, next_appointment_date: "2027-01-05" }),
      409
    );
    await expectStatus(rch.deleteRchVisit(DOCTOR_ACTOR, 7, { visit_number: 1 }), 409);

    expect(db.tx.rchVisit.update).not.toHaveBeenCalled();
    expect(db.tx.rchVisit.delete).not.toHaveBeenCalled();
  });
});

/* ========================= complete and delete ============================ */

describe("completeRchRequest / deleteRchRequest — closing the case", () => {
  it("completes an accepted request, notifies the patient and broadcasts", async () => {
    const completedAt = new Date("2026-12-10T09:00:00.000Z");
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted", record: recordRow() }));
    db.rchRequest.updateMany.mockResolvedValue({ count: 1 });
    db.rchRequest.findUniqueOrThrow.mockResolvedValue(
      requestRow({ status: "completed", completed_at: completedAt, record: recordRow() })
    );

    const result = await rch.completeRchRequest(COORDINATOR_ACTOR, 7);

    expect(db.rchRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: "accepted" },
      data: { status: "completed", completed_at: expect.any(Date) },
    });
    expect(result.status).toBe("completed");
    expect(result.completed_at).toEqual(completedAt);
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
    expect(notify).toHaveBeenCalledWith(
      7,
      "appointment_confirmed",
      expect.stringMatching(/completed/i),
      null,
      "MCH Clinic record completed"
    );
  });

  it("still completes when the completion notification fails", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted", record: recordRow() }));
    db.rchRequest.updateMany.mockResolvedValue({ count: 1 });
    db.rchRequest.findUniqueOrThrow.mockResolvedValue(requestRow({ status: "completed", record: recordRow() }));
    notify.mockRejectedValueOnce(new Error("push down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const result = await rch.completeRchRequest(ADMIN_ACTOR, 7);
      expect(result.status).toBe("completed");
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("refuses to complete a pending or already completed request", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "pending", record: recordRow() }));
    const pending = await expectStatus(rch.completeRchRequest(DOCTOR_ACTOR, 7), 409);
    expect(pending.message).toMatch(/before completing/i);

    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "completed", record: recordRow() }));
    const done = await expectStatus(rch.completeRchRequest(DOCTOR_ACTOR, 7), 409);
    expect(done.message).toMatch(/already completed/i);

    expect(db.rchRequest.updateMany).not.toHaveBeenCalled();
  });

  it("loses cleanly when another staff member completes first", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted", record: recordRow() }));
    db.rchRequest.updateMany.mockResolvedValue({ count: 0 });

    const error = await expectStatus(rch.completeRchRequest(DOCTOR_ACTOR, 7), 409);

    expect(error.message).toMatch(/changed before/i);
    expect(notify).not.toHaveBeenCalled();
  });

  it("refuses patients and unknown roles", async () => {
    await expectStatus(rch.completeRchRequest(PATIENT_ACTOR, 7), 403);
    await expectStatus(rch.completeRchRequest(UNKNOWN_ACTOR, 7), 403);
    expect(db.rchRequest.findUnique).not.toHaveBeenCalled();
  });

  it("lets doctors, coordinators and administrators delete a record", async () => {
    db.rchRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted", record: recordRow() }));
    db.rchRequest.delete.mockResolvedValue(requestRow());

    for (const staff of [DOCTOR_ACTOR, COORDINATOR_ACTOR, ADMIN_ACTOR]) {
      const result = await rch.deleteRchRequest(staff, 7);
      expect(result).toEqual({ id: 7 });
    }
    expect(db.rchRequest.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(broadcastPlatformDataUpdated).toHaveBeenCalledWith("rch");
  });

  it("blocks patients from deleting and 404s missing records", async () => {
    await expectStatus(rch.deleteRchRequest(PATIENT_ACTOR, 7), 403);
    await expectStatus(rch.deleteRchRequest(UNKNOWN_ACTOR, 7), 403);
    expect(db.rchRequest.delete).not.toHaveBeenCalled();

    db.rchRequest.findUnique.mockResolvedValue(null);
    await expectStatus(rch.deleteRchRequest(ADMIN_ACTOR, 999), 404);
    await expectStatus(rch.deleteRchRequest(ADMIN_ACTOR, 0), 400);
  });
});

/* ============================ RCH4 report data =========================== */

function reportRow(overrides: Record<string, unknown> = {}) {
  const visit1 = visitRow({ id: 11, visit_number: 1 });
  const visit6 = visitRow({
    id: 16,
    visit_number: 6,
    visit_date: new Date("2027-03-20T00:00:00.000Z"),
    gestational_age_weeks: 30,
    weight_kg: 66.2,
    blood_pressure: "118/74",
    fundal_height: "30 cm",
    fetal_heartbeat: "140 bpm",
    lab_results: "Hb 11.2",
    medication_given: "Ferrous sulphate, folic acid",
    clinical_observations: "Growth on track",
    healthcare_worker_name: "Nurse Fatma Said",
    healthcare_worker_signature: "F. Said",
    next_appointment_date: new Date("2027-04-17T00:00:00.000Z"),
  });
  return requestRow({
    status: "accepted",
    doctor_id: 3,
    doctor: DOCTOR_ROW,
    accepted_by_name: "Dr. Amina Hassan",
    accepted_by_role: "doctor",
    accepted_at: new Date("2026-11-28T06:12:00.000Z"),
    record: recordRow({ visits: [visit6, visit1] }),
    ...overrides,
  });
}

describe("collectRchReport — authorization and auto-filled RCH4 card", () => {
  it("404s a missing request", async () => {
    db.rchRequest.findUnique.mockResolvedValue(null);
    await expectStatus(collectRchReport(PATIENT_ACTOR, 999), 404);
  });

  it("lets a patient print only her own card and only after acceptance", async () => {
    db.rchRequest.findUnique.mockResolvedValue(reportRow({ status: "pending" }));
    const pending = await expectStatus(collectRchReport(PATIENT_ACTOR, 7), 409);
    expect(pending.message).toMatch(/after your MCH Clinic registration/);

    db.rchRequest.findUnique.mockResolvedValue(reportRow());
    const other = await expectStatus(collectRchReport(OTHER_PATIENT_ACTOR, 7), 403);
    expect(other.message).toMatch(/your own RCH4 card/);

    const accepted = await collectRchReport(PATIENT_ACTOR, 7);
    expect(accepted.preparedFor).toBe("Salma Juma");

    db.rchRequest.findUnique.mockResolvedValue(
      reportRow({ status: "completed", completed_at: new Date("2026-12-10T09:00:00.000Z") })
    );
    const completed = await collectRchReport(PATIENT_ACTOR, 7);
    expect(completed.request.status).toBe("completed");
    expect(completed.request.completedAt).toBe("10 December 2026, 12:00 PM");
    expect(completed.preparedFor).toBe("Salma Juma");
  });

  it("blocks staff while pending and allows every staff role once accepted", async () => {
    db.rchRequest.findUnique.mockResolvedValue(reportRow({ status: "pending" }));
    for (const staff of [DOCTOR_ACTOR, COORDINATOR_ACTOR, ADMIN_ACTOR]) {
      const error = await expectStatus(collectRchReport(staff, 7), 409);
      expect(error.message).toMatch(/Complete the patient's registration/);
    }

    db.rchRequest.findUnique.mockResolvedValue(reportRow());
    for (const staff of [DOCTOR_ACTOR, COORDINATOR_ACTOR, ADMIN_ACTOR]) {
      const data = await collectRchReport(staff, 7);
      expect(data.preparedFor).toBe("MCH Clinic — Zanzibar");
    }
  });

  it("refuses unknown roles", async () => {
    db.rchRequest.findUnique.mockResolvedValue(reportRow());
    await expectStatus(collectRchReport(UNKNOWN_ACTOR, 7), 403);
  });

  it("auto-fills every RCH4 section and sorts ANC visits", async () => {
    db.rchRequest.findUnique.mockResolvedValue(reportRow());

    const data = await collectRchReport(PATIENT_ACTOR, 7);

    expect(data.request).toEqual({
      id: 7,
      reference: "RCH-00007",
      status: "accepted",
      statusLabel: "Accepted",
      preferredClinic: "Kivunge MCH Clinic",
      preferredDate: "1 December 2026",
      phone: "+255777000111",
      notes: "First pregnancy, referred from Unguja Ukuu health post.",
      acceptedBy: "Dr. Amina Hassan",
      acceptedByRole: "Doctor",
      acceptedAt: "28 November 2026, 09:12 AM",
      completedAt: "",
      requestedOn: "27 November 2026, 04:40 PM",
      doctorName: "Dr. Amina Hassan",
    });

    expect(data.patient).toMatchObject({
      reference: "salma",
      name: "Salma Juma",
      dateOfBirth: "11 April 1996",
      gender: "Female",
      bloodGroup: "O+",
      phone: "+255777000111",
      email: "salma@example.com",
      emergencyContact: "Amina Juma · +255777000222",
      registeredOn: "14 November 2025",
      allergies: "Not provided",
      medicalHistory: "Not provided",
    });
    expect(data.patient.age).toBe(ageFrom(new Date("1996-04-11T00:00:00.000Z")));

    expect(data.doctor).toMatchObject({
      reference: "amina",
      name: "Dr. Amina Hassan",
      specialties: "Not provided",
      qualifications: "Not provided",
      experience: "Not provided",
      hospital: "Not provided",
      phone: "Not provided",
      email: "amina@example.com",
      joinedOn: "Not provided",
    });

    expect(data.card).toEqual({
      a: {
        ancNumber: "ANC-2026-00007",
        fullName: "Salma Juma",
        dateOfBirth: "1996-04-11",
        age: "30",
        phone: "+255777000111",
        region: "Kaskazini Unguja",
        district: "Kaskazini A",
        ward: "Kivunge",
        village: "Kivunge Mjini",
        residentialAddress: "Kivunge Mjini, Kaskazini A",
        education: "Secondary",
        occupation: "Farmer",
        maritalStatus: "Married",
        partnerName: "Juma Ali",
        partnerPhone: "+255777000222",
        clinicFacility: "Kivunge MCH Clinic",
      },
      b: {
        gravida: "2",
        para: "1",
        abortions: "0",
        livingChildren: "1",
        stillbirthHistory: "None",
        previousCSection: "No",
        previousComplications: "None",
        lastDeliveryDate: "2023-06-18",
        lmp: "2026-09-20",
        edd: "2027-06-27",
      },
      c: {
        pregnancyConfirmation: "Positive urine hCG",
        gestationalAgeWeeks: "14",
        trimester: "Second",
        edd: "2027-06-27",
        pregnancyType: "Singleton",
        ultrasound: "Single live intrauterine fetus, GA 14w2d",
        fetalHeartbeat: "Present (148 bpm)",
        fetalMovement: "Not yet felt",
        fundalHeight: "14 cm",
      },
      d: {
        bloodPressure: "112/70",
        weightKg: "61.5",
        heightCm: "162",
        bmi: "23.4",
        temperature: "36.7",
        pulse: "82",
        muac: "24.5",
        generalFindings: "Healthy, no oedema, no pallor",
        haemoglobin: "11.8",
        urineExam: "Protein negative, glucose negative",
        oedema: "None",
        abdominalExam: "Soft, non-tender",
      },
      e: {
        hiv: "Negative (tested 28 Nov 2026)",
        hivStatus: "Result recorded",
        syphilis: "Negative",
        syphilisStatus: "Result recorded",
        hepatitisB: "Negative",
        hepatitisBStatus: "Result recorded",
        bloodGroup: "O",
        bloodGroupStatus: "Result recorded",
        rhesusFactor: "Positive",
        haemoglobin: "11.8",
        haemoglobinStatus: "Result recorded",
        malariaRdt: "Negative",
        malariaStatus: "Result recorded",
        urinalysis: "Normal",
        urineStatus: "Result recorded",
        bloodGlucose: "4.6",
        bloodGlucoseStatus: "Result recorded",
        ultrasound: "Single live fetus, GA 14w2d",
      },
      f: {
        ironSupplements: "Ferrous sulphate 200 mg daily",
        folicAcid: "5 mg daily",
        iptpSp: "SP 3 tablets at 16 weeks",
        ttVaccination: "TT1 given 28 Nov 2026",
        llin: "One ITN issued",
        calcium: "Calcium 1 g daily",
        otherMedication: "Mebendazole 500 mg single dose",
      },
      h: {
        edd: "2027-06-27",
        preferredDeliveryFacility: "Kivunge MCH Clinic",
        plannedTransport: "Neighbour's car",
        emergencyContact: "Juma Ali · +255777000222",
        accompanyingPerson: "Mother-in-law",
        essentialDeliverySupplies: "Kitenge, baby clothes, pads",
        referralFacility: "Mnazi Mmoja Hospital",
      },
      i: {
        vaginalBleeding: false,
        headacheVision: true,
        convulsions: false,
        abdominalPain: false,
        fever: false,
        breathing: false,
        fetalMovement: true,
        fluidLeak: false,
        notes: "Counselled on nutrition and danger signs.",
      },
      j: {
        assessment: "Normal pregnancy, second trimester",
        advice: "Balanced diet and danger signs",
        referralRequired: "No",
        referralDetails: "",
        nextAncDate: "2026-12-26",
      },
      k: {
        workerName: "Nurse Fatma Said",
        registrationNumber: "ZN-12345",
        clinicalNotes: "Healthy mother, no complications.",
      },
    });

    expect(data.visits.map((visit) => visit.label)).toEqual(["ANC 1", "ANC 6+"]);
    expect(data.totals).toEqual({ visits: 2 });
    expect(data.visits[0]).toEqual({
      id: 11,
      number: 1,
      label: "ANC 1",
      visitDate: "2026-11-28",
      gestationalAgeWeeks: "14",
      weightKg: "61.5",
      bloodPressure: "112/70",
      fundalHeight: "14 cm",
      fetalHeartbeat: "148 bpm",
      labResults: "Hb 11.8",
      medicationGiven: "Ferrous sulphate",
      clinicalObservations: "Well",
      healthcareWorkerName: "Nurse Fatma Said",
      healthcareWorkerSignature: "F. Said",
      nextAppointmentDate: "2026-12-26",
    });
    expect(data.visits[1]).toMatchObject({
      id: 16,
      number: 6,
      label: "ANC 6+",
      visitDate: "2027-03-20",
      gestationalAgeWeeks: "30",
      weightKg: "66.2",
      bloodPressure: "118/74",
      nextAppointmentDate: "2027-04-17",
    });
    expect(data.preparedFor).toBe("Salma Juma");
    expect(data.preparedBy).toBe("Dr. Amina Hassan");
  });

  it("falls back to the patient profile and preferred clinic when no record exists", async () => {
    db.rchRequest.findUnique.mockResolvedValue(
      requestRow({
        status: "accepted",
        record: null,
        doctor_id: null,
        doctor: null,
        accepted_by_name: null,
        accepted_by_role: null,
        accepted_at: null,
        completed_at: null,
        preferred_date: null,
        notes: null,
      })
    );

    const data = await collectRchReport(DOCTOR_ACTOR, 7);

    expect(data.card.a).toMatchObject({
      ancNumber: "",
      fullName: "Salma Juma",
      dateOfBirth: "1996-04-11",
      phone: "+255777000111",
      clinicFacility: "Kivunge MCH Clinic",
    });
    expect(data.card.a.age).toBe(ageFrom(new Date("1996-04-11T00:00:00.000Z")).replace(" years", ""));
    expect(data.card.e.bloodGroup).toBe("O+");
    expect(data.card.b.edd).toBe("");
    expect(data.card.c.edd).toBe("");
    expect(data.card.h.edd).toBe("");
    expect(data.card.i.vaginalBleeding).toBe(false);
    expect(data.visits).toEqual([]);
    expect(data.totals).toEqual({ visits: 0 });
    expect(data.doctor).toBeNull();
    expect(data.request).toMatchObject({
      preferredDate: "",
      acceptedBy: "",
      acceptedByRole: "",
      acceptedAt: "",
      completedAt: "",
      doctorName: "",
      notes: "",
    });
    expect(data.preparedBy).toBe("MediBook Zanzibar MCH Clinic");
  });

  it("falls back to the assigned doctor as the accepter when accepted_by_name is empty", async () => {
    db.rchRequest.findUnique.mockResolvedValue(
      requestRow({
        status: "accepted",
        doctor_id: 3,
        doctor: DOCTOR_ROW,
        accepted_by_name: null,
        accepted_by_role: null,
        accepted_at: null,
        record: null,
      })
    );

    const data = await collectRchReport(COORDINATOR_ACTOR, 7);

    expect(data.request.acceptedBy).toBe("Dr. Amina Hassan");
    expect(data.request.acceptedByRole).toBe("");
    expect(data.request.doctorName).toBe("Dr. Amina Hassan");
    expect(data.preparedBy).toBe("Dr. Amina Hassan");
    expect(data.doctor?.name).toBe("Dr. Amina Hassan");
  });
});

/* ============================ RCH4 card PDF =============================== */

const PDF_GENERATED_AT = new Date("2026-12-01T08:00:00.000Z");

function pdfVisit(number: number): RchCardVisit {
  const month = String(Math.min(12, Math.ceil(number / 2))).padStart(2, "0");
  const day = String(Math.min(28, number + 1)).padStart(2, "0");
  return {
    id: 100 + number,
    number,
    label: number >= 6 ? "ANC 6+" : `ANC ${number}`,
    visitDate: `2027-${month}-${day}`,
    gestationalAgeWeeks: String(12 + number * 2),
    weightKg: (60 + number * 0.5).toFixed(1),
    bloodPressure: `${110 + number}/70`,
    fundalHeight: `${12 + number * 2} cm`,
    fetalHeartbeat: `${140 + number} bpm`,
    labResults: `Hb 11.${number}`,
    medicationGiven: "Ferrous sulphate",
    clinicalObservations: `Visit ${number} stable`,
    healthcareWorkerName: "Nurse Fatma Said",
    healthcareWorkerSignature: "F. Said",
    nextAppointmentDate: "2027-06-27",
  };
}

function pdfFixture(visitCount: number): RchReportData {
  return {
    request: {
      id: 7,
      reference: "RCH-00007",
      status: "accepted",
      statusLabel: "Accepted",
      preferredClinic: "Kivunge MCH Clinic",
      preferredDate: "1 December 2026",
      phone: "+255777000111",
      notes: "First pregnancy, referred from Unguja Ukuu health post.",
      acceptedBy: "Dr. Amina Hassan",
      acceptedByRole: "Doctor",
      acceptedAt: "28 November 2026, 09:12 AM",
      completedAt: "",
      requestedOn: "27 November 2026, 04:40 PM",
      doctorName: "Dr. Amina Hassan",
    },
    patient: {
      reference: "salma",
      name: "Salma Juma",
      dateOfBirth: "11 April 1996",
      age: "30 years",
      gender: "Female",
      bloodGroup: "O+",
      phone: "+255777000111",
      email: "salma@example.com",
      emergencyContact: "Amina Juma · +255777000222",
      registeredOn: "14 November 2025",
      allergies: "Not provided",
      medicalHistory: "Not provided",
    },
    doctor: null,
    card: {
      a: {
        ancNumber: "ANC-2026-00007",
        fullName: "Salma Juma",
        dateOfBirth: "1996-04-11",
        age: "30",
        phone: "+255777000111",
        region: "Kaskazini Unguja",
        district: "Kaskazini A",
        ward: "Kivunge",
        village: "Kivunge Mjini",
        residentialAddress: "Kivunge Mjini, Kaskazini A",
        education: "Secondary",
        occupation: "Farmer",
        maritalStatus: "Married",
        partnerName: "Juma Ali",
        partnerPhone: "+255777000222",
        clinicFacility: "Kivunge MCH Clinic",
      },
      b: {
        gravida: "2",
        para: "1",
        abortions: "0",
        livingChildren: "1",
        stillbirthHistory: "None",
        previousCSection: "No",
        previousComplications: "None",
        lastDeliveryDate: "2023-06-18",
        lmp: "2026-09-20",
        edd: "2027-06-27",
      },
      c: {
        pregnancyConfirmation: "Positive urine hCG",
        gestationalAgeWeeks: "14",
        trimester: "Second",
        edd: "2027-06-27",
        pregnancyType: "Singleton",
        ultrasound: "Single live intrauterine fetus, GA 14w2d",
        fetalHeartbeat: "Present (148 bpm)",
        fetalMovement: "Not yet felt",
        fundalHeight: "14 cm",
      },
      d: {
        bloodPressure: "112/70",
        weightKg: "61.5",
        heightCm: "162",
        bmi: "23.4",
        temperature: "36.7",
        pulse: "82",
        muac: "24.5",
        generalFindings: "Healthy, no oedema, no pallor",
        haemoglobin: "11.8",
        urineExam: "Protein negative, glucose negative",
        oedema: "None",
        abdominalExam: "Soft, non-tender, fundal height corresponds to dates",
      },
      e: {
        hiv: "Negative (tested 28 Nov 2026)",
        hivStatus: "Result recorded",
        syphilis: "Negative",
        syphilisStatus: "Result recorded",
        hepatitisB: "Negative",
        hepatitisBStatus: "Result recorded",
        bloodGroup: "O",
        bloodGroupStatus: "Result recorded",
        rhesusFactor: "Positive",
        haemoglobin: "11.8",
        haemoglobinStatus: "Result recorded",
        malariaRdt: "Negative",
        malariaStatus: "Result recorded",
        urinalysis: "Normal",
        urineStatus: "Result recorded",
        bloodGlucose: "4.6",
        bloodGlucoseStatus: "Result recorded",
        ultrasound: "Single live fetus, GA 14w2d, normal anatomy so far",
      },
      f: {
        ironSupplements: "Ferrous sulphate 200 mg daily",
        folicAcid: "5 mg daily",
        iptpSp: "SP 3 tablets at 16 weeks",
        ttVaccination: "TT1 given 28 Nov 2026",
        llin: "One ITN issued",
        calcium: "Calcium 1 g daily",
        otherMedication: "Mebendazole 500 mg single dose",
      },
      h: {
        edd: "2027-06-27",
        preferredDeliveryFacility: "Kivunge MCH Clinic",
        plannedTransport: "Neighbour's car — 0777 000 333",
        emergencyContact: "Juma Ali · +255777000222",
        accompanyingPerson: "Mother-in-law (Mariam Ali)",
        essentialDeliverySupplies: "Kitenge, baby clothes, pads, towel, drinking water",
        referralFacility: "Mnazi Mmoja Hospital",
      },
      i: {
        vaginalBleeding: false,
        headacheVision: true,
        convulsions: false,
        abdominalPain: false,
        fever: false,
        breathing: false,
        fetalMovement: true,
        fluidLeak: false,
        notes: "Counselled on nutrition and danger signs.",
      },
      j: {
        assessment: "Normal pregnancy, second trimester",
        advice: "Balanced diet and danger signs",
        referralRequired: "No",
        referralDetails: "",
        nextAncDate: "2026-12-26",
      },
      k: {
        workerName: "Nurse Fatma Said",
        registrationNumber: "ZN-12345",
        clinicalNotes: "Healthy mother, no complications.",
      },
    },
    visits: Array.from({ length: visitCount }, (_, index) => pdfVisit(index + 1)),
    totals: { visits: visitCount },
    preparedFor: "Salma Juma",
    preparedBy: "Dr. Amina Hassan",
  };
}

async function extractPdf(buffer: Buffer): Promise<{ text: string; pages: number }> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return { text: result.text.replace(/\s+/g, " "), pages: result.pages.length };
  } finally {
    await parser.destroy();
  }
}

function compactPdf(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function pdfContains(copy: string, needle: string): boolean {
  return compactPdf(copy).includes(compactPdf(needle));
}

function expectPdfText(copy: string, needles: string[]): void {
  for (const needle of needles) {
    expect(pdfContains(copy, needle), `RCH4 card text is missing "${needle}"`).toBe(true);
  }
}

describe("renderRch4Card — Zanzibar Ministry of Health RCH4 PDF", () => {
  it("prints the official masthead, sections A–K and auto-filled record values", async () => {
    const { text: copy, pages } = await extractPdf(await renderRch4Card(pdfFixture(2), PDF_GENERATED_AT));

    expect(pages).toBe(3);
    expectPdfText(copy, [
      RCH4_CARD_TITLE,
      "JAMHURI YA MUUNGANO WA TANZANIA",
      "SERIKALI YA MAPINDUZI YA ZANZIBAR",
      "WIZARA YA AFYA NA USTAWI WA JAMII — ZANZIBAR",
      "Toleo 2015",
      "KADI HAIUZWI",
      "RCH 4",
      "Kliniki / Clinic: Kivunge MCH Clinic",
      "ANC No: ANC-2026-00007",
      "RCH-00007",
      // Section A–I headings.
      "TAARIFA BINAFSI ZA MAMA",
      "HABARI KUHUSU UZAZI ULIOTANGULIA",
      "MIMBA YA SASA",
      "UCHUNGU WA MWILI",
      "VIPIMO VYA MAABARA NA UCHUNGUZI",
      "DAWA NA HUDUMA ZA KINGA",
      "MAHUDHURIO YA KLINIKI YA WAJA WAZITO (ANC 1–6+)",
      "MAANDALIZI YA KUJIFUNGUA NA MPANGO WA KUJIFUNGUA",
      "ELIMU YA AFYA NA DALILI ZA HATARI",
      // Section A–F auto-filled values.
      "ANC-2026-00007",
      "Salma Juma",
      "Kaskazini Unguja",
      "Kivunge MCH Clinic",
      "Positive urine hCG",
      "Second",
      "Singleton",
      "2027-06-27",
      "112/70",
      "61.5",
      "23.4",
      "36.7",
      "11.8",
      "Protein negative, glucose negative",
      "Negative (tested 28 Nov 2026)",
      "Ferrous sulphate 200 mg daily",
      "SP 3 tablets at 16 weeks",
      "One ITN issued",
      "Mebendazole 500 mg single dose",
      // Section D/G/H values and section I danger signs.
      "Soft, non-tender, fundal height corresponds to dates",
      "Mnazi Mmoja Hospital",
      "Kutoka damu ukeni",
      "Vaginal bleeding",
      "Kichwa kuuma sana / kuona vibaya",
      "Mtoto kuchangamka kidogo au kutokuchangamka",
      "Maji kuvuja kabla ya uchungu",
      "Counselled on nutrition and danger signs.",
      // Registration extras and laboratory tracking statuses.
      "Kivunge Mjini, Kaskazini A",
      "82",
      "24.5",
      "Healthy, no oedema, no pallor",
      "Result recorded",
      // Sections J (plan) and K (healthcare worker confirmation).
      "TATHMINI YA KLINIKI NA MPANGO",
      "Normal pregnancy, second trimester",
      "Balanced diet and danger signs",
      "2026-12-26",
      "UTHIBITISHO WA MHUDUMU WA AFYA",
      "ZN-12345",
      "Healthy mother, no complications.",
      // First ANC visit values and grid labels.
      "KIPIMO / PARAMETER",
      "111/70",
      "141 bpm",
      "Nurse Fatma Said",
      "F. Said",
      "Wazi / Blank",
    ]);
  });

  it("fits ANC 1–6 on the main grid without a continuation page", async () => {
    const { text: copy, pages } = await extractPdf(await renderRch4Card(pdfFixture(6), PDF_GENERATED_AT));

    expect(pages).toBe(3);
    expectPdfText(copy, ["ANC 1", "ANC 2", "ANC 3", "ANC 4", "ANC 5", "ANC 6+", "IMEJAZWA / FILLED"]);
    expect(pdfContains(copy, "FACILITY STAMP")).toBe(false);
    expect(copy.match(/Page \d+ of \d+/g) ?? []).toEqual(["Page 1 of 3", "Page 2 of 3", "Page 3 of 3"]);
  });

  it("adds a continuation page with stamp, signature and notes for ANC visit 7+", async () => {
    const { text: copy, pages } = await extractPdf(await renderRch4Card(pdfFixture(7), PDF_GENERATED_AT));

    expect(pages).toBe(4);
    expectPdfText(copy, [
      "ANC 6+ (7)",
      "MAHUDHURIO YA KLINIKI (ENDELEA 1) — ANC 6+",
      "MUHURI WA KLINIKI / FACILITY STAMP",
      "SAINI NA CHEO CHA MHUDUMU / PROVIDER SIGNATURE & DESIGNATION",
      "First pregnancy, referred from Unguja Ukuu health post.",
    ]);
    expect(copy.match(/Page \d+ of \d+/g) ?? []).toEqual([
      "Page 1 of 4",
      "Page 2 of 4",
      "Page 3 of 4",
      "Page 4 of 4",
    ]);
  });

  it("leaves all six ANC columns blank when no visits have been recorded", async () => {
    const { text: copy, pages } = await extractPdf(await renderRch4Card(pdfFixture(0), PDF_GENERATED_AT));

    expect(pages).toBe(3);
    expectPdfText(copy, ["ANC 1", "ANC 6+", "Wazi / Blank", "Ukurasa / Page 2 of 3"]);
    expect(pdfContains(copy, "FACILITY STAMP")).toBe(false);
    expect(copy.match(/Wazi \/ Blank/g) ?? []).toHaveLength(6);
  });
});
