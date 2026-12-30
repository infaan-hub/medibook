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
}

export function listAmbulanceRequests(): Promise<Envelope<AmbulanceRequest[]>> {
  return apiGet<AmbulanceRequest[]>("/ambulance/");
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
