/**
 * Role-scoped RCH clinic pages:
 *  - /doctor/rch, /coordinator/rch: ANC clinic patient list + Register button
 *  - /doctor/rch/clinic/:id, /coordinator/rch/clinic/:id: one request's page
 *  - /rch: role entry redirect
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  RchClinicAncScreen,
  RchClinicDetailScreen,
  RchClinicListScreen,
  RchClinicRecordDetailsScreen,
  RchClinicSectionScreen,
  RchEntryRedirect,
} from "../screens/rch-clinic";
import { INITIAL_ANTENATAL_FORM_KEYS } from "../screens/rch-shared";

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

function visitRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    record_id: 31,
    visit_number: 1,
    visit_date: "2026-12-21",
    next_appointment_date: null,
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

function requestWithVisit(visitOverrides: Record<string, unknown> = {}) {
  return requestRow({
    record: {
      id: 31,
      request_id: 4,
      anc_number: "Anc34",
      full_name: "tertr",
      visits: [visitRow(visitOverrides)],
    },
  });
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
        <Route
          path="/doctor/rch/clinic/:id/anc/:visitId"
          element={<RchClinicAncScreen basePath="/doctor/rch" />}
        />
        <Route
          path="/doctor/rch/clinic/:id/:section"
          element={<RchClinicSectionScreen basePath="/doctor/rch" />}
        />
        <Route path="/coordinator/rch" element={<RchClinicListScreen basePath="/coordinator/rch" />} />
        <Route path="/coordinator/rch/clinic/:id" element={<RchClinicDetailScreen basePath="/coordinator/rch" />} />
        <Route
          path="/coordinator/rch/clinic/:id/mchdetail"
          element={<RchClinicRecordDetailsScreen basePath="/coordinator/rch" />}
        />
        <Route
          path="/coordinator/rch/clinic/:id/anc/:visitId"
          element={<RchClinicAncScreen basePath="/coordinator/rch" />}
        />
        <Route
          path="/coordinator/rch/clinic/:id/:section"
          element={<RchClinicSectionScreen basePath="/coordinator/rch" />}
        />
        <Route path="/admin/rch" element={<RchClinicListScreen basePath="/admin/rch" directRecord />} />
        <Route
          path="/admin/rch/:id"
          element={<RchClinicDetailScreen basePath="/admin/rch" directRecord />}
        />
        <Route
          path="/admin/rch/:id/:section"
          element={<RchClinicSectionScreen basePath="/admin/rch" directRecord />}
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

  it("lists every RCH patient for admin and opens them directly under /admin/rch/:id", async () => {
    mocks.user.current = { id: 1, role: "admin" };
    renderAt("/admin/rch");

    expect(await screen.findByRole("link", { name: /Infaan Hameed/ })).toHaveAttribute(
      "href",
      "/admin/rch/4"
    );
    // Registering a patient is the only action on the list.
    expect(screen.getByRole("link", { name: /Register patient/ })).toHaveAttribute(
      "href",
      "/rch/new"
    );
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
    const initialLink = screen.getByRole("link", { name: /Initial Antenatal record/ });
    expect(initialLink).toHaveAttribute("href", "/doctor/rch/clinic/4/initial");
    expect(initialLink).toHaveClass("rch-details-link");
    expect(within(initialLink).getByText("Registered on: 2026-12-21")).toBeInTheDocument();
    expect(within(initialLink).getByText("View details")).toBeInTheDocument();
    // ANC visits uses the RCH4 antenatal record section-heading style, not
    // the row style of the Initial Antenatal record or an ANC visit.
    const visitsLink = screen.getByRole("link", { name: /ANC visits/ });
    expect(visitsLink).toHaveAttribute("href", "/doctor/rch/clinic/4/visits");
    expect(visitsLink).toHaveClass("rch-section-heading-link");
    expect(within(visitsLink).getByText("Open, record and close each ANC visit.")).toBeInTheDocument();
    // ANC visits sits below the RCH4 record heading and above the Initial
    // Antenatal record.
    expect(visitsLink.compareDocumentPosition(initialLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const [name, slug] of [
      ["Pregnancy", "pregnancy"],
      ["Examination", "exam"],
      ["Labs", "labs"],
      ["Medication", "medi"],
      ["Birth plan", "plan"],
      ["Danger signs", "danger"],
    ] as const) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", `/doctor/rch/clinic/4/${slug}`);
    }
    expect(screen.queryByRole("link", { name: "Mother history" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Personal" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "History" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save record/ })).not.toBeInTheDocument();
    // The old /rch/:id record workspace was removed with its Open record link.
    expect(screen.queryByRole("link", { name: /Open record/ })).not.toBeInTheDocument();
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
    expect(screen.getAllByText("Phone").length).toBeGreaterThan(0);
    expect(screen.getAllByText("0711252758").length).toBeGreaterThan(0);
    expect(screen.getByText("Accepted by")).toBeInTheDocument();
    expect(screen.getByText("Feisal khamis")).toBeInTheDocument();
    expect(screen.getByText("Accepted on")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mother information card" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit mother information" })).toBeInTheDocument();
    // Baseline antenatal data is not part of the mother information card.
    for (const label of [
      "Gravida (G)",
      "Para (P)",
      "Abortions (A)",
      "Living children",
      "Last menstrual period (LMP)",
      "Pregnancy confirmation",
      "Expected delivery date (EDD)",
      "Gestational age (weeks)",
      "Trimester",
      "Pregnancy type",
      "Blood pressure",
      "Weight (kg)",
      "Height (cm)",
      "Temperature (°C)",
      "Pulse (bpm)",
      "MUAC (cm)",
    ]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("edits mother information from mchdetail and returns to the details view", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4/mchdetail");

    fireEvent.click(await screen.findByRole("button", { name: "Edit mother information" }));
    const fullName = await screen.findByLabelText("Full name");
    expect(fullName).toHaveValue("tertr");
    // Only the personal/mother information form is shown; the other RCH4
    // section forms stay out of the mchdetail mother card editor.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    for (const name of [
      "Mother history",
      "Pregnancy",
      "Examination",
      "Labs",
      "Medication",
      "ANC visits",
      "Birth plan",
      "Danger signs",
    ]) {
      expect(screen.queryByRole("tab", { name })).not.toBeInTheDocument();
    }
    fireEvent.change(fullName, { target: { value: "Salma Juma" } });
    fireEvent.click(screen.getByRole("button", { name: /Save record/ }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=update_record",
        expect.objectContaining({ id: 4, full_name: "Salma Juma" })
      )
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Edit mother information" })).toBeInTheDocument()
    );
    expect(screen.getByRole("heading", { name: "Record details", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mother information card" })).toBeInTheDocument();
  });

  it("keeps the coordinator path", async () => {
    mocks.user.current = { id: 20, role: "coordinator" };
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    const clinic = renderAt("/coordinator/rch/clinic/4");

    expect(await screen.findByRole("link", { name: /Record details/ })).toHaveAttribute(
      "href",
      "/coordinator/rch/clinic/4/mchdetail"
    );
    const initialLink = screen.getByRole("link", { name: /Initial Antenatal record/ });
    expect(initialLink).toHaveAttribute("href", "/coordinator/rch/clinic/4/initial");
    expect(within(initialLink).getByText("View details")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Mother history" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Personal" })).not.toBeInTheDocument();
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

describe("RCH clinic record section pages", () => {
  it("redirects the removed personal section to mchdetail", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4/personal");

    expect(await screen.findByRole("heading", { name: "Record details", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Mother information card" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit mother information" })).toBeInTheDocument();
  });

  it("redirects the removed mother history section to the Initial Antenatal record", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4/history");

    expect(await screen.findByRole("heading", { name: "Initial Antenatal record", level: 1 })).toBeInTheDocument();
  });

  it("shows the registration baseline fields and first examination values on the Initial Antenatal record page", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          gravida: 9,
          para: 5,
          abortions: 2,
          living_children: 2,
          lmp: "2026-12-24",
          pregnancy_confirmation: "Positive",
          edd: "2027-01-29",
          gestational_age_weeks: 9,
          trimester: "first",
          pregnancy_type: "singleton",
          last_delivery_date: "2023-06-18",
          stillbirth_history: "None",
          previous_c_section: "No",
          previous_complications: "None",
          blood_pressure: "120/80",
          weight_kg: 80.2,
          height_cm: 230,
          temperature: 37,
          pulse: 120,
          muac: 22.5,
          hiv: "Negative",
          general_findings: "Should not be shown here",
          visits: [],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/initial");

    expect(await screen.findByRole("heading", { name: "Initial Antenatal record", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    for (const label of [
      "Gravida (G)",
      "Para (P)",
      "Abortions (A)",
      "Living children",
      "Last menstrual period (LMP)",
      "Pregnancy confirmation",
      "Expected delivery date (EDD)",
      "Gestational age (weeks)",
      "Trimester",
      "Pregnancy type",
      "Last delivery date",
      "Stillbirth history",
      "Previous caesarean section",
      "Previous complications",
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByLabelText("Gravida (G)")).toHaveValue(9);
    expect(screen.getByLabelText("Last menstrual period (LMP)")).toHaveValue("2026-12-24");
    expect(screen.getByLabelText("Pregnancy confirmation")).toHaveValue("Positive");
    expect(screen.getByLabelText("Expected delivery date (EDD)")).toHaveValue("2027-01-29");
    expect(screen.getByLabelText("Trimester")).toHaveValue("first");
    expect(screen.getByLabelText("Pregnancy type")).toHaveValue("singleton");
    expect(screen.getByLabelText("Last delivery date")).toHaveValue("2023-06-18");
    // Obstetric history uses the Yes/No format; a legacy "None"/"No" reads as No.
    for (const label of ["Stillbirth history", "Previous caesarean section", "Previous complications"]) {
      const group = screen.getByRole("radiogroup", { name: label });
      expect(within(group).getByRole("radio", { name: "No" })).toBeChecked();
    }
    // Examination and the other sections are editable here too: they save to
    // the same RCH record as their own section pages.
    for (const [label, value] of [
      ["Blood pressure", "120/80"],
      ["Weight (kg)", 80.2],
      ["Height (cm)", 230],
      ["Temperature (°C)", 37],
      ["Pulse (bpm)", 120],
      ["MUAC (cm)", 22.5],
      ["HIV", "Negative"],
      ["General clinical findings", "Should not be shown here"],
    ] as const) {
      expect(screen.getByLabelText(label)).toHaveValue(value);
    }
    for (const title of [
      "Current pregnancy",
      "Medical examination",
      "Laboratory tests and screening",
      "Medication and preventive care",
      "Birth preparedness",
      "Health education and danger signs",
    ]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText("Vaginal bleeding")).toBeInTheDocument();
    // Mother details stay on the mchdetail page.
    expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Gravida (G)"), { target: { value: "10" } });
    // Yes with a detail is stored as one value, e.g. "Yes: 2".
    const cSection = screen.getByRole("radiogroup", { name: "Previous caesarean section" });
    fireEvent.click(within(cSection).getByRole("radio", { name: "Yes" }));
    fireEvent.change(screen.getByLabelText("Number of C-sections"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save record/ }));
    await waitFor(() => expect(mocks.apiPost).toHaveBeenCalled());
    const [url, payload] = mocks.apiPost.mock.calls[0];
    expect(url).toBe("/rch/?action=update_record");
    expect(payload).toEqual(
      expect.objectContaining({
        id: 4,
        gravida: "10",
        para: "5",
        lmp: "2026-12-24",
        pregnancy_confirmation: "Positive",
        edd: "2027-01-29",
        gestational_age_weeks: "9",
        trimester: "first",
        pregnancy_type: "singleton",
        last_delivery_date: "2023-06-18",
        stillbirth_history: "None",
        previous_c_section: "Yes: 2",
        previous_complications: "None",
      })
    );
    expect(Object.keys(payload).sort()).toEqual(["id", ...INITIAL_ANTENATAL_FORM_KEYS].sort());
    expect(payload).not.toHaveProperty("full_name");
    expect(payload).not.toHaveProperty("anc_number");
  }, 15_000);

  it("shows only the per-visit pregnancy follow-up fields on the Pregnancy page", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          pregnancy_confirmation: "Positive",
          gestational_age_weeks: 12,
          trimester: "first",
          edd: "2027-06-27",
          pregnancy_type: "singleton",
          ultrasound: "Single viable fetus",
          fetal_heartbeat: "148 bpm",
          fetal_movement: "Present",
          fundal_height: "20 cm",
          visits: [],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/pregnancy");

    expect(await screen.findByRole("heading", { name: "Pregnancy", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    for (const label of [
      "Gestational age (weeks)",
      "Ultrasound",
      "Fetal heartbeat",
      "Fetal movement",
      "Fundal height",
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    // The saved values are not pre-filled: the form starts blank for the
    // opened visit's new data.
    expect(screen.getByLabelText("Gestational age (weeks)")).toHaveValue(null);
    expect(screen.getByLabelText("Ultrasound")).toHaveValue("");
    expect(screen.getByLabelText("Fetal heartbeat")).toHaveValue("");
    expect(screen.getByLabelText("Fetal movement")).toHaveValue("");
    expect(screen.getByLabelText("Fundal height")).toHaveValue("");
    // The one-time baseline fields stay in the Initial Antenatal record.
    for (const label of [
      "Pregnancy confirmation",
      "Trimester",
      "Expected delivery date (EDD)",
      "Pregnancy type",
    ]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }

    fireEvent.change(screen.getByLabelText("Fundal height"), { target: { value: "22 cm" } });
    fireEvent.click(screen.getByRole("button", { name: /Save record/ }));
    await waitFor(() => expect(mocks.apiPost).toHaveBeenCalled());
    const [url, payload] = mocks.apiPost.mock.calls[0];
    expect(url).toBe("/rch/?action=update_record");
    expect(payload).toEqual({
      id: 4,
      gestational_age_weeks: "",
      ultrasound: "",
      fetal_heartbeat: "",
      fetal_movement: "",
      fundal_height: "22 cm",
    });
    expect(payload).not.toHaveProperty("pregnancy_confirmation");
    expect(payload).not.toHaveProperty("trimester");
    expect(payload).not.toHaveProperty("edd");
    expect(payload).not.toHaveProperty("pregnancy_type");
  });

  it("collects the first measurements on the Examination section", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4/exam");

    expect(await screen.findByRole("heading", { name: "Examination", level: 1 })).toBeInTheDocument();
    for (const label of [
      "Blood pressure",
      "Weight (kg)",
      "Height (cm)",
      "Temperature (°C)",
      "Pulse (bpm)",
      "MUAC (cm)",
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it("starts the Examination form blank and clears it after saving", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          blood_pressure: "120/80",
          visits: [visitRow({ id: 11, visit_number: 1, next_appointment_date: null })],
        },
      }),
    });
    mocks.apiPost.mockResolvedValue({ data: { record: { blood_pressure: "118/76" } } });
    renderAt("/doctor/rch/clinic/4/exam");

    expect(await screen.findByRole("heading", { name: "Examination", level: 1 })).toBeInTheDocument();
    // The saved value is not shown: the form starts blank for new data.
    expect(screen.getByLabelText("Blood pressure")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Blood pressure"), { target: { value: "118/76" } });
    fireEvent.click(screen.getByRole("button", { name: /Save record/ }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=update_record",
        expect.objectContaining({ id: 4, blood_pressure: "118/76" })
      )
    );
    // After saving, the form is blank again for the next opened visit.
    await waitFor(() => expect(screen.getByLabelText("Blood pressure")).toHaveValue(""));
  });

  it("shows the ANC visits form without the record save footer", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4/visits");

    expect(await screen.findByRole("heading", { name: "ANC visits", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("No ANC visits recorded yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save & close visit/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Next appointment date")).toBeInTheDocument();
    expect(screen.queryByLabelText("Blood pressure")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save record/ })).not.toBeInTheDocument();
  });

  it("shows only Next appointment date on ANC 1 and closes it when saved", async () => {
    const open = requestWithVisit({ next_appointment_date: null });
    const closed = requestWithVisit({
      next_appointment_date: "2027-01-05",
      updated_at: new Date("2026-12-22T09:00:00.000Z"),
    });
    mocks.apiGet.mockResolvedValueOnce({ data: open }).mockResolvedValue({ data: closed });
    renderAt("/doctor/rch/clinic/4/visits");

    expect(await screen.findByRole("heading", { name: "ANC visits", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("ANC 1")).toBeInTheDocument();
    const nextDate = screen.getByLabelText("Next appointment date");
    expect(nextDate).toBeInTheDocument();
    expect(screen.getByText(/Enter the next appointment date and save to close/)).toBeInTheDocument();
    for (const label of [
      "Visit date",
      "Gestational age (weeks)",
      "Weight (kg)",
      "Blood pressure",
      "Fundal height",
      "Fetal heartbeat",
      "Laboratory results",
      "Medication given",
      "Clinical observations",
      "Healthcare worker name",
      "Healthcare worker signature",
    ]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();

    // The next appointment date is required to close the first visit.
    fireEvent.click(screen.getByRole("button", { name: /Save & close visit/ }));
    expect(mocks.apiPost).not.toHaveBeenCalled();
    expect(mocks.notify).toHaveBeenCalledWith("error", "Enter the next appointment date.");

    fireEvent.change(nextDate, { target: { value: "2027-01-05" } });
    fireEvent.click(screen.getByRole("button", { name: /Save & close visit/ }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/rch/?action=update_visit", {
        id: 4,
        visit_id: 11,
        next_appointment_date: "2027-01-05",
      })
    );

    // Once saved, ANC 1 is closed and read-only; the next ANC visit can be added.
    expect(await screen.findByText("Closed")).toBeInTheDocument();
    expect(screen.queryByLabelText("Next appointment date")).not.toBeInTheDocument();
    expect(screen.getByText("Next appointment date")).toBeInTheDocument();
    expect(screen.getByText("2027-01-05")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save & close visit/ })).not.toBeInTheDocument();
    expect(screen.getByText(/The first visit is closed/)).toBeInTheDocument();
    // The next appointment is in the future, so the next visit is opened on demand.
    expect(screen.getByRole("button", { name: /Open visit/ })).toBeInTheDocument();
  });

  it("treats the record's first visit as the initial visit whatever its number", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          visits: [
            visitRow({
              id: 12,
              visit_number: 2,
              visit_date: "2026-12-23",
              clinical_observations: "Registration and initial assessment information",
              next_appointment_date: null,
            }),
          ],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/visits");

    expect(await screen.findByRole("heading", { name: "ANC visits", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("ANC 2")).toBeInTheDocument();
    expect(screen.getByLabelText("Next appointment date")).toBeInTheDocument();
    for (const label of [
      "Visit date",
      "Gestational age (weeks)",
      "Weight (kg)",
      "Blood pressure",
      "Fundal height",
      "Fetal heartbeat",
      "Laboratory results",
      "Medication given",
      "Clinical observations",
      "Healthcare worker name",
      "Healthcare worker signature",
    ]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
  });

  it("opens a brand-new ANC visit on the next appointment day without reopening the closed one", async () => {
    const closed = requestRow({
      record: {
        id: 31,
        request_id: 4,
        anc_number: "Anc34",
        full_name: "tertr",
        visits: [visitRow({ id: 4, visit_number: 2, next_appointment_date: "2020-01-01" })],
      },
    });
    const opened = requestRow({
      record: {
        id: 31,
        request_id: 4,
        anc_number: "Anc34",
        full_name: "tertr",
        visits: [
          visitRow({ id: 4, visit_number: 2, next_appointment_date: "2020-01-01" }),
          visitRow({ id: 5, visit_number: 3, next_appointment_date: null }),
        ],
      },
    });
    mocks.apiGet.mockResolvedValueOnce({ data: closed }).mockResolvedValue({ data: opened });
    renderAt("/doctor/rch/clinic/4/visits");

    fireEvent.click(await screen.findByRole("button", { name: /Open visit/ }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/rch/?action=add_visit", { id: 4 })
    );
    expect(await screen.findByText("ANC 3")).toBeInTheDocument();
    // The closed visit stays closed and read-only.
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save & close visit/ })).not.toBeInTheDocument();
    expect(mocks.apiPost).not.toHaveBeenCalledWith("/rch/?action=update_visit", expect.anything());
  });

  it("creates the next ANC visit with Create new visit even before the next appointment date", async () => {
    const closed = requestRow({
      record: {
        id: 31,
        request_id: 4,
        anc_number: "Anc34",
        full_name: "tertr",
        visits: [visitRow({ id: 4, visit_number: 2, next_appointment_date: "2999-01-01" })],
      },
    });
    const opened = requestRow({
      record: {
        id: 31,
        request_id: 4,
        anc_number: "Anc34",
        full_name: "tertr",
        visits: [
          visitRow({ id: 4, visit_number: 2, next_appointment_date: "2999-01-01" }),
          visitRow({
            id: 5,
            visit_number: 3,
            visit_date: "2026-12-23",
            next_appointment_date: null,
          }),
        ],
      },
    });
    mocks.apiGet.mockResolvedValueOnce({ data: closed }).mockResolvedValue({ data: opened });
    renderAt("/doctor/rch/clinic/4/visits");

    fireEvent.click(await screen.findByRole("button", { name: /Create new visit/ }));
    // The next ANC visit is established with today as its visit date, even
    // though the next appointment date is far in the future.
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/rch/?action=add_visit", { id: 4 })
    );
    expect(await screen.findByText("ANC 3")).toBeInTheDocument();
    // ANC 2 is not reopened: it stays closed with its next appointment date.
    expect(mocks.apiPost).not.toHaveBeenCalledWith(
      "/rch/?action=update_visit",
      expect.anything()
    );
    expect(screen.getByText("Closed")).toBeInTheDocument();
  });

  it("reopens the closed visit for editing before the next appointment date", async () => {
    const closed = requestRow({
      record: {
        id: 31,
        request_id: 4,
        anc_number: "Anc34",
        full_name: "tertr",
        lmp: "2026-09-14",
        visits: [
          visitRow({
            id: 4,
            visit_number: 2,
            visit_date: "2026-12-21",
            next_appointment_date: "2999-01-01",
          }),
        ],
      },
    });
    const reopenedData = requestRow({
      record: {
        id: 31,
        request_id: 4,
        anc_number: "Anc34",
        full_name: "tertr",
        lmp: "2026-09-14",
        visits: [
          visitRow({
            id: 4,
            visit_number: 2,
            visit_date: "2026-12-21",
            next_appointment_date: null,
          }),
        ],
      },
    });
    mocks.apiGet.mockResolvedValueOnce({ data: closed }).mockResolvedValue({ data: reopenedData });
    renderAt("/doctor/rch/clinic/4/visits");

    fireEvent.click(await screen.findByRole("button", { name: /Open visit/ }));
    // Reopening clears the next appointment date on the server.
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/rch/?action=update_visit", {
        id: 4,
        visit_id: 4,
        reopen: true,
        next_appointment_date: null,
      })
    );
    // The visit is open again (no Closed badge) and the form shows the
    // visit-level fields with a blank next appointment date.
    expect(await screen.findByText("ANC 2")).toBeInTheDocument();
    for (const label of ["Visit date", "Gestational age (weeks)", "Next appointment date"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    // The visit date is the saved day and the gestational age is counted
    // from the Initial Antenatal record's LMP (14 weeks on 2026-12-21).
    expect(screen.getByLabelText("Visit date")).toHaveValue("2026-12-21");
    expect(screen.getByLabelText("Gestational age (weeks)")).toHaveValue(14);
    // The next appointment date stays blank until a new one is saved.
    expect(screen.getByLabelText("Next appointment date")).toHaveValue("");

    // A later visit date recounts the weeks from the LMP.
    fireEvent.change(screen.getByLabelText("Visit date"), { target: { value: "2026-12-28" } });
    expect(screen.getByLabelText("Gestational age (weeks)")).toHaveValue(15);
    fireEvent.change(screen.getByLabelText("Next appointment date"), { target: { value: "2999-02-01" } });

    fireEvent.click(screen.getByRole("button", { name: /Save visit/ }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=update_visit",
        expect.objectContaining({
          id: 4,
          visit_id: 4,
          reopen: true,
          visit_date: "2026-12-28",
          gestational_age_weeks: "15",
          next_appointment_date: "2999-02-01",
        })
      )
    );
  });

  it("does not open a new ANC visit by itself while the next appointment is pending", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestWithVisit({ next_appointment_date: "2020-01-01" }),
    });
    renderAt("/doctor/rch/clinic/4/visits");

    expect(await screen.findByRole("heading", { name: "ANC visits", level: 1 })).toBeInTheDocument();
    // Even on/after the next appointment day, the visit is only established
    // when staff open it.
    expect(screen.getByRole("button", { name: /Open visit/ })).toBeInTheDocument();
    expect(screen.queryByText("ANC 2")).not.toBeInTheDocument();
    expect(mocks.apiPost).not.toHaveBeenCalled();
  });

  it("keeps only one visit open at a time and locks closed visits", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          visits: [
            visitRow({ id: 11, visit_number: 1, next_appointment_date: "2027-01-05" }),
            visitRow({
              id: 12,
              visit_number: 2,
              next_appointment_date: "2027-02-05",
              blood_pressure: "118/74",
              weight_kg: 64,
              fundal_height: "22 cm",
            }),
          ],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/visits");

    expect(await screen.findByRole("heading", { name: "ANC visits", level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText("Closed")).toHaveLength(2);
    // ANC 2's visit date and next appointment are shown read-only.
    expect(screen.getByText("2026-12-21")).toBeInTheDocument();
    expect(screen.getByText("2027-02-05")).toBeInTheDocument();
    expect(screen.getByText(/This visit is closed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save & close visit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
    // The next appointment is in the future, so ANC 3 is opened on demand.
    expect(screen.getByRole("button", { name: /Open visit/ })).toBeInTheDocument();
  });

  it("closes the Initial Antenatal record once ANC 1 is closed", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          gravida: 7,
          para: 5,
          abortions: 2,
          living_children: 2,
          lmp: "2026-12-24",
          pregnancy_confirmation: "Positive",
          edd: "2027-01-29",
          gestational_age_weeks: 9,
          trimester: "first",
          pregnancy_type: "singleton",
          last_delivery_date: "2023-06-18",
          stillbirth_history: "None",
          previous_c_section: "No",
          previous_complications: "None",
          blood_pressure: "120/80",
          weight_kg: 80.2,
          height_cm: 230,
          temperature: 37,
          pulse: 120,
          muac: 22.5,
          visits: [visitRow({ next_appointment_date: "2027-01-05" })],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/initial");

    expect(await screen.findByRole("heading", { name: "Initial Antenatal record", level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/This Initial Antenatal record is closed/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save record/ })).not.toBeInTheDocument();
    for (const label of [
      "Gravida (G)",
      "Para (P)",
      "Abortions (A)",
      "Living children",
      "Last menstrual period (LMP)",
      "Pregnancy confirmation",
      "Expected delivery date (EDD)",
      "Gestational age (weeks)",
      "Trimester",
      "Pregnancy type",
      "Last delivery date",
      "Stillbirth history",
      "Previous caesarean section",
      "Previous complications",
    ]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("2023-06-18")).toBeInTheDocument();
    expect(screen.getByText("120/80")).toBeInTheDocument();
    // The other sections' saved information stays visible after closing.
    expect(screen.getByText("Vaginal bleeding")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Laboratory tests and screening" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Medication and preventive care" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Birth preparedness" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Health education and danger signs" })).toBeInTheDocument();
  });

  it("marks the Initial Antenatal record card as closed once ANC 1 is closed", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestWithVisit({ next_appointment_date: "2027-01-05" }),
    });
    renderAt("/doctor/rch/clinic/4");

    const initialLink = await screen.findByRole("link", { name: /Initial Antenatal record/ });
    expect(within(initialLink).getByText("Closed")).toBeInTheDocument();
  });

  it("lists every ANC visit record below the Initial Antenatal record", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          visits: [
            visitRow({
              id: 11,
              visit_number: 1,
              visit_date: "2026-12-21",
              next_appointment_date: "2027-01-05",
            }),
            visitRow({ id: 12, visit_number: 2, visit_date: "2027-01-05", next_appointment_date: null }),
          ],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4");

    const anc2 = await screen.findByRole("link", { name: /^ANC 2/ });
    const anc1 = screen.getByRole("link", { name: /^ANC 1/ });
    expect(anc2).toHaveAttribute("href", "/doctor/rch/clinic/4/anc/12");
    expect(anc1).toHaveAttribute("href", "/doctor/rch/clinic/4/anc/11");
    expect(anc2).toHaveClass("rch-details-link");
    // The open visit is listed first; the closed one carries the Closed badge.
    const visitRows = screen
      .getAllByRole("link")
      .filter((link) => /^ANC \d/.test(link.textContent ?? ""));
    expect(visitRows[0]).toHaveTextContent("ANC 2");
    expect(within(anc1).getByText("Closed")).toBeInTheDocument();
    expect(within(anc2).queryByText("Closed")).not.toBeInTheDocument();
  });

  it("shows an ANC visit record editable while the visit is open", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          blood_pressure: "120/80",
          visits: [
            visitRow({ id: 11, visit_number: 1, next_appointment_date: "2027-01-05" }),
            visitRow({ id: 12, visit_number: 2, visit_date: "2027-01-05", next_appointment_date: null }),
          ],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/anc/12");

    expect(await screen.findByRole("heading", { name: "ANC 2", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to RCH record/ })).toHaveAttribute(
      "href",
      "/doctor/rch/clinic/4"
    );
    // The visit's own dates are shown read-only.
    expect(screen.getByText("Visit date")).toBeInTheDocument();
    // The shared sections are editable, filled from the record.
    expect(screen.getByLabelText("Blood pressure")).toHaveValue("120/80");

    fireEvent.change(screen.getByLabelText("Fundal height"), { target: { value: "22 cm" } });
    fireEvent.click(screen.getByRole("button", { name: /Save record/ }));
    await waitFor(() => expect(mocks.apiPost).toHaveBeenCalled());
    const [url, payload] = mocks.apiPost.mock.calls[0];
    expect(url).toBe("/rch/?action=update_record");
    expect(payload).toEqual(expect.objectContaining({ id: 4, fundal_height: "22 cm" }));
    // The one-time baseline data is never rewritten from an ANC visit record.
    expect(payload).not.toHaveProperty("gravida");
    expect(payload).not.toHaveProperty("pregnancy_confirmation");
    expect(payload).not.toHaveProperty("trimester");
  });

  it("shows a closed ANC visit record read-only", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          blood_pressure: "120/80",
          visits: [
            visitRow({
              id: 11,
              visit_number: 1,
              visit_date: "2026-12-21",
              next_appointment_date: "2027-01-05",
            }),
          ],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/anc/11");

    expect(await screen.findByRole("heading", { name: "ANC 1", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save record/ })).not.toBeInTheDocument();
    // All the shared sections are shown read-only, like the Initial record.
    expect(screen.getByText("120/80")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Laboratory tests and screening" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Medication and preventive care" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Birth preparedness" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Health education and danger signs" })).toBeInTheDocument();
  });

  it("establishes the next ANC visit when Open visit is clicked", async () => {
    const closed = requestWithVisit({ next_appointment_date: "2020-01-01" });
    const opened = requestRow({
      record: {
        id: 31,
        request_id: 4,
        anc_number: "Anc34",
        full_name: "tertr",
        visits: [
          visitRow({ id: 11, visit_number: 1, next_appointment_date: "2020-01-01" }),
          visitRow({ id: 12, visit_number: 2, next_appointment_date: null }),
        ],
      },
    });
    mocks.apiGet.mockResolvedValueOnce({ data: closed }).mockResolvedValue({ data: opened });
    renderAt("/doctor/rch/clinic/4/visits");

    expect(await screen.findByRole("heading", { name: "ANC visits", level: 1 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Open visit/ }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/rch/?action=add_visit", { id: 4 })
    );
    expect(await screen.findByText("ANC 2")).toBeInTheDocument();
    for (const label of ["Visit date", "Gestational age (weeks)", "Next appointment date"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it("renders the labs and danger-signs forms", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    const labs = renderAt("/doctor/rch/clinic/4/labs");
    expect(await screen.findByRole("heading", { name: "Labs", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("HIV")).toBeInTheDocument();
    labs.unmount();

    renderAt("/doctor/rch/clinic/4/danger");
    expect(await screen.findByRole("heading", { name: "Danger signs", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Vaginal bleeding")).toBeInTheDocument();
    expect(screen.getByLabelText("Health education notes")).toBeInTheDocument();
  });

  it("edits the clinical assessment and healthcare worker sections", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          doctor_assessment: "Mild anaemia",
          referral_required: false,
          healthcare_worker_name: "Nurse Fatma",
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/clinical");

    expect(
      await screen.findByRole("heading", { name: "Clinical assessment and plan", level: 1 })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Doctor's assessment / diagnosis")).toHaveValue("Mild anaemia");
    expect(screen.getByLabelText("Healthcare worker name")).toHaveValue("Nurse Fatma");
    // Referral details appear only when a referral is required.
    expect(screen.queryByLabelText("Referral details")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Yes" }));
    fireEvent.change(screen.getByLabelText("Referral details"), {
      target: { value: "Refer to Mnazi Mmoja Hospital" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Save record/ }));
    await waitFor(() => expect(mocks.apiPost).toHaveBeenCalled());
    const [url, payload] = mocks.apiPost.mock.calls[0];
    expect(url).toBe("/rch/?action=update_record");
    expect(payload).toEqual(
      expect.objectContaining({
        id: 4,
        doctor_assessment: "Mild anaemia",
        referral_required: true,
        referral_details: "Refer to Mnazi Mmoja Hospital",
      })
    );
  });

  it("renders the coordinator section pages under the coordinator path", async () => {
    mocks.user.current = { id: 20, role: "coordinator" };
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/coordinator/rch/clinic/4/initial");

    expect(await screen.findByRole("heading", { name: "Initial Antenatal record", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to RCH record/ })).toHaveAttribute(
      "href",
      "/coordinator/rch/clinic/4"
    );
    expect(screen.getByLabelText("Gravida (G)")).toBeInTheDocument();
  });

  it("redirects an unknown section back to the clinic record", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/rch/clinic/4/unknown");
    expect(await screen.findByRole("heading", { name: "RCH record #4", level: 1 })).toBeInTheDocument();
  });

  it("opens the record directly under /admin/rch/:id for editing", async () => {
    mocks.user.current = { id: 1, role: "admin", first_name: "Admin", last_name: "User" };
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    const view = renderAt("/admin/rch/4");

    expect(await screen.findByRole("heading", { name: "RCH record #4", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Record details/ })).toHaveAttribute(
      "href",
      "/admin/rch/4/mchdetail"
    );
    // Section links stay under the direct admin record path.
    expect(screen.getByRole("link", { name: /Initial Antenatal record/ })).toHaveAttribute(
      "href",
      "/admin/rch/4/initial"
    );
    expect(screen.getByRole("link", { name: "Examination" })).toHaveAttribute(
      "href",
      "/admin/rch/4/exam"
    );
    view.unmount();

    renderAt("/admin/rch/4/exam");
    expect(await screen.findByRole("heading", { name: "Examination", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to RCH record/ })).toHaveAttribute(
      "href",
      "/admin/rch/4"
    );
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

describe("RCH clinic record section pages (open first visit)", () => {
  it("shows only the next appointment date on the open first visit even if stale data is stored", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        record: {
          id: 31,
          request_id: 4,
          anc_number: "Anc34",
          full_name: "tertr",
          visits: [
            visitRow({
              visit_date: "2026-12-21",
              gestational_age_weeks: "9",
              weight_kg: "80",
              blood_pressure: "120/80",
              fundal_height: "20 cm",
              fetal_heartbeat: "148 bpm",
              lab_results: "done",
              medication_given: "None",
              clinical_observations: "obs",
              healthcare_worker_name: "Dr X",
              healthcare_worker_signature: "sig",
              next_appointment_date: null,
            }),
          ],
        },
      }),
    });
    renderAt("/doctor/rch/clinic/4/visits");
    expect(await screen.findByRole("heading", { name: "ANC visits", level: 1 })).toBeInTheDocument();
    for (const label of [
      "Visit date",
      "Gestational age (weeks)",
      "Weight (kg)",
      "Blood pressure",
      "Fundal height",
      "Fetal heartbeat",
      "Laboratory results",
      "Medication given",
      "Clinical observations",
      "Healthcare worker name",
      "Healthcare worker signature",
    ]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(screen.getByLabelText("Next appointment date")).toBeInTheDocument();
  });
});
