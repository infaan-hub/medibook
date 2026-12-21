/**
 * /rch and the /rch/new ANC-RCH4 registration wizard:
 *  - /rch routes each role to its RCH home (patients to the MCH Clinic);
 *  - the wizard auto-advances once a step's required fields are filled;
 *  - the final step registers the request + record and opens /rch/:id/lab;
 *  - patients are redirected from the staff register form.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  notify: vi.fn(),
  user: { current: { id: 5, role: "doctor", first_name: "Amina", last_name: "Hassan" } as Record<string, unknown> },
}));

vi.mock("../api/client", () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost }));
vi.mock("../state/app-context", () => ({
  useSession: () => ({ user: mocks.user.current }),
  useToast: () => ({ notify: mocks.notify }),
}));

import { RchHomeRedirect, RchRegisterScreen, wizardStepComplete } from "../screens/rch-register";

const PATIENTS = [
  {
    id: 7,
    username: "salma",
    first_name: "Salma",
    last_name: "Juma",
    phone: "+255777000111",
    profile: { date_of_birth: "1996-04-11" },
  },
  { id: 8, username: "zainab", first_name: "Zainab", last_name: "Ali", phone: null, profile: null },
];

const STORAGE_KEY = "medibook:rch-register:5";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/rch" element={<RchHomeRedirect />} />
        <Route path="/rch/new/*" element={<RchRegisterScreen />} />
        <Route path="/rch/:id/*" element={<p>record page</p>} />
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
  sessionStorage.clear();
  mocks.user.current = { id: 5, role: "doctor", first_name: "Amina", last_name: "Hassan" };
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

describe("wizardStepComplete", () => {
  it("requires every field on the step to carry a value", () => {
    const step1 = {
      patient_id: "7",
      anc_number: "ANC-2026-00042",
      visit_number: "1",
      visit_date: "2026-12-01",
      clinic_facility: "Kivunge MCH Clinic",
    };
    expect(wizardStepComplete(1, step1)).toBe(true);
    expect(wizardStepComplete(1, { ...step1, clinic_facility: "" })).toBe(false);
    expect(wizardStepComplete(1, { ...step1, patient_id: "" })).toBe(false);
    expect(wizardStepComplete(1, { ...step1, patient_id: "abc" })).toBe(false);
  });

  it("rejects invalid dates, out-of-range numbers and unknown options", () => {
    const step4 = {
      gestational_age_weeks: "14",
      trimester: "second",
      edd: "2027-06-27",
      pregnancy_type: "singleton",
    };
    expect(wizardStepComplete(4, step4)).toBe(true);
    expect(wizardStepComplete(4, { ...step4, edd: "2027-02-30" })).toBe(false);
    expect(wizardStepComplete(4, { ...step4, gestational_age_weeks: "99" })).toBe(false);
    expect(wizardStepComplete(4, { ...step4, trimester: "fourth" })).toBe(false);
  });
});

describe("/rch/new registration wizard", () => {
  it("starts with clinic registration and prefills the mother from the chosen patient", async () => {
    renderAt("/rch/new");

    await screen.findByRole("option", { name: /Salma Juma/ });
    expect(screen.getByLabelText(/ANC number/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Visit date/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Clinic \/ facility/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Patient/), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText(/ANC number/), { target: { value: "ANC-2026-00042" } });
    fireEvent.change(screen.getByLabelText(/Visit date/), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByLabelText(/Full name/)).toHaveValue("Salma Juma");
    expect(screen.getByLabelText(/Phone/)).toHaveValue("+255777000111");
    expect(screen.getByLabelText(/Date of birth/)).toHaveValue("1996-04-11");
  });

  it("moves on automatically once the step is fully filled", async () => {
    renderAt("/rch/new");

    await screen.findByRole("option", { name: /Salma Juma/ });
    fireEvent.change(screen.getByLabelText(/Patient/), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText(/ANC number/), { target: { value: "ANC-2026-00042" } });
    fireEvent.change(screen.getByLabelText(/Visit date/), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText(/Clinic \/ facility/), { target: { value: "Kivunge MCH Clinic" } });

    // No Continue click: the step advances by itself.
    await waitFor(() => expect(screen.getByLabelText(/Full name/)).toBeInTheDocument(), {
      timeout: 8000,
    });
  });

  it("also advances optional steps once every field is filled", async () => {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        visit_number: "1",
        patient_id: "7",
        anc_number: "ANC-2026-00042",
        visit_date: "2026-12-01",
        clinic_facility: "Kivunge MCH Clinic",
        full_name: "Salma Juma",
        phone: "+255777000111",
      })
    );
    renderAt("/rch/new/3");

    fireEvent.change(screen.getByLabelText(/Gravida/), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Para/), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/Abortions/), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Living children/), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/Last menstrual period/), { target: { value: "2026-09-20" } });
    fireEvent.change(screen.getByLabelText(/Last delivery date/), { target: { value: "2023-06-18" } });
    fireEvent.change(screen.getByLabelText(/Previous complications/), { target: { value: "None" } });

    await waitFor(() => expect(screen.getByLabelText(/Gestational age/)).toBeInTheDocument(), {
      timeout: 8000,
    });
  });

  it("registers from the final step and opens the record's laboratory section", async () => {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        visit_number: "1",
        patient_id: "7",
        anc_number: "ANC-2026-00042",
        visit_date: "2026-12-01",
        clinic_facility: "Kivunge MCH Clinic",
        full_name: "Salma Juma",
        phone: "+255777000111",
        blood_pressure: "112/70",
      })
    );
    renderAt("/rch/new/5");

    expect(screen.getByLabelText(/Pulse/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Register & open RCH" }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=register",
        expect.objectContaining({
          patient_id: 7,
          anc_number: "ANC-2026-00042",
          visit_date: "2026-12-01",
          full_name: "Salma Juma",
          phone: "+255777000111",
          blood_pressure: "112/70",
        })
      )
    );
    expect(await screen.findByText("record page")).toBeInTheDocument();
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("sends a patient to the MCH request form instead", () => {
    mocks.user.current = { id: 7, role: "patient" };
    renderAt("/rch/new");
    expect(screen.getByText("mch request form")).toBeInTheDocument();
    expect(mocks.apiGet).not.toHaveBeenCalled();
  });
});
