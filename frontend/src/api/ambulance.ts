import { apiGet, apiPost, apiPatch } from "./client";
import type { AmbulanceRequest, Envelope } from "./types";

export interface AmbulanceCreatePayload {
  emergency_type: string;
  notes?: string;
  patient_count?: number;
  contact_phone?: string;
  pickup_latitude: number;
  pickup_longitude: number;
  pickup_address?: string;
}

export interface AmbulanceUpdatePayload {
  status?: AmbulanceRequest["status"];
  assigned_unit?: string;
  assigned_phone?: string;
  eta_minutes?: number | null;
  cancelled_reason?: string;
  unit_id?: number | null;
}

export interface AmbulanceUnit {
  id: number;
  name: string;
  plate_number: string;
  driver_name: string;
  phone: string;
  unit_type: string;
  base_name: string;
  latitude: number | null;
  longitude: number | null;
  current_latitude?: number | null;
  current_longitude?: number | null;
  location_updated_at?: string | null;
  is_active: boolean;
  is_available: boolean;
  driver_user_id?: number | null;
}

export function listAmbulanceRequests(scope?: string): Promise<Envelope<AmbulanceRequest[]>> {
  return apiGet<AmbulanceRequest[]>(scope ? `/ambulance/?scope=${encodeURIComponent(scope)}` : "/ambulance/");
}

export function getAmbulanceRequest(id: number): Promise<Envelope<AmbulanceRequest>> {
  return apiGet<AmbulanceRequest>(`/ambulance/${id}/`);
}

export function createAmbulanceRequest(
  payload: AmbulanceCreatePayload
): Promise<Envelope<AmbulanceRequest>> {
  return apiPost<AmbulanceRequest>("/ambulance/", payload);
}

export function updateAmbulanceRequest(
  id: number,
  payload: AmbulanceUpdatePayload
): Promise<Envelope<AmbulanceRequest>> {
  return apiPatch<AmbulanceRequest>(`/ambulance/${id}/`, payload);
}
export function listAmbulanceUnits(onlyAvailable = false): Promise<Envelope<AmbulanceUnit[]>> {
  return apiGet<AmbulanceUnit[]>(`/ambulance/units/${onlyAvailable ? "?available=1" : ""}`);
}

export function createAmbulanceUnit(payload: Partial<AmbulanceUnit> & { name: string }): Promise<Envelope<AmbulanceUnit>> {
  return apiPost<AmbulanceUnit>("/ambulance/units/", payload);
}

export function updateAmbulanceUnit(id: number, payload: Partial<AmbulanceUnit>): Promise<Envelope<AmbulanceUnit>> {
  return apiPatch<AmbulanceUnit>(`/ambulance/units/${id}/`, payload);
}
export function getDriverUnit(): Promise<Envelope<AmbulanceUnit>> {
  return apiGet<AmbulanceUnit>("/ambulance/driver/location/");
}
export function updateDriverLocation(payload: { latitude: number; longitude: number }): Promise<Envelope<any>> {
  return apiPost<any>("/ambulance/driver/location/", payload);
}
