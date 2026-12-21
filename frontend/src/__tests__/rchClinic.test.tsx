/**
 * /rch (clinic patient list) and /rch/clinic/:id (one request's clinic page).
 */
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  getCoordinatorDoctors: vi.fn(),
  notify: vi.fn(),
  user: { current: { id: 5, role: "doctor", first_name: "Amina", last_name: "Hassan" } as Record<string, unknown> },
}));

vi.mock("../api/client", () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost }));
vi.mock("../api/coordinator", () => ({ getCoordinatorDoctors: mocks.getCoordinatorDoctors }));
vi.mock("../realtime/socket", () => ({ useRealtimeSync: vi.fn() }));
vi.mock("../state/app-context", () => ({
  useSession: () => ({ user: mocks.user.current }),
  useToast: () => ({ notify: mocks.notify }),
}));

import { RchClinicDetailScreen, RchClinicListScreen } from "../screens/rch-clinic";

const T0 = new Date("2026-12-21T09:00:00.000Z");

function requestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 4,
    patient_id: 7,
    patient: { id: 7, first_name: "Infaan", last_name: "Hameed", phone: "0711252758", profile_image_id: null },
    doctor_id: 3,
    doctor: { id: 3, user: { id: 12, first_name: "Feisal", last_name: "khamis", email: "f@example.com", profile_image_id: null } },
    preferred_clinic: "cottage",
    preferred_date: new Date("2026-12-23T00:00:00.000Z"),
    phone: "0711252758",
    notes: null,
    status: "accepted",
    accepted_by_name: "Feisal khamis",
    accepted_by_role: "doctor",
    accepted_at: T0,
    completed_at: null,
    created_at: T0,
    updated_at: T0,
    record: {
      id: 31,
      request_id: 4,
      anc_number: "Anc34",
      full_name: "tertr",
      visits: [],
    },
    ...overrides,
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/rch" element={<RchClinicListScreen />} />
        <Route path="/rch/clinic/:id" element={<RchClinicDetailScreen />} />
        <Route path="/mch-clinic" element={<p>mch clinic home</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.current = { id: 5, role: "doctor", first_name: "Amina", last_name: "Hassan" };
  mocks.apiGet.mockResolvedValue({ data: [requestRow()] });
  mocks.apiPost.mockResolvedValue({ data: requestRow() });
  mocks.getCoordinatorDoctors.mockResolvedValue({ data: [] });
});

describe("/rch clinic list", () => {
  it("lists every patient assigned in the ANC clinic with a register button", async () => {
    renderAt("/rch");

    expect(await screen.findByRole("link", { name: /Infaan Hameed/ })).toHaveAttribute(
      "href",
      "/rch/clinic/4"
    );
    expect(screen.getByRole("link", { name: /Register patient/ })).toHaveAttribute("href", "/rch/new");
    expect(screen.getByText(/RCH request #4/)).toBeInTheDocument();
    expect(screen.getByText(/Anc34/)).toBeInTheDocument();
  });

  it("sends patients to the MCH Clinic instead", () => {
    mocks.user.current = { id: 7, role: "patient" };
    renderAt("/rch");
    expect(screen.getByText("mch clinic home")).toBeInTheDocument();
    expect(mocks.apiGet).not.toHaveBeenCalled();
  });
});

describe("/rch/clinic/:id", () => {
  it("shows the request details, the RCH4 record editor and its actions", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/rch/clinic/4");

    expect(await screen.findByRole("heading", { name: "RCH request #4", level: 1 })).toBeInTheDocument();
    expect(mocks.apiGet).toHaveBeenCalledWith("/rch/", { id: "4" });
    expect(screen.getByText("Request details")).toBeInTheDocument();
    expect(screen.getByText("Infaan Hameed")).toBeInTheDocument();
    expect(screen.getByText("Dr. Feisal khamis")).toBeInTheDocument();
    expect(screen.getByText("cottage")).toBeInTheDocument();
    expect(screen.getByText("RCH4 antenatal record")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "A · Personal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save record/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open record/ })).toHaveAttribute("href", "/rch/4");
    expect(screen.getByRole("button", { name: /Complete care/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View RCH4 card/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download RCH4 card/ })).toBeInTheDocument();
  });

  it("rejects a bad request id", () => {
    renderAt("/rch/clinic/not-a-number");
    expect(screen.queryByText("RCH request #4")).not.toBeInTheDocument();
  });
});
