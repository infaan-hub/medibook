import { badRequest, forbidden, notFound } from "@/lib/errors";
import { parse } from "@/validators/base";
import { ambulanceCreateSchema, ambulanceUpdateSchema } from "@/validators/ambulance";
import * as repo from "@/repositories/ambulance.repository";
import * as units from "@/repositories/ambulance-unit.repository";
import { prisma } from "@/lib/db";
import { notify, broadcastAmbulanceEvent } from "@/lib/notify";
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

export async function listAmbulanceRequests(user: AuthUser) {
  if (user.role === "patient") return repo.listAmbulanceForPatient(user.id);
  if (canManage(user)) return repo.listAmbulanceQueue();
  throw forbidden("You do not have access to ambulance requests.");
}

export async function getAmbulanceRequest(user: AuthUser, id: number) {
  const row = await repo.findAmbulanceById(id);
  if (!row) throw notFound("Ambulance request not found.");
  if (user.role === "patient" && row.patient_id !== user.id) throw forbidden("You do not have access to this request.");
  if (user.role === "patient" || canManage(user)) return row;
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
    broadcastAmbulanceEvent(updated, "ambulance.updated");
    return updated;
  }

  if (!canManage(user)) throw forbidden("You do not have access to this request.");

  const nextStatus = data.status ?? row.status;
  if (data.status && data.status !== row.status) {
    const allowed = ALLOWED[row.status];
    if (!allowed.includes(data.status)) {
      throw badRequest(`Cannot change ambulance request from ${row.status} to ${data.status}.`);
    }
  }

  const patch: any = {};
  if (data.status) patch.status = data.status;
  if (data.assigned_unit !== undefined) patch.assigned_unit = data.assigned_unit.trim();
  if (data.assigned_phone !== undefined) patch.assigned_phone = normalizePhone(data.assigned_phone);
  if (data.eta_minutes !== undefined) patch.eta_minutes = data.eta_minutes;
  if (data.cancelled_reason !== undefined) patch.cancelled_reason = data.cancelled_reason.trim();
  if (data.unit_id !== undefined) {
    if (data.unit_id === null) {
      patch.unit_id = null;
    } else {
      const unit = await units.findAmbulanceUnitById(data.unit_id);
      if (!unit) throw badRequest("Selected ambulance unit was not found.");
      patch.unit_id = unit.id;
      if (!patch.assigned_unit) patch.assigned_unit = [unit.name, unit.plate_number].filter(Boolean).join(" - ");
      if (!patch.assigned_phone) patch.assigned_phone = unit.phone || "";
      // mark unit unavailable when dispatched
      if ((data.status ?? row.status) === "dispatched" || data.status === "en_route") {
        await prisma.ambulanceUnit.update({ where: { id: unit.id }, data: { is_available: false } }).catch(() => {});
      }
    }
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

  broadcastAmbulanceEvent(updated, "ambulance.updated");
  return updated;
}
