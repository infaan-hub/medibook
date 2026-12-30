import { z } from "zod";

export const ambulanceUnitSchema = z.object({
  name: z.string().min(1).max(120),
  plate_number: z.string().max(40).optional().default(""),
  driver_name: z.string().max(120).optional().default(""),
  phone: z.string().max(16).optional().default(""),
  unit_type: z.enum(["basic", "icu", "neonatal", "maternity"]).optional().default("basic"),
  base_name: z.string().max(120).optional().default(""),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  is_active: z.boolean().optional(),
  is_available: z.boolean().optional(),
  driver_user_id: z.coerce.number().int().positive().nullable().optional(),
}).passthrough();

export const ambulanceUnitPatchSchema = ambulanceUnitSchema.partial();
