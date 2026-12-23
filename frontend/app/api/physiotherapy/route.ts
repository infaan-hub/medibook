import { handler, ok, created, badRequest, intParam, readJson } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as physiotherapy from "@/services/physiotherapy.service";

export const maxDuration = 120;
// Clinical data is never cached at the edge: every response is per-user and
// can change at any moment.
export const dynamic = "force-dynamic";

function assertAuth(user: AuthUser | null): asserts user is AuthUser {
  if (!user) throw unauthorized();
}

function parseId(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const id = intParam(String(value));
  return id !== null && id > 0 ? id : null;
}

export const GET = handler(async ({ req, user }) => {
  assertAuth(user);
  const qs = new URL(req.url).searchParams;
  const idParam = qs.get("id");
  if (idParam !== null && idParam !== "") {
    const id = intParam(idParam);
    if (id === null) throw badRequest("Invalid physiotherapy record id.");
    return ok(await physiotherapy.getPhysiotherapyRequest(user, id));
  }
  const status = qs.get("status") ?? undefined;
  const patient = qs.get("patient");
  const patientId = patient ? intParam(patient) : null;
  if (patient && patientId === null) throw badRequest("Invalid patient id.");
  return ok(
    await physiotherapy.listPhysiotherapyRequests(user, {
      status,
      patient_id: patientId ?? undefined,
    })
  );
});

export const POST = handler(async ({ req, user }) => {
  assertAuth(user);
  const body = ((await readJson(req)) as any) ?? {};
  const queryAction = new URL(req.url).searchParams.get("action");
  const action = String(body?.action ?? queryAction ?? "register");

  if (action === "register" || action === "create") {
    return created(await physiotherapy.registerPhysiotherapyChild(user, body));
  }
  if (action === "accept" || action === "assign") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing physiotherapy record id.");
    return ok(await physiotherapy.acceptPhysiotherapyRequest(user, id, body));
  }
  if (action === "update_child" || action === "save_child") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing physiotherapy record id.");
    return ok(await physiotherapy.updatePhysiotherapyChild(user, id, body));
  }
  if (action === "add_sub") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing physiotherapy record id.");
    return ok(await physiotherapy.addPhysiotherapySubRecord(user, id, body?.kind, body));
  }
  if (action === "update_sub") {
    const id = parseId(body?.id ?? body?.request_id);
    const subId = parseId(body?.sub_id ?? body?.record_id);
    if (id === null) throw badRequest("Missing physiotherapy record id.");
    if (subId === null) throw badRequest("Missing physiotherapy sub-record id.");
    return ok(await physiotherapy.updatePhysiotherapySubRecord(user, id, body?.kind, subId, body));
  }
  if (action === "delete_sub") {
    const id = parseId(body?.id ?? body?.request_id);
    const subId = parseId(body?.sub_id ?? body?.record_id);
    if (id === null) throw badRequest("Missing physiotherapy record id.");
    if (subId === null) throw badRequest("Missing physiotherapy sub-record id.");
    return ok(await physiotherapy.deletePhysiotherapySubRecord(user, id, body?.kind, subId));
  }
  if (action === "complete") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing physiotherapy record id.");
    return ok(await physiotherapy.completePhysiotherapyRequest(user, id));
  }
  if (action === "delete") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing physiotherapy record id.");
    return ok(await physiotherapy.deletePhysiotherapyRequest(user, id));
  }
  throw badRequest("Unknown action.");
});
