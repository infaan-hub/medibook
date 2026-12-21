import { describe, it, expect } from "vitest";
import {
  DOCTOR_ONBOARDING_PATH,
  doctorOnboardingAllowed,
  doctorOnboardingIncomplete,
  homeForRole,
  launchPath,
  roleOwnsPath,
} from "../components/guards";

describe("role isolation rules", () => {
  const patient = { role: "patient" as const, is_superuser: false };
  const doctor = { role: "doctor" as const, is_superuser: false };
  const admin = { role: "admin" as const, is_superuser: true };
  const staffAdmin = { role: "admin" as const, is_superuser: false };
  const coordinator = { role: "coordinator" as const, is_superuser: false };

  it("homes each role to its own dashboard only", () => {
    expect(homeForRole(patient)).toBe("/dashboard");
    expect(homeForRole(doctor)).toBe("/doctor/dashboard");
    expect(homeForRole(admin)).toBe("/admin");
    expect(homeForRole(coordinator)).toBe("/coordinator/dashboard");
    // Non-superuser admin never lands in patient /dashboard (avoids redirect loops).
    expect(homeForRole(staffAdmin)).toBe("/profile");
  });

  it("keeps /admin paths superuser-admin only", () => {
    expect(roleOwnsPath("/admin", admin)).toBe(true);
    expect(roleOwnsPath("/admin/users", admin)).toBe(true);
    expect(roleOwnsPath("/admin", doctor)).toBe(false);
    expect(roleOwnsPath("/admin", patient)).toBe(false);
    expect(roleOwnsPath("/admin", staffAdmin)).toBe(false);
  });

  it("keeps /doctor/* paths doctor-only", () => {
    expect(roleOwnsPath("/doctor/dashboard", doctor)).toBe(true);
    expect(roleOwnsPath("/doctor/personal", doctor)).toBe(true);
    expect(roleOwnsPath("/doctor/dashboard", patient)).toBe(false);
    expect(roleOwnsPath("/doctor/dashboard", admin)).toBe(false);
  });

  it("keeps coordinator tools isolated to system coordinators", () => {
    for (const path of ["/coordinator/dashboard", "/coordinator/doctors", "/coordinator/appointment", "/coordinator/emergency", "/coordinator/patient"]) {
      expect(roleOwnsPath(path, coordinator)).toBe(true);
      expect(roleOwnsPath(path, patient)).toBe(false);
      expect(roleOwnsPath(path, doctor)).toBe(false);
      expect(roleOwnsPath(path, admin)).toBe(false);
    }
  });

  it("keeps patient booking/search paths patient-only", () => {
    for (const path of ["/dashboard", "/doctors", "/booking/1", "/appointments", "/settings"]) {
      expect(roleOwnsPath(path, patient)).toBe(true);
      expect(roleOwnsPath(path, doctor)).toBe(false);
      expect(roleOwnsPath(path, admin)).toBe(false);
    }
  });

  it("opens the MCH Clinic screens to every signed-in role (patients request for themselves; staff register for a chosen patient)", () => {
    for (const path of ["/mch-clinic", "/mch-clinic/request", "/mch-clinic/success"]) {
      for (const user of [patient, doctor, admin, coordinator]) {
        expect(roleOwnsPath(path, user)).toBe(true);
      }
    }
  });

  it("allows every role to open appointment details while keeping lists patient-only", () => {
    for (const path of ["/appointments/119", "/appointments/119/"]) {
      expect(roleOwnsPath(path, patient)).toBe(true);
      expect(roleOwnsPath(path, doctor)).toBe(true);
      expect(roleOwnsPath(path, admin)).toBe(true);
    }
    expect(roleOwnsPath("/appointments", doctor)).toBe(false);
    expect(roleOwnsPath("/appointments/119/reschedule", doctor)).toBe(false);
    expect(roleOwnsPath("/appointments/not-an-id", doctor)).toBe(false);
  });

  it("allows shared areas for every signed-in role", () => {
    for (const path of ["/profile", "/notifications", "/specialties", "/blog"]) {
      expect(roleOwnsPath(path, patient)).toBe(true);
      expect(roleOwnsPath(path, doctor)).toBe(true);
      expect(roleOwnsPath(path, admin)).toBe(true);
    }
  });
});

describe("launchPath (root route destination)", () => {
  const patient = { role: "patient" as const, is_superuser: false };
  const doctor = { role: "doctor" as const, is_superuser: false };
  const admin = { role: "admin" as const, is_superuser: true };
  const coordinator = { role: "coordinator" as const, is_superuser: false };

  it("keeps the splash while the session boot probe is running", () => {
    expect(launchPath("booting", null, true)).toBeNull();
    expect(launchPath("booting", patient, false)).toBeNull();
  });

  it("sends a signed-in user straight to their own home — never onboarding", () => {
    expect(launchPath("authed", patient, true)).toBe("/dashboard");
    expect(launchPath("authed", doctor, true)).toBe("/doctor/dashboard");
    expect(launchPath("authed", admin, true)).toBe("/admin");
    expect(launchPath("authed", coordinator, true)).toBe("/coordinator/dashboard");
    // A live session wins even on a first-ever visit (shared link + auto-login).
    expect(launchPath("authed", patient, false)).toBe("/dashboard");
  });

  it("sends a first-ever visitor to the onboarding carousel", () => {
    expect(launchPath("guest", null, false)).toBe("/onboarding");
  });

  it("sends a returning signed-out visitor to login", () => {
    expect(launchPath("guest", null, true)).toBe("/login");
  });
});

describe("doctor first-login setup gate", () => {
  const incompleteDoctor = {
    role: "doctor" as const,
    is_superuser: false,
    doctor_onboarding_completed: false,
  };
  const readyDoctor = {
    role: "doctor" as const,
    is_superuser: false,
    doctor_onboarding_completed: true,
  };
  // Patient/legacy payloads carry no flag at all — nothing extra is enforced.
  const legacyDoctor = { role: "doctor" as const, is_superuser: false };
  const patient = { role: "patient" as const, is_superuser: false };

  it("treats only an explicit server-side false as unfinished", () => {
    expect(doctorOnboardingIncomplete(incompleteDoctor)).toBe(true);
    expect(doctorOnboardingIncomplete(readyDoctor)).toBe(false);
    expect(doctorOnboardingIncomplete(legacyDoctor)).toBe(false);
    expect(doctorOnboardingIncomplete(patient)).toBe(false);
  });

  it("homes an unfinished doctor to the setup flow, a finished one to the dashboard", () => {
    expect(homeForRole(incompleteDoctor)).toBe(DOCTOR_ONBOARDING_PATH);
    expect(homeForRole(readyDoctor)).toBe("/doctor/dashboard");
    expect(homeForRole(legacyDoctor)).toBe("/doctor/dashboard");
  });

  it("lets an unfinished doctor reach only the flow and its helper screens", () => {
    expect(doctorOnboardingAllowed(DOCTOR_ONBOARDING_PATH)).toBe(true);
    expect(doctorOnboardingAllowed("/doctor/personal")).toBe(true);
    expect(doctorOnboardingAllowed("/notifications")).toBe(true);
    expect(doctorOnboardingAllowed("/profile")).toBe(true);

    expect(doctorOnboardingAllowed("/doctor/dashboard")).toBe(false);
    expect(doctorOnboardingAllowed("/doctor/availability")).toBe(false);
    expect(doctorOnboardingAllowed("/doctors")).toBe(false);
    expect(doctorOnboardingAllowed("/")).toBe(false);
  });

  it("keeps role ownership unchanged — the gate never widens access", () => {
    expect(roleOwnsPath("/doctor/dashboard", incompleteDoctor)).toBe(true);
    expect(roleOwnsPath("/doctor/dashboard", patient)).toBe(false);
  });
});
