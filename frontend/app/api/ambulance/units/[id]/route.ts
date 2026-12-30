import { handler, ok, readJson } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import { updateUnit } from "@/services/ambulance-unit.service";

export const PATCH = handler(async ({ req, params }) => {
  const user = await requireAuth(req);
  const id = Number((await params).id);
  const body = await readJson(req);
  const row = await updateUnit(user, id, body);
  return ok(row, "Ambulance unit updated.");
});
