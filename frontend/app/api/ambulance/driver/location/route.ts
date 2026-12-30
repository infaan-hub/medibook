import { handler, ok, readJson } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import { getDriverUnit, updateDriverLocation } from "@/services/ambulance.service";

export const GET = handler(async ({ req }) => {
  const user = await requireAuth(req);
  const unit = await getDriverUnit(user);
  return ok(unit);
});

export const POST = handler(async ({ req }) => {
  const user = await requireAuth(req);
  const body = await readJson(req);
  const unit = await updateDriverLocation(user, body);
  return ok({ id: unit.id, current_latitude: unit.current_latitude, current_longitude: unit.current_longitude, location_updated_at: unit.location_updated_at, active_dispatches: (unit as any).active_dispatches ?? 0 }, "Location updated.");
});
