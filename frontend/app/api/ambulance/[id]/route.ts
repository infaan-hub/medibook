import { handler, ok, readJson } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import { getAmbulanceRequest, updateAmbulanceRequest } from "@/services/ambulance.service";

function serialize(row: any) {
  return {
    id: row.id,
    emergency_type: row.emergency_type,
    notes: row.notes,
    patient_count: row.patient_count,
    contact_phone: row.contact_phone,
    pickup_latitude: row.pickup_latitude,
    pickup_longitude: row.pickup_longitude,
    pickup_address: row.pickup_address,
    status: row.status,
    requested_at: row.requested_at,
    dispatched_at: row.dispatched_at,
    arrived_at: row.arrived_at,
    completed_at: row.completed_at,
    cancelled_reason: row.cancelled_reason,
    assigned_unit: row.assigned_unit,
    assigned_phone: row.assigned_phone,
    eta_minutes: row.eta_minutes,
    created_at: row.created_at,
    updated_at: row.updated_at,
    patient: row.patient?.id ?? row.patient_id,
    patient_name: row.patient ? `${row.patient.first_name} ${row.patient.last_name}`.trim() : "",
    patient_email: row.patient?.email ?? "",
    patient_phone: row.patient?.phone ?? "",
  };
}

export const GET = handler(async ({ req, params }) => {
  const user = await requireAuth(req);
  const id = Number((await params).id);
  const row = await getAmbulanceRequest(user, id);
  return ok(serialize(row));
});

export const PATCH = handler(async ({ req, params }) => {
  const user = await requireAuth(req);
  const id = Number((await params).id);
  const body = await readJson(req);
  const row = await updateAmbulanceRequest(user, id, body);
  return ok(serialize(row), "Ambulance request updated.");
});
