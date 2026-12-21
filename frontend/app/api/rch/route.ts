import { handler, ok, created, badRequest, intParam, readJson } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import * as rch from "@/services/rch.service";

export const maxDuration = 120;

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
    if (id === null) throw badRequest("Invalid RCH request id.");
    return ok(await rch.getRchRequest(user, id));
  }
  const status = qs.get("status") ?? undefined;
  const patient = qs.get("patient");
  const patientId = patient ? intParam(patient) : null;
  if (patient && patientId === null) throw badRequest("Invalid patient id.");
  return ok(
    await rch.listRchRequests(user, {
      status,
      patient_id: patientId ?? undefined,
    })
  );
});

export const POST = handler(async ({ req, user }) => {
  assertAuth(user);
  const body = ((await readJson(req)) as any) ?? {};
  const queryAction = new URL(req.url).searchParams.get("action");
  const action = String(body?.action ?? queryAction ?? "create");

  if (action === "create") {
    return created(await rch.createRchRequest(user, body));
  }
  if (action === "register") {
    return created(await rch.registerRchPatient(user, body));
  }
  if (action === "accept" || action === "assign") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing RCH request id.");
    return ok(await rch.acceptRchRequest(user, id, body));
  }
  if (action === "update_record" || action === "save_record") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing RCH request id.");
    return ok(await rch.updateRchRecord(user, id, body));
  }
  if (action === "add_visit") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing RCH request id.");
    return ok(await rch.addRchVisit(user, id, body));
  }
  if (action === "update_visit") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing RCH request id.");
    return ok(await rch.updateRchVisit(user, id, body));
  }
  if (action === "delete_visit") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing RCH request id.");
    return ok(await rch.deleteRchVisit(user, id, body));
  }
  if (action === "complete") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing RCH request id.");
    return ok(await rch.completeRchRequest(user, id));
  }
  if (action === "delete") {
    const id = parseId(body?.id ?? body?.request_id);
    if (id === null) throw badRequest("Missing RCH request id.");
    return ok(await rch.deleteRchRequest(user, id));
  }
  throw badRequest("Unknown action.");
});
