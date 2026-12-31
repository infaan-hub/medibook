import { badRequest, forbidden, notFound } from "@/lib/errors";
import { parse } from "@/validators/base";
import { ambulanceCreateSchema, ambulanceUpdateSchema } from "@/validators/ambulance";
import * as repo from "@/repositories/ambulance.repository";
import * as units from "@/repositories/ambulance-unit.repository";
import { prisma } from "@/lib/db";
import { notify, broadcastAmbulanceEvent } from "@/lib/notify";
import { haversineKm } from "@/lib/geo";
import type { AuthUser } from "@/lib/auth";
import type { AmbulanceRequestStatus } from "@prisma/client";

const OPEN_STATUSES: AmbulanceRequestStatus[] = [
  "requested",
  "dispatched",
  "en_route",
  "arrived",
  "transporting",
];

function canManage(user: AuthUser) {
  return user.role === "admin" || user.role === "coordinator";
}

async function assertDriverOwnsRequest(user: AuthUser, row: any) {
  if (user.role !== "driver") return false;
  const unit = await prisma.ambulanceUnit.findFirst({ where: { driver_user_id: user.id }, select: { id: true } });
  if (!unit || row.unit_id !== unit.id) throw forbidden("You do not have access to this dispatch.");
  return true;
}

function normalizePhone(v: string) {
  return v.trim();
}

export async function createAmbulanceRequest(user: AuthUser, body: unknown) {
  if (user.role !== "patient") throw forbidden("Only patients can request an ambulance.");
  const data = parse(ambulanceCreateSchema, body);

  // Prevent duplicate active requests (fast-track but no accidental double dispatch).
  const active = await prisma.ambulanceRequest.findFirst({
    where: { patient_id: user.id, status: { in: OPEN_STATUSES } },
    select: { id: true, status: true },
  });
  if (active) {
    throw badRequest("You already have an active ambulance request. Please wait for it to be completed or cancel it first.");
  }

  const row = await repo.createAmbulanceRequest({
    patient_id: user.id,
    emergency_type: data.emergency_type,
    notes: (data.notes || "").trim(),
    patient_count: data.patient_count ?? 1,
    contact_phone: normalizePhone(data.contact_phone || (user as any).phone || ""),
    pickup_latitude: data.pickup_latitude,
    pickup_longitude: data.pickup_longitude,
    pickup_address: (data.pickup_address || "").trim(),
  });

  // Notify coordinators/admins (best-effort).
  const staff = await prisma.user.findMany({
    where: { role: { in: ["admin", "coordinator"] }, is_active: true },
    select: { id: true },
  });
  await Promise.allSettled(
    staff.map((s) =>
      notify(
        s.id,
        "system",
        `Fast-track ambulance requested (${row.emergency_type.replace(/_/g, " ")}). Open Ambulance dispatch to assign a unit.`,
        null,
        "Ambulance request"
      )
    )
  );

  broadcastAmbulanceEvent(row, "ambulance.created");
  return row;
}

export async function listAmbulanceRequests(user: AuthUser, scope?: string) {
  if (user.role === "patient") return repo.listAmbulanceForPatient(user.id);
  if (canManage(user)) return repo.listAmbulanceQueue();
  if (user.role === "driver") {
    const unit = await prisma.ambulanceUnit.findFirst({ where: { driver_user_id: user.id }, select: { id: true } });
    const include = { patient: { select: { id: true, first_name: true, last_name: true, email: true, phone: true, profile_image_id: true } } } as const;

    // Pool: unassigned requests waiting for coordinator to assign a driver/unit.
    if (scope === "pool" || scope === "emergency") {
      return prisma.ambulanceRequest.findMany({
        where: { unit_id: null, status: "requested" },
        orderBy: { created_at: "desc" },
        include,
      }) as any;
    }

    // History: all requests/assigns (for tracking).
    if (scope === "history" || scope === "track") {
      return prisma.ambulanceRequest.findMany({
        orderBy: { created_at: "desc" },
        take: 200,
        include,
      }) as any;
    }

    // Mine/dispatches: requests assigned to this driver's unit.
    if (!unit) return [];
    return prisma.ambulanceRequest.findMany({
      where: { unit_id: unit.id },
      orderBy: [{ status: "asc" }, { created_at: "desc" }],
      include,
    }) as any;
  }
  throw forbidden("You do not have access to ambulance requests.");
}

export async function getAmbulanceRequest(user: AuthUser, id: number) {
  const row = await repo.findAmbulanceById(id);
  if (!row) throw notFound("Ambulance request not found.");
  if (user.role === "patient" && row.patient_id !== user.id) throw forbidden("You do not have access to this request.");
  if (user.role === "patient" || canManage(user)) return row;
  if (user.role === "driver") { await assertDriverOwnsRequest(user, row); return row; }
  throw forbidden("You do not have access to this request.");
}

const ALLOWED: Record<AmbulanceRequestStatus, AmbulanceRequestStatus[]> = {
  requested: ["dispatched", "cancelled"],
  dispatched: ["en_route", "cancelled"],
  en_route: ["arrived", "cancelled"],
  arrived: ["transporting", "completed", "cancelled"],
  transporting: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export async function updateAmbulanceRequest(user: AuthUser, id: number, body: unknown) {
  const row = await repo.findAmbulanceById(id);
  if (!row) throw notFound("Ambulance request not found.");
  const data = parse(ambulanceUpdateSchema, body);

  // Patient can only cancel their own active request.
  if (user.role === "patient") {
    if (row.patient_id !== user.id) throw forbidden("You do not have access to this request.");
    if (data.status && data.status !== "cancelled") throw forbidden("Patients can only cancel an ambulance request.");
    if (!data.status) throw badRequest("No changes.");
    if (!OPEN_STATUSES.includes(row.status)) throw badRequest("This request can no longer be cancelled.");
    const updated = await repo.updateAmbulanceRequest(id, {
      status: "cancelled",
      cancelled_reason: (data.cancelled_reason || "Cancelled by patient").trim(),
      completed_at: new Date(),
    });
    // Notify coordinators/admins that patient cancelled.
    const staff = await prisma.user.findMany({ where: { role: { in: ["admin", "coordinator"] }, is_active: true }, select: { id: true } });
    await Promise.allSettled(staff.map((s) => notify(s.id, "system", `Ambulance request #${updated.id} was cancelled by the patient.${updated.cancelled_reason ? ` Reason: ${updated.cancelled_reason}` : ""}`, null, "Ambulance cancelled")));
    // Also notify assigned driver if any.
    if ((updated as any).unit_id) {
      const unit = await units.findAmbulanceUnitById((updated as any).unit_id);
      const driverId = (unit as any)?.driver_user_id;
      if (driverId) await notify(driverId, "system", `Ambulance request #${updated.id} was cancelled by the patient.`, null, "Ambulance cancelled").catch(() => {});
    }
    broadcastAmbulanceEvent(updated, "ambulance.updated");
    return updated;
  }

  const isDriver = user.role === "driver";
  if (isDriver) {
    await assertDriverOwnsRequest(user, row);
    // drivers can only progress status + update ETA; no reassignment/cancel-as-staff
    if (data.assigned_unit !== undefined || data.assigned_phone !== undefined || data.unit_id !== undefined || data.cancelled_reason !== undefined) {
      throw forbidden("Drivers can only update status and ETA.");
    }
  } else if (!canManage(user)) {
    throw forbidden("You do not have access to this request.");
  }

  const nextStatus = data.status ?? row.status;
  if (data.status && data.status !== row.status) {
    const allowed = ALLOWED[row.status];
    if (!allowed.includes(data.status)) {
      throw badRequest(`Cannot change ambulance request from ${row.status} to ${data.status}.`);
    }
    if (isDriver && ["cancelled"].includes(data.status)) {
      throw forbidden("Drivers cannot cancel dispatches.");
    }
  }

  const patch: any = {};
  if (data.status) patch.status = data.status;
  if (data.assigned_unit !== undefined) patch.assigned_unit = data.assigned_unit.trim();
  if (data.assigned_phone !== undefined) patch.assigned_phone = normalizePhone(data.assigned_phone);
  if (data.eta_minutes !== undefined) patch.eta_minutes = data.eta_minutes;
  if (data.cancelled_reason !== undefined) patch.cancelled_reason = data.cancelled_reason.trim();
  let assignedDriverUserId: number | null = null;
  if (data.unit_id !== undefined) {
    if (data.unit_id === null) {
      patch.unit_id = null;
    } else {
      const unit = await units.findAmbulanceUnitById(data.unit_id);
      if (!unit) throw badRequest("Selected ambulance unit was not found.");
      patch.unit_id = unit.id;
      assignedDriverUserId = (unit as any).driver_user_id ?? null;
      if (!patch.assigned_unit) patch.assigned_unit = [unit.name, unit.plate_number].filter(Boolean).join(" - ");
      if (!patch.assigned_phone) patch.assigned_phone = unit.phone || "";
      // mark unit unavailable when dispatched
      if ((data.status ?? row.status) === "dispatched" || data.status === "en_route") {
        await prisma.ambulanceUnit.update({ where: { id: unit.id }, data: { is_available: false } }).catch(() => {});
      }
    }
  } else if ((row as any).unit_id) {
    const unit = await units.findAmbulanceUnitById((row as any).unit_id);
    assignedDriverUserId = (unit as any)?.driver_user_id ?? null;
  }
  // release unit when completed/cancelled
  if ((data.status === "completed" || data.status === "cancelled") && (row as any).unit_id) {
    await prisma.ambulanceUnit.update({ where: { id: (row as any).unit_id }, data: { is_available: true } }).catch(() => {});
  }

  const now = new Date();
  if (data.status === "dispatched") patch.dispatched_at = row.dispatched_at ?? now;
  if (data.status === "arrived") patch.arrived_at = row.arrived_at ?? now;
  if (data.status === "completed" || data.status === "cancelled") patch.completed_at = row.completed_at ?? now;
  if (data.status === "dispatched" && !patch.assigned_unit && !row.assigned_unit) {
    // allow dispatch without unit name, but prefer having it
  }

  if (Object.keys(patch).length === 0) throw badRequest("No changes.");
  const updated = await repo.updateAmbulanceRequest(id, patch);

  // Notify patient about status/assignment changes.
  const statusMsg: Record<string, string> = {
    dispatched: `Your ambulance has been dispatched${updated.assigned_unit ? ` (${updated.assigned_unit})` : ""}${updated.eta_minutes != null ? `, ETA ~${updated.eta_minutes} min` : ""}.`,
    en_route: "Your ambulance is on the way.",
    arrived: "Your ambulance has arrived at the pickup location.",
    transporting: "You are being transported. Stay safe.",
    completed: "Your ambulance request has been completed.",
    cancelled: `Your ambulance request was cancelled.${updated.cancelled_reason ? ` Reason: ${updated.cancelled_reason}` : ""}`,
  };
  if (data.status && statusMsg[data.status]) {
    await notify(updated.patient_id, "system", statusMsg[data.status], null, "Ambulance update").catch(() => {});
  }

  // Notify assigned driver when coordinator assigns/dispatches or updates.
  if (assignedDriverUserId) {
    if (data.status === "dispatched" || (data.unit_id !== undefined && data.unit_id !== null)) {
      await notify(assignedDriverUserId, "system", `New ambulance dispatch assigned to you (#${updated.id}, ${String(updated.emergency_type).replace(/_/g, " ")}). Open Dispatches to view route and details.`, null, "Ambulance assigned").catch(() => {});
    } else if (data.status === "cancelled") {
      await notify(assignedDriverUserId, "system", `Ambulance request #${updated.id} was cancelled.`, null, "Ambulance cancelled").catch(() => {});
    }
  }

  // If cancelled by staff/driver, notify coordinators/admins.
  if (data.status === "cancelled") {
    const staff = await prisma.user.findMany({ where: { role: { in: ["admin", "coordinator"] }, is_active: true }, select: { id: true } });
    await Promise.allSettled(staff.map((s) => notify(s.id, "system", `Ambulance request #${updated.id} was cancelled.${updated.cancelled_reason ? ` Reason: ${updated.cancelled_reason}` : ""}`, null, "Ambulance cancelled")));
  }

  broadcastAmbulanceEvent(updated, "ambulance.updated");
  return updated;
}

export async function updateDriverLocation(user: AuthUser, body: unknown) {
  if (user.role !== "driver") throw forbidden("Only drivers can update location.");
  const b = (body ?? {}) as Record<string, unknown>;
  const latitude = Number(b.latitude);
  const longitude = Number(b.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw badRequest("Valid latitude and longitude are required.");
  }
  const unit = await prisma.ambulanceUnit.findFirst({ where: { driver_user_id: user.id } });
  if (!unit) throw notFound("No ambulance unit assigned to this driver.");

  const updated = await prisma.ambulanceUnit.update({
    where: { id: unit.id },
    data: { current_latitude: latitude, current_longitude: longitude, location_updated_at: new Date() },
  });

  // Auto-update ETA for active dispatched/en_route requests for this unit
  const active = await prisma.ambulanceRequest.findMany({
    where: { unit_id: unit.id, status: { in: ["dispatched", "en_route"] } },
    select: { id: true, pickup_latitude: true, pickup_longitude: true, patient_id: true, status: true },
  });
  const SPEED_KMH = 30; // urban assumption
  for (const r of active) {
    const km = haversineKm({ latitude, longitude }, { latitude: r.pickup_latitude, longitude: r.pickup_longitude });
    const eta = Math.max(1, Math.round(((km ?? 0) / SPEED_KMH) * 60));
    await prisma.ambulanceRequest.update({ where: { id: r.id }, data: { eta_minutes: eta } }).catch(() => {});
    broadcastAmbulanceEvent({ id: r.id, patient_id: r.patient_id, status: r.status }, "ambulance.updated");
  }

  return { ...updated, active_dispatches: active.length };
}

export async function getDriverUnit(user: AuthUser) {
  if (user.role !== "driver") throw forbidden("Only drivers can access this.");
  const unit = await prisma.ambulanceUnit.findFirst({ where: { driver_user_id: user.id } });
  if (!unit) throw notFound("No ambulance unit assigned to this driver.");
  return unit;
}
