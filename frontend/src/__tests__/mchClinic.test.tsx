/**
 * Patient MCH Clinic screen: the antenatal information is initialised from
 * the Initial Antenatal record and every ANC visit, and each ANC record can
 * be opened to read it.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  viewRchCard: vi.fn(),
  downloadRchCard: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("../api/client", () => ({ apiGet: mocks.apiGet }));
vi.mock("../api/reports", () => ({
  viewRchCard: mocks.viewRchCard,
  downloadRchCard: mocks.downloadRchCard,
}));
vi.mock("../state/app-context", () => ({ useToast: () => ({ notify: mocks.notify }) }));
vi.mock("../realtime/socket", () => ({ useRealtimeSync: vi.fn() }));

import { MchClinicScreen } from "../screens/mch-clinic";

const T0 = new Date("2026-12-21T09:00:00.000Z");

function requestFixture() {
  return {
    id: 4,
    status: "accepted",
    created_at: T0,
    record: {
      id: 31,
      anc_number: "Anc34",
      full_name: "Salma Juma",
      gravida: 7,
      blood_pressure: "120/80",
      visits: [
        {
          id: 11,
          visit_number: 1,
          visit_date: "2026-12-21",
          next_appointment_date: "2027-01-05",
        },
        { id: 12, visit_number: 2, visit_date: "2027-01-05", next_appointment_date: null },
      ],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.apiGet.mockResolvedValue({ data: [requestFixture()] });
});

describe("MchClinicScreen ANC records", () => {
  it("lists the Initial Antenatal record and every ANC visit, open visit first", async () => {
    render(<MchClinicScreen />);

    expect(
      await screen.findByRole("button", { name: /Initial Antenatal record/ })
    ).toBeInTheDocument();
    const anc2 = screen.getByRole("button", { name: /^ANC 2/ });
    const anc1 = screen.getByRole("button", { name: /^ANC 1/ });
    expect(anc2).toHaveAttribute("aria-expanded", "false");
    // The open visit (no next appointment date) is listed first.
    const visitButtons = screen
      .getAllByRole("button")
      .filter((button) => /^ANC \d/.test(button.textContent ?? ""));
    expect(visitButtons[0]).toBe(anc2);
    expect(anc1.textContent).toContain("Next appointment date");
  });

  it("opens each ANC record read-only, one at a time", async () => {
    render(<MchClinicScreen />);

    const initial = await screen.findByRole("button", { name: /Initial Antenatal record/ });
    fireEvent.click(initial);
    expect(initial).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Gravida (G)")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Laboratory tests and screening" })).toBeInTheDocument();

    const anc1 = screen.getByRole("button", { name: /^ANC 1/ });
    fireEvent.click(anc1);
    // Opening another record closes the previous one.
    expect(initial).toHaveAttribute("aria-expanded", "false");
    expect(anc1).toHaveAttribute("aria-expanded", "true");
    // The first ANC record only holds the next appointment date.
    expect(screen.getByText("Next appointment date")).toBeInTheDocument();
    expect(screen.getByText("2027-01-05")).toBeInTheDocument();

    const anc2 = screen.getByRole("button", { name: /^ANC 2/ });
    fireEvent.click(anc2);
    expect(anc1).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Gestational age (weeks)")).toBeInTheDocument();
    // The patient can only read: no Save record button is offered.
    expect(screen.queryByRole("button", { name: /Save record/ })).not.toBeInTheDocument();
  });
});
