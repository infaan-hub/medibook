import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export const listAmbulanceUnits = (onlyAvailable = false) =>
  prisma.ambulanceUnit.findMany({
    where: onlyAvailable ? { is_active: true, is_available: true } : {},
    orderBy: [{ is_available: "desc" }, { name: "asc" }],
  });

export const findAmbulanceUnitById = (id: number) =>
  prisma.ambulanceUnit.findUnique({ where: { id } });

export const createAmbulanceUnit = (data: Prisma.AmbulanceUnitCreateInput) =>
  prisma.ambulanceUnit.create({ data });

export const updateAmbulanceUnit = (id: number, data: Prisma.AmbulanceUnitUpdateInput) =>
  prisma.ambulanceUnit.update({ where: { id }, data });
