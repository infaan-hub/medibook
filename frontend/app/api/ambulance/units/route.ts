import { handler, ok, created, readJson } from "@/lib/route";
import { requireAuth } from "@/lib/auth";
import { createUnit, listUnits } from "@/services/ambulance-unit.service";

export const GET = handler(async ({ req }) => {
  const user = await requireAuth(req);
  const url = new URL(req.url);
  const onlyAvailable = url.searchParams.get("available") === "1";
  const rows = await listUnits(user, onlyAvailable);
  return ok(rows);
});

export const POST = handler(async ({ req }) => {
  const user = await requireAuth(req);
  const body = await readJson(req);
  const row = await createUnit(user, body);
  return created(row, "Ambulance unit created.");
});
