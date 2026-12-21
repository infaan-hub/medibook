/**
 * GET /api/rch/patients/ — the staff-facing patient directory backing the
 * patient picker on the MCH Clinic request (register) form.
 *
 * Contract:
 *  - only doctors, coordinators and administrators may list patients;
 *  - patients get a 403, anonymous callers a 401;
 *  - the directory returns patient rows (id, name, contact, profile).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/rch/patients/route";
import { signAccessToken } from "@/lib/jwt";

const state = vi.hoisted(() => ({
  users: {} as Record<number, Record<string, unknown>>,
  patientRows: [] as Record<string, unknown>[],
  lastPatientWhere: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/db", () => ({
  withDatabaseIdentity: (_identity: unknown, fn: () => Promise<unknown>) => fn(),
  prisma: {
    user: {
      findUnique: async ({ where }: { where: { id: number } }) =>
        state.users[where.id] ?? null,
      findMany: async (args: { where?: Record<string, unknown> }) => {
        state.lastPatientWhere = args.where ?? null;
        return state.patientRows;
      },
    },
    auditEvent: { create: async () => ({}) },
  },
}));

vi.mock("@/lib/notify", () => ({
  notify: vi.fn(),
  broadcastPlatformDataUpdated: vi.fn(),
}));

beforeAll(() => {
  // Read lazily by jose at sign/verify time.
  process.env.AUTH_SECRET = "vitest-rch-patients-secret";
});

beforeEach(() => {
  state.users = {};
  state.patientRows = [];
  state.lastPatientWhere = null;
});

const DOCTOR_USER = {
  id: 5,
  role: "doctor",
  is_active: true,
  is_superuser: false,
  username: "amina",
  email: "amina@example.com",
  first_name: "Amina",
  last_name: "Hassan",
  phone: "",
};

const PATIENT_USER = {
  id: 7,
  role: "patient",
  is_active: true,
  is_superuser: false,
  username: "salma",
  email: "salma@example.com",
  first_name: "Salma",
  last_name: "Juma",
  phone: "+255777000111",
};

const PATIENT_ROW = {
  id: 7,
  username: "salma",
  email: "salma@example.com",
  first_name: "Salma",
  last_name: "Juma",
  phone: "+255777000111",
  profile_image_id: null,
  patient: { date_of_birth: null, gender: "female", blood_group: "O+", allergies: [], medical_history: [] },
};

async function get(url: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  return GET(new Request(url, { headers }), { params: Promise.resolve({}) });
}

function json(res: Response) {
  return res.json() as Promise<{ success: boolean; data?: unknown; message?: string }>;
}

describe("GET /api/rch/patients/ — staff patient directory", () => {
  it("lets a doctor list patients", async () => {
    state.users[5] = DOCTOR_USER;
    state.patientRows = [PATIENT_ROW];
    const token = await signAccessToken(5);
    const res = await get("http://localhost/api/rch/patients/", token);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.success).toBe(true);
    expect(body.data).toEqual([expect.objectContaining({ id: 7, first_name: "Salma" })]);
    expect(state.lastPatientWhere).toMatchObject({ role: "patient" });
  });

  it("refuses a patient caller with 403", async () => {
    state.users[7] = PATIENT_USER;
    const token = await signAccessToken(7);
    const res = await get("http://localhost/api/rch/patients/", token);
    expect(res.status).toBe(403);
  });

  it("requires authentication (401)", async () => {
    const res = await get("http://localhost/api/rch/patients/");
    expect(res.status).toBe(401);
  });
});
