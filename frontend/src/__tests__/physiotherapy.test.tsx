/**
 * Physiotherapy Clinic screens:
 *  - the child's patient view lists her clinic records read-only;
 *  - the staff list opens a child under /doctor/physiotherapy/:id;
 *  - registration reuses an existing patient account;
 *  - the detail record saves the assessment and adds sub-records.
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
vi.mock("../realtime/socket", () => ({ useRealtimeSync: vi.fn() }));

import {
  PhysiotherapyDetailScreen,
  PhysiotherapyInfoScreen,
  PhysiotherapyListScreen,
  PhysiotherapyPatientScreen,
  PhysiotherapyRegisterScreen,
  PhysiotherapySubScreen,
} from "../screens/physiotherapy";

const T0 = new Date("2026-12-23T09:00:00.000Z");

function childRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    request_id: 9,
    patient_ref: "H-0007",
    full_name: "Baby Juma",
    sex: "female",
    chief_complaint: "Cannot walk without support",
    muscle_tone: "hypotonia",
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
    status: "accepted",
    created_at: T0,
    updated_at: T0,
    child: childRow(),
    ...overrides,
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/physiotherapy" element={<PhysiotherapyPatientScreen />} />
        <Route path="/physiotherapy/new" element={<PhysiotherapyRegisterScreen />} />
        <Route
          path="/physiotherapy/:id/info"
          element={<PhysiotherapyInfoScreen basePath="/physiotherapy" readOnly />}
        />
        <Route
          path="/physiotherapy/:id/:kind"
          element={<PhysiotherapySubScreen basePath="/physiotherapy" readOnly />}
        />
        <Route
          path="/doctor/physiotherapy"
          element={<PhysiotherapyListScreen basePath="/doctor/physiotherapy" />}
        />
        <Route
          path="/doctor/physiotherapy/:id"
          element={<PhysiotherapyDetailScreen basePath="/doctor/physiotherapy" />}
        />
        <Route
          path="/doctor/physiotherapy/:id/info"
          element={<PhysiotherapyInfoScreen basePath="/doctor/physiotherapy" />}
        />
        <Route
          path="/doctor/physiotherapy/:id/:kind"
          element={<PhysiotherapySubScreen basePath="/doctor/physiotherapy" />}
        />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.current = { id: 5, role: "doctor", first_name: "Amina", last_name: "Hassan" };
  mocks.apiGet.mockResolvedValue({ data: [] });
  mocks.apiPost.mockResolvedValue({ data: requestRow() });
});

describe("Physiotherapy Clinic", () => {
  it("shows the child's record read-only on the patient side", async () => {
    mocks.user.current = { id: 7, role: "patient" };
    mocks.apiGet.mockResolvedValue({
      data: [
        requestRow({
          child: childRow({
            plans: [{ id: 1, plan_number: "P-1", objectives: "Improve balance", status: "active" }],
          }),
        }),
      ],
    });
    renderAt("/physiotherapy");

    expect(await screen.findByText("My physiotherapy records")).toBeInTheDocument();
    // Minimized cards: only the summary and a detail link, no full data.
    expect(
      screen.getByRole("link", { name: /Child information and physiotherapy assessment/ })
    ).toHaveAttribute("href", "/physiotherapy/9/info");
    const planCard = screen.getByRole("link", { name: /Treatment plan/ });
    expect(planCard).toHaveAttribute("href", "/physiotherapy/9/plan");
    expect(within(planCard).getByText("P-1")).toBeInTheDocument();
    expect(screen.queryByText("Cannot walk without support")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  });

  it("opens the child information read-only for the patient", async () => {
    mocks.user.current = { id: 7, role: "patient" };
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/physiotherapy/9/info");

    expect(await screen.findByRole("heading", { name: "Child information", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Cannot walk without support")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save information/ })).not.toBeInTheDocument();
  });

  it("opens sub-records read-only for the patient", async () => {
    mocks.user.current = { id: 7, role: "patient" };
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        child: childRow({ plans: [{ id: 1, plan_number: "P-1", status: "active" }] }),
      }),
    });
    renderAt("/physiotherapy/9/plan");

    expect(await screen.findByRole("heading", { name: "Treatment plan", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("P-1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  });

  it("lists the clinic records and opens a child", async () => {
    mocks.apiGet.mockResolvedValue({ data: [requestRow()] });
    renderAt("/doctor/physiotherapy");

    const row = await screen.findByRole("link", { name: /Baby Juma/ });
    expect(row).toHaveAttribute("href", "/doctor/physiotherapy/9");
    expect(screen.getByRole("link", { name: /Register patient/ })).toHaveAttribute(
      "href",
      "/physiotherapy/new"
    );
  });

  it("registers a child on the existing patient account", async () => {
    mocks.apiGet.mockResolvedValue({
      data: [{ id: 7, first_name: "Salma", last_name: "Juma", username: "salma", phone: "0711222333", profile: { date_of_birth: "1996-04-11", gender: "female" } }],
    });
    renderAt("/physiotherapy/new");

    await screen.findByRole("option", { name: /Salma Juma/ });
    fireEvent.change(screen.getByLabelText("Existing patient account"), { target: { value: "7" } });
    // The hospital number, measurements and notes are filled later on the record.
    for (const label of ["Existing hospital number", "Weight (kg)", "Height / length (cm)", "Medical history", "Diagnosis"]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: /Register record/ }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/physiotherapy/?action=register",
        expect.objectContaining({ patient_id: "7", full_name: "Salma Juma" })
      )
    );
  });

  it("shows a pending record read-only with the Register button", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow({ status: "pending" }) });
    renderAt("/doctor/physiotherapy/9");

    expect(await screen.findByRole("heading", { name: "Baby Juma", level: 1 })).toBeInTheDocument();
    // Until the child is registered the information is read-only.
    expect(screen.queryByLabelText("Chief complaint")).not.toBeInTheDocument();
    expect(screen.getByText("Cannot walk without support")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Register patient" }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/physiotherapy/?action=accept", { id: 9 })
    );
  });

  it("moves the one-time information to its own page once saved", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({ child: childRow({ info_saved_at: T0.toISOString() }) }),
    });
    renderAt("/doctor/physiotherapy/9");

    const link = await screen.findByRole("link", { name: /Child information/ });
    expect(link).toHaveAttribute("href", "/doctor/physiotherapy/9/info");
    // Everything (one-time information and assessment) leaves the record
    // section after the first save.
    expect(screen.queryByLabelText("Child's full name")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Medical history")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Chief complaint")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save record/ })).not.toBeInTheDocument();
  });

  it("edits and saves the child information on its own page", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestRow({
        child: childRow({ info_saved_at: T0.toISOString(), parent_name: "Mama Juma" }),
      }),
    });
    renderAt("/doctor/physiotherapy/9/info");

    expect(await screen.findByRole("heading", { name: "Child information", level: 1 })).toBeInTheDocument();
    // The saved information fills the form after it loads.
    await waitFor(() => expect(screen.getByLabelText("Parent / guardian")).toHaveValue("Mama Juma"));
    fireEvent.change(screen.getByLabelText("Parent / guardian"), {
      target: { value: "Baba Juma" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save information/ }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/physiotherapy/?action=update_child",
        expect.objectContaining({ id: 9, parent_name: "Baba Juma" })
      )
    );
  });

  it("saves the assessment and adds a treatment plan on the record", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/physiotherapy/9");

    expect(await screen.findByRole("heading", { name: "Baby Juma", level: 1 })).toBeInTheDocument();
    // Wait for the record to fill the form before editing it.
    await waitFor(() =>
      expect(screen.getByLabelText("Chief complaint")).toHaveValue("Cannot walk without support")
    );
    // The attending physiotherapist and the sequential clinic number autofill.
    expect(screen.getByLabelText("Physiotherapist")).toHaveValue("Amina Hassan");
    expect(screen.getByLabelText("Registration number")).toHaveValue("PHY-2026-00009");
    fireEvent.change(screen.getByLabelText("Chief complaint"), {
      target: { value: "Weak legs" },
    });
    // The server marks the information as saved on the first save.
    mocks.apiPost.mockResolvedValue({
      data: requestRow({ child: childRow({ info_saved_at: T0.toISOString() }) }),
    });
    fireEvent.click(screen.getByRole("button", { name: /Save record/ }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/physiotherapy/?action=update_child",
        expect.objectContaining({
          id: 9,
          chief_complaint: "Weak legs",
          healthcare_worker_name: "Amina Hassan",
          professional_registration_number: "PHY-2026-00009",
        })
      )
    );
    // After saving, the section is replaced by the Child information card.
    expect(await screen.findByRole("link", { name: /Child information/ })).toBeInTheDocument();
    expect(screen.queryByLabelText("Chief complaint")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save record/ })).not.toBeInTheDocument();

    // Add a treatment plan through its sub-record section.
    // The treatment plan now only shows its IDs and a detail link.
    const planCard = screen.getByRole("link", { name: /Treatment plan/ });
    expect(planCard).toHaveAttribute("href", "/doctor/physiotherapy/9/plan");
    expect(within(planCard).getByText("No treatment plan yet")).toBeInTheDocument();
    expect(screen.queryByLabelText("Treatment objectives")).not.toBeInTheDocument();
    // Every sub-record section is now a summary card linking to its page.
    for (const [title, page] of [
      ["Session records", "sessions"],
      ["Progress monitoring", "progress"],
      ["Equipment and assistive devices", "equipment"],
      ["Appointments and referrals", "appointments"],
    ] as const) {
      const card = screen.getByRole("link", { name: new RegExp(title) });
      expect(card).toHaveAttribute("href", `/doctor/physiotherapy/9/${page}`);
      expect(card).toHaveClass("rch-details-link");
    }
    expect(screen.queryByLabelText("Session number")).not.toBeInTheDocument();
    // Complete care and Delete sit below the Appointments and referrals
    // section, with Delete below Complete care.
    const complete = screen.getByRole("button", { name: /Complete care/ });
    const remove = screen.getByRole("button", { name: /Delete/ });
    const appointments = screen.getByRole("link", { name: /Appointments and referrals/ });
    expect(appointments.compareDocumentPosition(complete) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(complete.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows every saved treatment plan on its own page and deletes one", async () => {
    const plan = {
      id: 1,
      plan_number: "PLAN-0001",
      clinical_diagnosis: "jjh",
      objectives: "gg",
      method: "postural_correction",
      frequency: 4,
      duration: 2,
      start_date: "2026-12-23T00:00:00.000Z",
      review_date: "2026-12-30T00:00:00.000Z",
      physiotherapist: "Feisal khamis",
      status: "active",
    };
    mocks.apiGet.mockResolvedValue({ data: requestRow({ child: childRow({ plans: [plan] }) }) });
    renderAt("/doctor/physiotherapy/9/plan");

    expect(await screen.findByRole("heading", { name: "Treatment plan", level: 1 })).toBeInTheDocument();
    // Every saved value is shown.
    for (const value of [
      "PLAN-0001",
      "jjh",
      "gg",
      "Postural correction",
      "2026-12-23",
      "2026-12-30",
      "Feisal khamis",
      "Active",
    ]) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
    // A new plan continues the sequence.
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    expect(screen.getByLabelText("Treatment plan ID")).toHaveValue("PLAN-0002");
    // The add form is shown above the saved plans.
    const addForm = screen.getByLabelText("Treatment plan ID");
    const savedPlan = screen.getByText("PLAN-0001");
    expect(addForm.compareDocumentPosition(savedPlan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/physiotherapy/?action=delete_sub", {
        id: 9,
        kind: "plan",
        sub_id: 1,
      })
    );
  });

  it("shows session records on their own page with continued numbering", async () => {
    const session = {
      id: 3,
      session_number: 2,
      session_date: "2026-12-22T00:00:00.000Z",
      treatment_performed: "Balance exercises",
      child_response: "good",
      attendance: "attended",
    };
    mocks.apiGet.mockResolvedValue({
      data: requestRow({ child: childRow({ sessions: [session] }) }),
    });
    renderAt("/doctor/physiotherapy/9/sessions");

    expect(await screen.findByRole("heading", { name: "Session records", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Balance exercises")).toBeInTheDocument();
    expect(screen.getByText("2026-12-22")).toBeInTheDocument();
    // The next session number follows the saved ones and the date is today.
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    expect(screen.getByLabelText("Session number")).toHaveValue(3);
    expect(screen.getByLabelText("Session date")).toHaveValue(
      new Date().toISOString().slice(0, 10)
    );
  });

  it("autofills the progress review date", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/physiotherapy/9/progress");

    expect(
      await screen.findByRole("heading", { name: "Progress monitoring", level: 1 })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    expect(screen.getByLabelText("Assessment date")).toHaveValue(
      new Date().toISOString().slice(0, 10)
    );
  });

  it("autofills the appointment therapist and referral department", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestRow() });
    renderAt("/doctor/physiotherapy/9/appointments");

    expect(
      await screen.findByRole("heading", { name: "Appointments and referrals", level: 1 })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    expect(screen.getByLabelText("Assigned therapist")).toHaveValue("Amina Hassan");
    expect(screen.getByLabelText("Referral department")).toHaveValue("Physiotherapy");
  });
});
