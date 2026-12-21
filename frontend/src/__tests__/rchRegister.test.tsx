/**
 * /rch and /rch/new:
 *  - /rch routes each role to its RCH home (patients to the MCH Clinic);
 *  - /rch/new registers an MCH Clinic request for the chosen patient;
 *  - patients are redirected from the staff register form.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  notify: vi.fn(),
  user: { current: { id: 5, role: "doctor" } as { id: number; role: string } },
}));

vi.mock("../api/client", () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost }));
vi.mock("../state/app-context", () => ({
  useSession: () => ({ user: mocks.user.current }),
  useToast: () => ({ notify: mocks.notify }),
}));

import { RchHomeRedirect, RchRegisterScreen } from "../screens/rch-register";

const PATIENTS = [
  { id: 7, username: "salma", first_name: "Salma", last_name: "Juma", phone: "+255777000111" },
  { id: 8, username: "zainab", first_name: "Zainab", last_name: "Ali", phone: null },
];

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/rch" element={<RchHomeRedirect />} />
        <Route path="/rch/new" element={<RchRegisterScreen />} />
        <Route path="/doctor/rch" element={<p>doctor rch home</p>} />
        <Route path="/coordinator/rch" element={<p>coordinator rch home</p>} />
        <Route path="/admin/rch" element={<p>admin rch home</p>} />
        <Route path="/mch-clinic" element={<p>mch clinic home</p>} />
        <Route path="/mch-clinic/request" element={<p>mch request form</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.current = { id: 5, role: "doctor" };
  mocks.apiGet.mockResolvedValue({ data: PATIENTS });
  mocks.apiPost.mockResolvedValue({ data: { id: 42 } });
});

describe("/rch entry", () => {
  it("routes each staff role to its RCH workspace and patients to the MCH Clinic", () => {
    mocks.user.current = { id: 5, role: "doctor" };
    const doctor = renderAt("/rch");
    expect(screen.getByText("doctor rch home")).toBeInTheDocument();
    doctor.unmount();

    mocks.user.current = { id: 20, role: "coordinator" };
    const coordinator = renderAt("/rch");
    expect(screen.getByText("coordinator rch home")).toBeInTheDocument();
    coordinator.unmount();

    mocks.user.current = { id: 1, role: "admin" };
    const admin = renderAt("/rch");
    expect(screen.getByText("admin rch home")).toBeInTheDocument();
    admin.unmount();

    mocks.user.current = { id: 7, role: "patient" };
    renderAt("/rch");
    expect(screen.getByText("mch clinic home")).toBeInTheDocument();
  });
});

describe("/rch/new register form", () => {
  it("registers a request for the chosen patient", async () => {
    renderAt("/rch/new");

    const option = await screen.findByRole("option", { name: /Salma Juma/ });
    fireEvent.change(screen.getByLabelText("Patient"), { target: { value: "7" } });
    expect(option).toBeInTheDocument();
    // Choosing a patient offers their on-file phone number.
    expect(screen.getByLabelText("Phone")).toHaveValue("+255777000111");

    fireEvent.change(screen.getByLabelText("Preferred clinic / facility"), {
      target: { value: "Kivunge MCH Clinic" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Register request" }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/rch/?action=create", {
        patient_id: 7,
        preferred_clinic: "Kivunge MCH Clinic",
        preferred_date: "",
        phone: "+255777000111",
        notes: "",
      })
    );
    expect(mocks.notify).toHaveBeenCalledWith("success", expect.stringMatching(/registered/i));
  });

  it("filters the patient picker by search", async () => {
    renderAt("/rch/new");
    await screen.findByRole("option", { name: /Salma Juma/ });

    fireEvent.change(screen.getByLabelText("Search patients"), { target: { value: "zainab" } });

    expect(screen.queryByRole("option", { name: /Salma Juma/ })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Zainab Ali/ })).toBeInTheDocument();
  });

  it("sends a patient to the MCH request form instead", () => {
    mocks.user.current = { id: 7, role: "patient" };
    renderAt("/rch/new");
    expect(screen.getByText("mch request form")).toBeInTheDocument();
    expect(mocks.apiGet).not.toHaveBeenCalled();
  });
});
