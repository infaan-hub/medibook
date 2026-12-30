import { prisma } from "@/lib/db";
import type { AmbulanceRequestStatus, Prisma } from "@prisma/client";

export const AMBULANCE_INCLUDE = {
  patient: { select: { id: true, first_name: true, last_name: true, email: true, phone: true, profile_image_id: true } },
} satisfies Prisma.AmbulanceRequestInclude;

export type AmbulanceRequestRow = Prisma.AmbulanceRequestGetPayload<{ include: typeof AMBULANCE_INCLUDE }>;

export const createAmbulanceRequest = (data: {
  patient_id: number;
  emergency_type: string;
  notes: string;
  patient_count: number;
  contact_phone: string;
  pickup_latitude: number;
  pickup_longitude: number;
  pickup_address: string;
}) =>
  prisma.ambulanceRequest.create({
    data,
    include: AMBULANCE_INCLUDE,
  });

export const findAmbulanceById = (id: number) =>
  prisma.ambulanceRequest.findUnique({ where: { id }, include: AMBULANCE_INCLUDE });

export const listAmbulanceForPatient = (patientId: number) =>
  prisma.ambulanceRequest.findMany({
    where: { patient_id: patientId },
    orderBy: { created_at: "desc" },
    include: AMBULANCE_INCLUDE,
  });

export const listAmbulanceQueue = (status?: AmbulanceRequestStatus) =>
  prisma.ambulanceRequest.findMany({
    where: status ? { status } : {},
    orderBy: [{ status: "asc" }, { created_at: "desc" }],
    include: AMBULANCE_INCLUDE,
  });

export const updateAmbulanceRequest = (
  id: number,
  data: Prisma.AmbulanceRequestUpdateInput
) =>
  prisma.ambulanceRequest.update({
    where: { id },
    data,
    include: AMBULANCE_INCLUDE,
  });
