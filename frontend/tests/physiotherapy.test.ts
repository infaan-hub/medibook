/**
 * Physiotherapy Clinic (children) service.
 *
 * Covers patient-account reuse at registration, role access, acceptance and
 * completion, the child record update and the plan/session sub-records.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as physiotherapy from "@/services/physiotherapy.service";

const db = vi.hoisted(() => {
  const fn = () => vi.fn();
  const models = () => ({
    physiotherapyRequest: {
      findUnique: fn(),
      findUniqueOrThrow: fn(),
      findMany: fn(),
      create: fn(),
      updateMany: fn(),
      delete: fn(),
    },
    physiotherapyChild: { create: fn(), update: fn(), findUnique: fn() },
    physiotherapyPlan: { create: fn(), update: fn(), findUnique: fn(), delete: fn() },
    physiotherapySession: { create: fn(), update: fn(), findUnique: fn(), delete: fn() },
    physiotherapyProgress: { create: fn(), update: fn(), findUnique: fn(), delete: fn() },
    physiotherapyEquipment: { create: fn(), update: fn(), findUnique: fn(), delete: fn() },
    physiotherapyAppointment: { create: fn(), update: fn(), findUnique: fn(), delete: fn() },
  });
  return {
    $transaction: fn(),
    user: { findUnique: fn() },
    doctor: { findUnique: fn() },
    ...models(),
    tx: { ...models() },
  };
});

const notify = vi.hoisted(() => vi.fn());
const broadcastPlatformDataUpdated = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/notify", () => ({ notify, broadcastPlatformDataUpdated }));

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(async (cb: (tx: typeof db.tx) => unknown) => cb(db.tx));
  notify.mockResolvedValue({ id: 1 });
  db.physiotherapyRequest.findUnique.mockResolvedValue(null);
  db.physiotherapyRequest.findMany.mockResolvedValue([]);
});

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
const DOCTOR_ACTOR = actor(3, "doctor", "Amina", "Hassan");

const T0 = new Date("2026-12-23T09:00:00.000Z");

function childRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    request_id: 9,
    patient_ref: "H-0007",
    full_name: "Baby Juma",
    plans: [],
    sessions: [],
    progress: [],
    equipment: [],
    appointments: [],
    ...overrides,
  };
}

function requestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 9,
    patient_id: 7,
    patient: { id: 7, first_name: "Salma", last_name: "Juma" },
    doctor_id: null,
    doctor: null,
    preferred_clinic: null,
    preferred_date: null,
    phone: null,
    notes: null,
    status: "accepted",
    accepted_by_name: null,
    accepted_by_role: null,
    accepted_at: null,
    completed_at: null,
    created_at: T0,
    updated_at: T0,
    child: childRow(),
    ...overrides,
  };
}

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

/* ------------------------------- registration ----------------------------- */

describe("registerPhysiotherapyChild", () => {
  it("reuses the child's existing patient account instead of creating one", async () => {
    db.user.findUnique.mockResolvedValue({ id: 7, role: "patient" });
    db.tx.physiotherapyRequest.create.mockResolvedValue({ id: 9 });
    db.tx.physiotherapyChild.create.mockResolvedValue(childRow());
    db.physiotherapyRequest.findUniqueOrThrow.mockResolvedValue(requestRow());

    const result = await physiotherapy.registerPhysiotherapyChild(DOCTOR_ACTOR, {
      patient_id: 7,
      full_name: "Baby Juma",
      date_of_birth: "2021-05-02",
      sex: "female",
      weight_kg: 12.5,
      height_cm: 88,
    });

    // The existing hospital registration is looked up, never created again.
    expect(db.user.findUnique).toHaveBeenCalledWith({
      where: { id: 7 },
      select: { id: true, role: true },
    });
    expect(db.tx.physiotherapyRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ patient_id: 7 }),
    });
    expect(db.tx.physiotherapyChild.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        request_id: 9,
        full_name: "Baby Juma",
        weight_kg: 12.5,
        height_cm: 88,
      }),
    });
    expect(result.id).toBe(9);
  });

  it("rejects a missing patient account and a non-patient user", async () => {
    await expectStatus(
      physiotherapy.registerPhysiotherapyChild(DOCTOR_ACTOR, { patient_id: 999 }),
      404
    );
    db.user.findUnique.mockResolvedValue({ id: 3, role: "doctor" });
    await expectStatus(
      physiotherapy.registerPhysiotherapyChild(DOCTOR_ACTOR, { patient_id: 3 }),
      400
    );
  });

  it("only lets staff register", async () => {
    await expectStatus(
      physiotherapy.registerPhysiotherapyChild(PATIENT_ACTOR, { patient_id: 7 }),
      403
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

/* --------------------------------- access --------------------------------- */

describe("access control", () => {
  it("lists only the patient's own records for a patient", async () => {
    await physiotherapy.listPhysiotherapyRequests(PATIENT_ACTOR);
    expect(db.physiotherapyRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { patient_id: 7 } })
    );
  });

  it("lists every record for staff", async () => {
    await physiotherapy.listPhysiotherapyRequests(DOCTOR_ACTOR, { status: "accepted" });
    expect(db.physiotherapyRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: "accepted" } })
    );
  });

  it("hides another patient's record", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow({ patient_id: 8 }));
    await expectStatus(physiotherapy.getPhysiotherapyRequest(PATIENT_ACTOR, 9), 404);
  });

  it("hides the child record from the patient until the request is accepted", async () => {
    const pending = requestRow({ status: "pending" });
    const result = await (async () => {
      db.physiotherapyRequest.findUnique.mockResolvedValue(pending);
      return physiotherapy.getPhysiotherapyRequest(PATIENT_ACTOR, 9);
    })();
    expect(result.child).toBeNull();

    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow({ status: "accepted" }));
    const accepted = await physiotherapy.getPhysiotherapyRequest(PATIENT_ACTOR, 9);
    expect(accepted.child).not.toBeNull();
  });
});

/* --------------------------- accept / complete ---------------------------- */

describe("accept / complete", () => {
  it("accepts a pending request with the worker identity", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow({ status: "pending" }));
    db.physiotherapyRequest.updateMany.mockResolvedValue({ count: 1 });
    db.physiotherapyRequest.findUniqueOrThrow.mockResolvedValue(requestRow({ status: "accepted" }));

    const result = await physiotherapy.acceptPhysiotherapyRequest(DOCTOR_ACTOR, 9);

    expect(db.physiotherapyRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 9, status: "pending" },
      data: expect.objectContaining({
        status: "accepted",
        accepted_by_name: "Amina Hassan",
        accepted_by_role: "doctor",
      }),
    });
    expect(result.status).toBe("accepted");
  });

  it("completes an accepted request", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    db.physiotherapyRequest.updateMany.mockResolvedValue({ count: 1 });
    db.physiotherapyRequest.findUniqueOrThrow.mockResolvedValue(requestRow({ status: "completed" }));

    const result = await physiotherapy.completePhysiotherapyRequest(DOCTOR_ACTOR, 9);

    expect(db.physiotherapyRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 9, status: "accepted" },
      data: expect.objectContaining({ status: "completed" }),
    });
    expect(result.status).toBe("completed");
  });
});

/* ------------------------------ child record ------------------------------ */

describe("updatePhysiotherapyChild", () => {
  it("saves the registration and assessment fields", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    db.physiotherapyChild.update.mockResolvedValue(childRow());
    db.physiotherapyRequest.findUniqueOrThrow.mockResolvedValue(requestRow());

    await physiotherapy.updatePhysiotherapyChild(DOCTOR_ACTOR, 9, {
      chief_complaint: "Cannot walk without support",
      muscle_tone: "hypotonia",
      pain_score: 3,
    });

    expect(db.physiotherapyChild.update).toHaveBeenCalledWith({
      where: { id: 41 },
      data: {
        chief_complaint: "Cannot walk without support",
        muscle_tone: "hypotonia",
        pain_score: 3,
      },
    });
  });

  it("marks the one-time information as saved on its first save", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    db.physiotherapyChild.update.mockResolvedValue(childRow());
    db.physiotherapyRequest.findUniqueOrThrow.mockResolvedValue(requestRow());

    await physiotherapy.updatePhysiotherapyChild(DOCTOR_ACTOR, 9, { parent_name: "Mama Juma" });

    expect(db.physiotherapyChild.update).toHaveBeenCalledWith({
      where: { id: 41 },
      data: { parent_name: "Mama Juma", info_saved_at: expect.any(Date) },
    });
  });

  it("rejects invalid enum values and a completed record", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    await expectStatus(
      physiotherapy.updatePhysiotherapyChild(DOCTOR_ACTOR, 9, { walking_pattern: "running" }),
      400
    );

    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow({ status: "completed" }));
    await expectStatus(
      physiotherapy.updatePhysiotherapyChild(DOCTOR_ACTOR, 9, { posture: "Normal" }),
      409
    );
  });
});

/* ------------------------------- sub-records ------------------------------ */

describe("treatment plan, sessions and other sub-records", () => {
  it("adds a treatment plan to the child", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    db.physiotherapyPlan.create.mockResolvedValue({ id: 1 });
    db.physiotherapyRequest.findUniqueOrThrow.mockResolvedValue(
      requestRow({ child: childRow({ plans: [{ id: 1 }] }) })
    );

    await physiotherapy.addPhysiotherapySubRecord(DOCTOR_ACTOR, 9, "plan", {
      plan_number: "P-1",
      objectives: "Improve balance",
      frequency: 4,
      duration: 12,
      status: "active",
    });

    expect(db.physiotherapyPlan.create).toHaveBeenCalledWith({
      data: {
        child_id: 41,
        plan_number: "P-1",
        objectives: "Improve balance",
        frequency: 4,
        duration: 12,
        status: "active",
      },
    });
  });

  it("links a session to a plan of the same child only", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    db.physiotherapyPlan.findUnique.mockResolvedValue({ id: 5, child_id: 99 });
    await expectStatus(
      physiotherapy.addPhysiotherapySubRecord(DOCTOR_ACTOR, 9, "session", {
        plan_id: 5,
        session_number: 1,
      }),
      400
    );

    db.physiotherapyPlan.findUnique.mockResolvedValue({ id: 5, child_id: 41 });
    db.physiotherapySession.create.mockResolvedValue({ id: 2 });
    db.physiotherapyRequest.findUniqueOrThrow.mockResolvedValue(requestRow());
    await physiotherapy.addPhysiotherapySubRecord(DOCTOR_ACTOR, 9, "session", {
      plan_id: 5,
      session_number: 1,
      child_response: "good",
    });
    expect(db.physiotherapySession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ child_id: 41, plan_id: 5, session_number: 1, child_response: "good" }),
    });
  });

  it("refuses to edit a sub-record of another child", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    db.physiotherapyPlan.findUnique.mockResolvedValue({ id: 5, child_id: 99 });

    await expectStatus(
      physiotherapy.updatePhysiotherapySubRecord(DOCTOR_ACTOR, 9, "plan", 5, { objectives: "x" }),
      404
    );
    expect(db.physiotherapyPlan.update).not.toHaveBeenCalled();
  });

  it("rejects an unknown sub-record kind", async () => {
    db.physiotherapyRequest.findUnique.mockResolvedValue(requestRow());
    await expectStatus(
      physiotherapy.addPhysiotherapySubRecord(DOCTOR_ACTOR, 9, "xray", { notes: "x" }),
      400
    );
  });
});
