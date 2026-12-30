import { z } from "zod";

export const ambulanceCreateSchema = z.object({
  emergency_type: z.enum([
    "accident",
    "maternity",
    "breathing",
    "severe_bleeding",
    "injury",
    "transfer",
    "other",
  ]),
  notes: z.string().max(1000).optional(),
  patient_count: z.coerce.number().int().min(1).max(20).optional(),
  contact_phone: z.string().max(16).optional(),
  pickup_latitude: z.number().min(-90).max(90),
  pickup_longitude: z.number().min(-180).max(180),
  pickup_address: z.string().max(300).optional(),
}).passthrough();

export const ambulanceUpdateSchema = z.object({
  status: z.enum(["requested", "dispatched", "en_route", "arrived", "transporting", "completed", "cancelled"]).optional(),
  assigned_unit: z.string().max(120).optional(),
  assigned_phone: z.string().max(16).optional(),
  eta_minutes: z.coerce.number().int().min(0).max(600).nullable().optional(),
  cancelled_reason: z.string().max(500).optional(),
  unit_id: z.coerce.number().int().positive().nullable().optional(),
}).passthrough();
