/** Staff-facing patient directory (Physiotherapy Clinic child picker). */
import { handler, ok } from "@/lib/route";
import { forbidden, unauthorized } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as physiotherapy from "@/services/physiotherapy.service";

function assertStaff(user: AuthUser | null): asserts user is AuthUser {
  if (!user) throw unauthorized();
  if (!physiotherapy.isPhysiotherapyStaff(user)) {
    throw forbidden("Only doctors, coordinators and administrators can list patients.");
  }
}

export const maxDuration = 120;

export const GET = handler(async ({ req, user }) => {
  assertStaff(user);
  const qs = new URL(req.url).searchParams;
  const search = qs.get("search") ?? "";
  return ok(await physiotherapy.listPatients(search));
});
