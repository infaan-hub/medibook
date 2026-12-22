/**
 * /rch/:id/* record workspace:
 *  - lab: shows the mother information and each laboratory test with its
 *    status, and saves results/statuses;
 *  - med: ticked medication statuses are saved;
 *  - plan: referral choice reveals details and is saved;
 *  - doc: the healthcare worker name is prefilled from the account.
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

import { RchRecordScreen } from "../screens/rch-record";

function requestFixture(recordOverrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    patient_id: 7,
    patient: { first_name: "Salma", last_name: "Juma" },
    status: "accepted",
    record: {
      id: 31,
      anc_number: "ANC-2026-00042",
      full_name: "Salma Juma",
      phone: "+255777000111",
      blood_pressure: "112/70",
      lab_haemoglobin: 11.8,
      haemoglobin_status: "done",
      hiv: "Negative",
      hiv_status: "done",
      syphilis: "",
      syphilis_status: "not_done",
      blood_group: "O",
      rhesus_factor: "Positive",
      iron_supplements: "Not given",
      iptp_sp: "",
      tt_vaccination: "",
      other_medication: "",
      doctor_assessment: "",
      advice_health_education: "",
      referral_required: false,
      referral_details: null,
      next_anc_date: null,
      healthcare_worker_name: "Dr. Amina Hassan",
      professional_registration_number: "",
      clinical_notes: "",
      visits: [],
      ...recordOverrides,
    },
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/rch/:id/*" element={<RchRecordScreen />} />
        <Route path="/mch-clinic" element={<p>mch clinic home</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.current = { id: 5, role: "doctor", first_name: "Amina", last_name: "Hassan" };
  mocks.apiGet.mockResolvedValue({ data: requestFixture() });
  mocks.apiPost.mockResolvedValue({ data: requestFixture() });
});

describe("RchRecordScreen", () => {
  it("shows the mother information with the 6–9 section links on the record home", async () => {
    renderAt("/rch/7");

    expect(await screen.findByRole("heading", { name: "Salma Juma" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /6 · Laboratory/ })).toHaveAttribute("href", "/rch/7/lab");
    expect(screen.getByRole("link", { name: /7 · Medication/ })).toHaveAttribute("href", "/rch/7/med");
    expect(screen.getByRole("link", { name: /8 · Plan/ })).toHaveAttribute("href", "/rch/7/plan");
    expect(screen.getByRole("link", { name: /9 · Worker confirmation/ })).toHaveAttribute("href", "/rch/7/doc");
    // The mother's card is not repeated here: only a link to /rch/:id/mif.
    expect(screen.getByRole("link", { name: /Open mother card/ })).toHaveAttribute("href", "/rch/7/mif");
    expect(screen.queryByText("Residential address")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /6 · Laboratory/ })).toHaveTextContent("Filled");
  });

  it("opens the full mother information card at /rch/:id/mif", async () => {
    renderAt("/rch/7/mif");

    expect(await screen.findByRole("heading", { name: "Mother information card" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit mother information" })).toBeInTheDocument();
    expect(screen.getByText("Residential address")).toBeInTheDocument();
    expect(screen.queryByText("Gravida (G)")).not.toBeInTheDocument();
    expect(screen.queryByText("MUAC (cm)")).not.toBeInTheDocument();
  });

  it("swaps the 6–9 list for the MCH card once every section is filled", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestFixture({ iron_supplements: "Given", doctor_assessment: "Normal pregnancy" }),
    });

    renderAt("/rch/7");

    expect(await screen.findByRole("heading", { name: "Salma Juma" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open MCH card/ })).toHaveAttribute("href", "/rch/7/mch");
    expect(screen.queryByRole("link", { name: /6 · Laboratory/ })).not.toBeInTheDocument();
  });

  it("renders the MCH card with every section once filled", async () => {
    mocks.apiGet.mockResolvedValue({
      data: requestFixture({ iron_supplements: "Given", doctor_assessment: "Normal pregnancy" }),
    });

    renderAt("/rch/7/mch");

    expect(
      await screen.findByRole("heading", { name: "Clinic Maternal and Child Health (MCH) card" })
    ).toBeInTheDocument();
    expect(screen.getByText("Normal pregnancy")).toBeInTheDocument();
    expect(screen.getByText("Given")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View RCH4 card" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download RCH4 card" })).toBeInTheDocument();
  });

  it("keeps /rch/:id/mch on the hub until sections 6–9 are filled", async () => {
    renderAt("/rch/7/mch");

    expect(await screen.findByRole("heading", { name: "Salma Juma" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /6 · Laboratory/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "View RCH4 card" })).not.toBeInTheDocument();
  });

  it("shows the mother information and every laboratory test with its status", async () => {
    renderAt("/rch/7/lab");

    expect(await screen.findByRole("heading", { name: "Salma Juma" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Laboratory investigations" })).toBeInTheDocument();
    expect(screen.getByText(/Do not assume unperformed tests are negative/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("HIV")).toHaveValue("Negative"));
    expect(screen.getByLabelText("HIV status")).toHaveValue("done");
    expect(screen.getByLabelText("Syphilis status")).toHaveValue("not_done");
    expect(screen.getByLabelText("Laboratory haemoglobin")).toHaveValue(11.8);
    // "Not done" is offered, so an unperformed test never reads as negative.
    expect(
      within(screen.getByLabelText("Syphilis status")).getByRole("option", { name: "Not done" })
    ).toBeInTheDocument();
  });

  it("saves laboratory results and statuses", async () => {
    renderAt("/rch/7/lab");

    fireEvent.change(await screen.findByLabelText("HIV"), { target: { value: "Reactive" } });
    fireEvent.change(screen.getByLabelText("HIV status"), { target: { value: "pending" } });
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=update_record",
        expect.objectContaining({ id: 7, hiv: "Reactive", hiv_status: "pending" })
      )
    );
    expect(mocks.notify).toHaveBeenCalledWith("success", "RCH4 record saved.");
  });

  it("ticks medication statuses and saves them", async () => {
    renderAt("/rch/7/med");

    const iron = await screen.findByRole("group", { name: "Iron and folic acid" });
    await waitFor(() =>
      expect(within(iron).getByRole("button", { name: "Not given" })).toHaveAttribute("aria-pressed", "true")
    );
    fireEvent.click(within(iron).getByRole("button", { name: "Given" }));

    fireEvent.click(screen.getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=update_record",
        expect.objectContaining({ id: 7, iron_supplements: "Given" })
      )
    );
  });

  it("reveals referral details when a referral is required and saves the plan", async () => {
    renderAt("/rch/7/plan");

    fireEvent.change(await screen.findByLabelText(/Doctor's assessment/), {
      target: { value: "Moderate anaemia" },
    });
    fireEvent.click(screen.getByLabelText("Yes"));
    fireEvent.change(screen.getByLabelText(/Referral details/), {
      target: { value: "Refer to Mnazi Mmoja Hospital" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=update_record",
        expect.objectContaining({
          id: 7,
          doctor_assessment: "Moderate anaemia",
          referral_required: true,
          referral_details: "Refer to Mnazi Mmoja Hospital",
        })
      )
    );
  });

  it("prefills the healthcare worker name from the account and saves the confirmation", async () => {
    mocks.apiGet.mockResolvedValue({ data: requestFixture({ healthcare_worker_name: null }) });
    renderAt("/rch/7/doc");

    await waitFor(() =>
      expect(screen.getByLabelText("Healthcare worker name")).toHaveValue("Amina Hassan")
    );

    fireEvent.change(screen.getByLabelText("Professional registration number"), {
      target: { value: "ZN-12345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save record" }));

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith(
        "/rch/?action=update_record",
        expect.objectContaining({
          id: 7,
          healthcare_worker_name: "Amina Hassan",
          professional_registration_number: "ZN-12345",
        })
      )
    );
  });
});
