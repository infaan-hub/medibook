/** Staff-facing patient directory (RCH register form picker). */
import { handler, ok } from "@/lib/route";
import { forbidden, unauthorized } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as rch from "@/services/rch.service";

function assertStaff(user: AuthUser | null): asserts user is AuthUser {
  if (!user) throw unauthorized();
  if (!rch.isRchStaff(user)) throw forbidden("Only doctors, coordinators and administrators can list patients.");
}

export const maxDuration = 120;

export const GET = handler(async ({ req, user }) => {
  assertStaff(user);
  const qs = new URL(req.url).searchParams;
  const search = qs.get("search") ?? "";
  return ok(await rch.listPatients(search));
});
