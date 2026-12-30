import { badRequest, forbidden, notFound } from "@/lib/errors";
import { parse } from "@/validators/base";
import { ambulanceUnitPatchSchema, ambulanceUnitSchema } from "@/validators/ambulance-unit";
import * as repo from "@/repositories/ambulance-unit.repository";
import { prisma } from "@/lib/db";
import type { AuthUser } from "@/lib/auth";

function assertAdmin(user: AuthUser) {
  if (user.role !== "admin") throw forbidden("Only admins can manage ambulance units.");
}

export async function listUnits(user: AuthUser, onlyAvailable = false) {
  if (!["admin", "coordinator"].includes(user.role)) throw forbidden("Not allowed.");
  return repo.listAmbulanceUnits(onlyAvailable);
}

async function resolveDriverUser(driver_user_id: number | null | undefined) {
  if (driver_user_id === undefined) return undefined;
  if (driver_user_id === null) return null;
  const u = await prisma.user.findUnique({ where: { id: driver_user_id }, select: { id: true, role: true } });
  if (!u || u.role !== "driver") throw badRequest("Selected driver user was not found.");
  return u.id;
}

export async function createUnit(user: AuthUser, body: unknown) {
  assertAdmin(user);
  const data = parse(ambulanceUnitSchema, body);
  const driverId = await resolveDriverUser(data.driver_user_id);
  return repo.createAmbulanceUnit({
    name: data.name.trim(),
    plate_number: (data.plate_number || "").trim(),
    driver_name: (data.driver_name || "").trim(),
    phone: (data.phone || "").trim(),
    unit_type: data.unit_type || "basic",
    base_name: (data.base_name || "").trim(),
    latitude: data.latitude ?? null,
    longitude: data.longitude ?? null,
    is_active: data.is_active ?? true,
    is_available: data.is_available ?? true,
    ...(driverId !== undefined ? { driver_user_id: driverId } : {}),
  } as any);
}

export async function updateUnit(user: AuthUser, id: number, body: unknown) {
  assertAdmin(user);
  const existing = await repo.findAmbulanceUnitById(id);
  if (!existing) throw notFound("Ambulance unit not found.");
  const data = parse(ambulanceUnitPatchSchema, body);
  const patch: any = {};
  if (data.name !== undefined) patch.name = data.name.trim();
  if (data.plate_number !== undefined) patch.plate_number = data.plate_number.trim();
  if (data.driver_name !== undefined) patch.driver_name = data.driver_name.trim();
  if (data.phone !== undefined) patch.phone = data.phone.trim();
  if (data.unit_type !== undefined) patch.unit_type = data.unit_type;
  if (data.base_name !== undefined) patch.base_name = data.base_name.trim();
  if (data.latitude !== undefined) patch.latitude = data.latitude;
  if (data.longitude !== undefined) patch.longitude = data.longitude;
  if (data.is_active !== undefined) patch.is_active = data.is_active;
  if (data.is_available !== undefined) patch.is_available = data.is_available;
  if (data.driver_user_id !== undefined) patch.driver_user_id = await resolveDriverUser(data.driver_user_id);
  return repo.updateAmbulanceUnit(id, patch);
}
