/**
 * /rch and the /rch/new ANC-RCH4 registration wizard:
 *  - /rch routes each role to its RCH home (patients to the MCH Clinic);
 *  - the wizard auto-advances once a step's required fields are filled;
 *  - the final step registers the request + record and opens the clinic record;
 *  - patients are redirected from the staff register form.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

import { RchRegisterScreen, wizardStepComplete } from "../screens/rch-register";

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
        <Route path="/rch" element={<p>rch clinic list</p>} />
        <Route path="/rch/new/*" element={<RchRegisterScreen />} />
        <Route path="/doctor/rch/clinic/:id" element={<p>clinic record page</p>} />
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
      pregnancy_confirmation: "Positive",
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

    expect(screen.getByLabelText(/Stillbirth history/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Previous caesarean section/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Gravida/), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Para/), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/Abortions/), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Living children/), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/Last menstrual period/), { target: { value: "2026-09-20" } });
    fireEvent.change(screen.getByLabelText(/Last delivery date/), { target: { value: "2023-06-18" } });
    // Obstetric history uses Yes/No; answering fills the field.
    for (const label of [/Stillbirth history/, /Previous caesarean section/, /Previous complications/]) {
      const group = screen.getByLabelText(label);
      fireEvent.click(within(group).getByRole("radio", { name: "No" }));
    }

    await waitFor(() => expect(screen.getByLabelText(/Gestational age/)).toBeInTheDocument(), {
      timeout: 8000,
    });
  });

  it("registers from the final step and opens the record", async () => {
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
        last_delivery_date: "2023-06-18",
        stillbirth_history: "None",
        previous_c_section: "No",
        previous_complications: "None",
        pregnancy_confirmation: "Positive",
        gestational_age_weeks: "14",
        trimester: "second",
        edd: "2027-06-27",
        pregnancy_type: "singleton",
      })
    );
    renderAt("/rch/new/4");

    expect(screen.getByLabelText(/Pregnancy confirmation/)).toHaveValue("Positive");
    expect(screen.getByLabelText(/Gestational age/)).toBeInTheDocument();
    // Physical examination is no longer a registration step.
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.queryByRole("tab", { name: /Physical examination/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Pulse/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Register & open RCH" }));

    await waitFor(() => expect(mocks.apiPost).toHaveBeenCalled());
    const [url, payload] = mocks.apiPost.mock.calls[0];
    expect(url).toBe("/rch/?action=register");
    expect(payload).toEqual(
      expect.objectContaining({
        patient_id: 7,
        anc_number: "ANC-2026-00042",
        visit_date: "2026-12-01",
        full_name: "Salma Juma",
        phone: "+255777000111",
        last_delivery_date: "2023-06-18",
        stillbirth_history: "None",
        previous_c_section: "No",
        previous_complications: "None",
        pregnancy_confirmation: "Positive",
      })
    );
    for (const key of [
      "blood_pressure",
      "weight_kg",
      "height_cm",
      "temperature",
      "pulse",
      "muac",
      "general_findings",
    ]) {
      expect(payload).not.toHaveProperty(key);
    }
    expect(await screen.findByText("clinic record page")).toBeInTheDocument();
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("sends a patient to the MCH request form instead", () => {
    mocks.user.current = { id: 7, role: "patient" };
    renderAt("/rch/new");
    expect(screen.getByText("mch request form")).toBeInTheDocument();
    expect(mocks.apiGet).not.toHaveBeenCalled();
  });
});
