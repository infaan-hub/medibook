/**
 * Role-scoped RCH clinic pages:
 *  - /doctor/rch, /coordinator/rch: ANC clinic patient list + Register button
 *  - /doctor/rch/clinic/:id, /coordinator/rch/clinic/:id: one request's page
 *  - /rch: role entry redirect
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

import {
  RchClinicDetailScreen,
  RchClinicListScreen,
  RchClinicRecordDetailsScreen,
  RchEntryRedirect,
} from "../screens/rch-clinic";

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
        <Route path="/rch" element={<RchEntryRedirect />} />
        <Route path="/doctor/rch" element={<RchClinicListScreen basePath="/doctor/rch" />} />
        <Route path="/doctor/rch/clinic/:id" element={<RchClinicDetailScreen basePath="/doctor/rch" />} />
        <Route
          path="/doctor/rch/clinic/:id/mchdetail"
          element={<RchClinicRecordDetailsScreen basePath="/doctor/rch" />}
        />
        <Route path="/coordinator/rch" element={<RchClinicListScreen basePath="/coordinator/rch" />} />
        <Route path="/coordinator/rch/clinic/:id" element={<RchClinicDetailScreen basePath="/coordinator/rch" />} />
        <Route
          path="/coordinator/rch/clinic/:id/mchdetail"
          element={<RchClinicRecordDetailsScreen basePath="/coordinator/rch" />}
        />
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

describe("RCH clinic list", () => {
  it("lists every patient assigned in the ANC clinic with a register button", async () => {
    renderAt("/doctor/rch");

    expect(await screen.findByRole("link", { name: /Infaan Hameed/ })).toHaveAttribute(
      "href",
      "/doctor/rch/clinic/4"
    );
    expect(screen.getByRole("link", { name: /Register patient/ })).toHaveAttribute("href", "/rch/new");
    expect(screen.getByText(/RCH record #4/)).toBeInTheDocument();
    expect(screen.getByText(/Anc34/)).toBeInTheDocument();
  });

  it("keeps the same style under the coordinator path", async () => {
    mocks.user.current = { id: 20, role: "coordinator" };
    renderAt("/coordinator/rch");

    expect(await screen.findByRole("link", { name: /Infaan Hameed/ })).toHaveAttribute(
      "href",
      "/coordinator/rch/clinic/4"
    );
    expect(screen.getByRole("link", { name: /Register patient/ })).toBeInTheDocument();
  });

  it("sends patients to the MCH Clinic instead", () => {
    mocks.user.current = { id: 7, role: "patient" };
    renderAt("/doctor/rch");
    expect(screen.getByText("mch clinic home")).toBeInTheDocument();
    expect(mocks.apiGet).not.toHaveBeenCalled();
  });
});

describe("RCH clinic request page", () => {
  it("shows the request details, the RCH4 record editor and its actions", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4");

    expect(await screen.findByRole("heading", { name: "RCH record #4", level: 1 })).toBeInTheDocument();
    expect(mocks.apiGet).toHaveBeenCalledWith("/rch/", { id: "4" });
    expect(screen.getByRole("link", { name: /Back to RCH clinic/ })).toHaveAttribute("href", "/doctor/rch");
    expect(screen.getByRole("link", { name: /Record details/ })).toHaveAttribute(
      "href",
      "/doctor/rch/clinic/4/mchdetail"
    );
    expect(screen.getByText("Infaan Hameed")).toBeInTheDocument();
    expect(screen.getByText("Dr. Feisal khamis")).toBeInTheDocument();
    // Record details are minimized on the clinic page: the full grid lives on mchdetail.
    expect(screen.queryByText("Preferred clinic / facility")).not.toBeInTheDocument();
    expect(screen.queryByText("cottage")).not.toBeInTheDocument();
    expect(screen.getByText("RCH4 antenatal record")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "A · Personal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save record/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open record/ })).toHaveAttribute("href", "/rch/4");
    expect(screen.getByRole("button", { name: /Complete care/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View RCH4 card/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download RCH4 card/ })).toBeInTheDocument();
  });

  it("rejects a bad request id", () => {
    renderAt("/doctor/rch/clinic/not-a-number");
    expect(screen.queryByText("RCH record #4")).not.toBeInTheDocument();
  });
});

describe("RCH record details page (mchdetail)", () => {
  it("shows the full Record details on /doctor/rch/clinic/:id/mchdetail", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4/mchdetail");

    expect(await screen.findByRole("heading", { name: "Record details", level: 1 })).toBeInTheDocument();
    expect(mocks.apiGet).toHaveBeenCalledWith("/rch/", { id: "4" });
    expect(screen.getByRole("link", { name: /Back to RCH record/ })).toHaveAttribute(
      "href",
      "/doctor/rch/clinic/4"
    );
    expect(screen.getByText("Registered on: 2026-12-21")).toBeInTheDocument();
    expect(screen.getByText("Preferred clinic / facility")).toBeInTheDocument();
    expect(screen.getByText("cottage")).toBeInTheDocument();
    expect(screen.getByText("Preferred date")).toBeInTheDocument();
    expect(screen.getByText("2026-12-23")).toBeInTheDocument();
    expect(screen.getByText("Phone")).toBeInTheDocument();
    expect(screen.getByText("0711252758")).toBeInTheDocument();
    expect(screen.getByText("Accepted by")).toBeInTheDocument();
    expect(screen.getByText("Feisal khamis")).toBeInTheDocument();
    expect(screen.getByText("Accepted on")).toBeInTheDocument();
  });

  it("keeps the coordinator path", async () => {
    mocks.user.current = { id: 20, role: "coordinator" };
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    const clinic = renderAt("/coordinator/rch/clinic/4");

    expect(await screen.findByRole("link", { name: /Record details/ })).toHaveAttribute(
      "href",
      "/coordinator/rch/clinic/4/mchdetail"
    );
    clinic.unmount();

    renderAt("/coordinator/rch/clinic/4/mchdetail");
    expect(await screen.findByRole("heading", { name: "Record details", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to RCH record/ })).toHaveAttribute(
      "href",
      "/coordinator/rch/clinic/4"
    );
    expect(screen.getByText("cottage")).toBeInTheDocument();
  });
});

describe("/rch entry", () => {
  it("routes a doctor and a coordinator to their RCH clinic", async () => {
    mocks.user.current = { id: 5, role: "doctor" };
    const doctor = renderAt("/rch");
    expect(await screen.findByRole("heading", { name: "RCH Clinic" })).toBeInTheDocument();
    doctor.unmount();

    mocks.user.current = { id: 20, role: "coordinator" };
    renderAt("/rch");
    expect(await screen.findByRole("heading", { name: "RCH Clinic" })).toBeInTheDocument();
  });

  it("routes a patient to the MCH Clinic", () => {
    mocks.user.current = { id: 7, role: "patient" };
    renderAt("/rch");
    expect(screen.getByText("mch clinic home")).toBeInTheDocument();
  });
});
