/**
 * RCH4 antenatal card data — the auto-filled view model of one accepted RCH /
 * MCH Clinic request and its linked record (sections A–I) plus ANC visits.
 *
 * Authorization is enforced here, not in the route:
 *  - a patient may only print her own RCH4 card, and only after her MCH Clinic
 *    request has been accepted (or completed);
 *  - doctors, coordinators and admins may print any accepted/completed RCH card;
 *  - pending requests cannot be printed.
 */
import { prisma } from "@/lib/db";
import { forbidden, notFound, conflict } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import { formatDateTime, formatIsoDate, personName } from "./format";
import { buildDoctorSummary, buildPatientSummary, type PatientUserRow } from "./people";
import type { DoctorSummary, PatientSummary } from "../pdf/sections";

export interface RchCardVisit {
  id: number;
  number: number;
  label: string;
  visitDate: string;
  gestationalAgeWeeks: string;
  weightKg: string;
  bloodPressure: string;
  fundalHeight: string;
  fetalHeartbeat: string;
  labResults: string;
  medicationGiven: string;
  clinicalObservations: string;
  healthcareWorkerName: string;
  healthcareWorkerSignature: string;
  nextAppointmentDate: string;
}

export interface RchCardData {
  a: {
    ancNumber: string;
    fullName: string;
    dateOfBirth: string;
    age: string;
    phone: string;
    region: string;
    district: string;
    ward: string;
    village: string;
    residentialAddress: string;
    education: string;
    occupation: string;
    maritalStatus: string;
    partnerName: string;
    partnerPhone: string;
    clinicFacility: string;
  };
  b: {
    gravida: string;
    para: string;
    abortions: string;
    livingChildren: string;
    stillbirthHistory: string;
    previousCSection: string;
    previousComplications: string;
    lastDeliveryDate: string;
    lmp: string;
    edd: string;
  };
  c: {
    pregnancyConfirmation: string;
    gestationalAgeWeeks: string;
    trimester: string;
    edd: string;
    pregnancyType: string;
    ultrasound: string;
    fetalHeartbeat: string;
    fetalMovement: string;
    fundalHeight: string;
  };
  d: {
    bloodPressure: string;
    weightKg: string;
    heightCm: string;
    bmi: string;
    temperature: string;
    pulse: string;
    muac: string;
    generalFindings: string;
    haemoglobin: string;
    urineExam: string;
    oedema: string;
    abdominalExam: string;
  };
  e: {
    hiv: string;
    hivStatus: string;
    syphilis: string;
    syphilisStatus: string;
    hepatitisB: string;
    hepatitisBStatus: string;
    bloodGroup: string;
    bloodGroupStatus: string;
    rhesusFactor: string;
    haemoglobin: string;
    haemoglobinStatus: string;
    malariaRdt: string;
    malariaStatus: string;
    urinalysis: string;
    urineStatus: string;
    bloodGlucose: string;
    bloodGlucoseStatus: string;
    ultrasound: string;
  };
  f: {
    ironSupplements: string;
    folicAcid: string;
    iptpSp: string;
    ttVaccination: string;
    llin: string;
    calcium: string;
    otherMedication: string;
  };
  h: {
    edd: string;
    preferredDeliveryFacility: string;
    plannedTransport: string;
    emergencyContact: string;
    accompanyingPerson: string;
    essentialDeliverySupplies: string;
    referralFacility: string;
  };
  i: {
    vaginalBleeding: boolean;
    headacheVision: boolean;
    convulsions: boolean;
    abdominalPain: boolean;
    fever: boolean;
    breathing: boolean;
    fetalMovement: boolean;
    fluidLeak: boolean;
    notes: string;
  };
  /** J. Clinical assessment and plan. */
  j: {
    assessment: string;
    advice: string;
    referralRequired: string;
    referralDetails: string;
    nextAncDate: string;
  };
  /** K. Healthcare worker confirmation. */
  k: {
    workerName: string;
    registrationNumber: string;
    clinicalNotes: string;
  };
}

export interface RchReportData {
  request: {
    id: number;
    reference: string;
    status: string;
    statusLabel: string;
    preferredClinic: string;
    preferredDate: string;
    phone: string;
    notes: string;
    acceptedBy: string;
    acceptedByRole: string;
    acceptedAt: string;
    completedAt: string;
    requestedOn: string;
    doctorName: string;
  };
  patient: PatientSummary;
  doctor: DoctorSummary | null;
  card: RchCardData;
  visits: RchCardVisit[];
  totals: { visits: number };
  preparedFor: string;
  preparedBy: string;
}

const str = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

const isoDate = (value: unknown): string => {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return match ? match[1] : "";
};

const num = (value: unknown): string => {
  if (value === null || value === undefined || value === "") return "";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return str(value);
  return Number.isInteger(parsed) ? String(parsed) : String(Math.round(parsed * 100) / 100);
};

const title = (value: unknown): string => {
  const text = str(value);
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Laboratory status codes → card labels. An unperformed test is never a result. */
const LAB_STATUS_LABELS: Record<string, string> = {
  not_done: "Not done",
  pending: "Pending",
  done: "Result recorded",
};

const labStatus = (value: unknown): string => LAB_STATUS_LABELS[str(value)] ?? "";

function ageFromDob(value: unknown): string {
  const iso = isoDate(value);
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return "";
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const monthDelta = now.getUTCMonth() + 1 - month;
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < day)) age -= 1;
  return age >= 0 && age <= 130 ? String(age) : "";
}

function visitLabel(number: number): string {
  return number >= 6 ? "ANC 6+" : `ANC ${number}`;
}

const RCH_REFERENCE = (id: number): string => `RCH-${String(id).padStart(5, "0")}`;

export async function collectRchReport(actor: AuthUser, requestId: number): Promise<RchReportData> {
  const req = await prisma.rchRequest.findUnique({
    where: { id: requestId },
    include: {
      patient: { include: { patient: true } },
      doctor: { include: { user: true, specialties: { include: { specialty: true } }, hospitals: { include: { hospital: true } } } },
      record: { include: { visits: { orderBy: { visit_number: "asc" } } } },
    },
  });
  if (!req) throw notFound("RCH request not found.");

  if (actor.role === "patient") {
    if (req.patient_id !== actor.id) throw forbidden("You can only download your own RCH4 card.");
    if (!["accepted", "completed"].includes(req.status)) {
      throw conflict("Your RCH4 card is available after your Maternal and Child Health (MCH) Clinic request is accepted.");
    }
  } else if (["doctor", "coordinator", "admin"].includes(actor.role)) {
    if (req.status === "pending") {
      throw conflict("Accept the Maternal and Child Health (MCH) Clinic request before generating the RCH4 card.");
    }
  } else {
    throw forbidden();
  }

  const patientRow = req.patient as unknown as PatientUserRow;
  const patient = buildPatientSummary(patientRow);
  const doctor = req.doctor ? buildDoctorSummary(req.doctor) : null;
  const record: any = req.record ?? {};
  const profile: any = (req.patient as any)?.patient ?? null;

  const fullName = str(record.full_name) || personName(req.patient as any);
  const dateOfBirth = isoDate(record.date_of_birth) || isoDate(profile?.date_of_birth);
  const age = num(record.age) || ageFromDob(dateOfBirth);
  const phone = str(record.phone) || str((req.patient as any)?.phone) || str(req.phone);
  const edd = isoDate(record.edd);
  const bloodGroup = str(record.blood_group) || str(profile?.blood_group);

  const card: RchCardData = {
    a: {
      ancNumber: str(record.anc_number),
      fullName,
      dateOfBirth,
      age,
      phone,
      region: str(record.region),
      district: str(record.district),
      ward: str(record.ward),
      village: str(record.village),
      residentialAddress: str(record.residential_address),
      education: str(record.education),
      occupation: str(record.occupation),
      maritalStatus: str(record.marital_status),
      partnerName: str(record.partner_name),
      partnerPhone: str(record.partner_phone),
      clinicFacility: str(record.clinic_facility) || str(req.preferred_clinic),
    },
    b: {
      gravida: num(record.gravida),
      para: num(record.para),
      abortions: num(record.abortions),
      livingChildren: num(record.living_children),
      stillbirthHistory: str(record.stillbirth_history),
      previousCSection: str(record.previous_c_section),
      previousComplications: str(record.previous_complications),
      lastDeliveryDate: isoDate(record.last_delivery_date),
      lmp: isoDate(record.lmp),
      edd,
    },
    c: {
      pregnancyConfirmation: str(record.pregnancy_confirmation),
      gestationalAgeWeeks: num(record.gestational_age_weeks),
      trimester: title(record.trimester),
      edd,
      pregnancyType: title(record.pregnancy_type),
      ultrasound: str(record.ultrasound),
      fetalHeartbeat: str(record.fetal_heartbeat),
      fetalMovement: str(record.fetal_movement),
      fundalHeight: str(record.fundal_height),
    },
    d: {
      bloodPressure: str(record.blood_pressure),
      weightKg: num(record.weight_kg),
      heightCm: num(record.height_cm),
      bmi: num(record.bmi),
      temperature: num(record.temperature),
      pulse: num(record.pulse),
      muac: num(record.muac),
      generalFindings: str(record.general_findings),
      haemoglobin: num(record.haemoglobin),
      urineExam: str(record.urine_exam),
      oedema: str(record.oedema),
      abdominalExam: str(record.abdominal_exam),
    },
    e: {
      hiv: str(record.hiv),
      hivStatus: labStatus(record.hiv_status),
      syphilis: str(record.syphilis),
      syphilisStatus: labStatus(record.syphilis_status),
      hepatitisB: str(record.hepatitis_b),
      hepatitisBStatus: labStatus(record.hepatitis_b_status),
      bloodGroup,
      bloodGroupStatus: labStatus(record.blood_group_status),
      rhesusFactor: str(record.rhesus_factor),
      haemoglobin: num(record.lab_haemoglobin),
      haemoglobinStatus: labStatus(record.haemoglobin_status),
      malariaRdt: str(record.malaria_rdt),
      malariaStatus: labStatus(record.malaria_status),
      urinalysis: str(record.urinalysis),
      urineStatus: labStatus(record.urine_status),
      bloodGlucose: num(record.blood_glucose),
      bloodGlucoseStatus: labStatus(record.blood_glucose_status),
      ultrasound: str(record.lab_ultrasound),
    },
    f: {
      ironSupplements: str(record.iron_supplements),
      folicAcid: str(record.folic_acid),
      iptpSp: str(record.iptp_sp),
      ttVaccination: str(record.tt_vaccination),
      llin: str(record.llin),
      calcium: str(record.calcium),
      otherMedication: str(record.other_medication),
    },
    h: {
      edd,
      preferredDeliveryFacility: str(record.preferred_delivery_facility),
      plannedTransport: str(record.planned_transport),
      emergencyContact: str(record.emergency_contact),
      accompanyingPerson: str(record.accompanying_person),
      essentialDeliverySupplies: str(record.essential_delivery_supplies),
      referralFacility: str(record.referral_facility),
    },
    i: {
      vaginalBleeding: Boolean(record.danger_vaginal_bleeding),
      headacheVision: Boolean(record.danger_headache_vision),
      convulsions: Boolean(record.danger_convulsions),
      abdominalPain: Boolean(record.danger_abdominal_pain),
      fever: Boolean(record.danger_fever),
      breathing: Boolean(record.danger_breathing),
      fetalMovement: Boolean(record.danger_fetal_movement),
      fluidLeak: Boolean(record.danger_fluid_leak),
      notes: str(record.health_education_notes),
    },
    j: {
      assessment: str(record.doctor_assessment),
      advice: str(record.advice_health_education),
      referralRequired: record.referral_required ? "Yes" : "No",
      referralDetails: str(record.referral_details),
      nextAncDate: isoDate(record.next_anc_date),
    },
    k: {
      workerName: str(record.healthcare_worker_name) || str(req.accepted_by_name) || doctor?.name || "",
      registrationNumber: str(record.professional_registration_number),
      clinicalNotes: str(record.clinical_notes),
    },
  };

  const visits: RchCardVisit[] = ((req.record?.visits ?? []) as any[])
    .slice()
    .sort((a, b) => a.visit_number - b.visit_number)
    .map((visit) => ({
      id: visit.id,
      number: visit.visit_number,
      label: visitLabel(visit.visit_number),
      visitDate: isoDate(visit.visit_date),
      gestationalAgeWeeks: num(visit.gestational_age_weeks),
      weightKg: num(visit.weight_kg),
      bloodPressure: str(visit.blood_pressure),
      fundalHeight: str(visit.fundal_height),
      fetalHeartbeat: str(visit.fetal_heartbeat),
      labResults: str(visit.lab_results),
      medicationGiven: str(visit.medication_given),
      clinicalObservations: str(visit.clinical_observations),
      healthcareWorkerName: str(visit.healthcare_worker_name),
      healthcareWorkerSignature: str(visit.healthcare_worker_signature),
      nextAppointmentDate: isoDate(visit.next_appointment_date),
    }));

  const statusLabel = title(req.status);
  const preferredDate = isoDate(req.preferred_date);
  const acceptedBy = str(req.accepted_by_name) || doctor?.name || "";
  const acceptedByRole = title(req.accepted_by_role);
  const doctorName = doctor?.name ?? "";

  return {
    request: {
      id: req.id,
      reference: RCH_REFERENCE(req.id),
      status: req.status,
      statusLabel,
      preferredClinic: str(req.preferred_clinic),
      preferredDate: preferredDate ? formatIsoDate(preferredDate) : "",
      phone: str(req.phone),
      notes: str(req.notes),
      acceptedBy,
      acceptedByRole,
      acceptedAt: req.accepted_at ? formatDateTime(req.accepted_at) : "",
      completedAt: req.completed_at ? formatDateTime(req.completed_at) : "",
      requestedOn: formatDateTime(req.created_at),
      doctorName,
    },
    patient,
    doctor,
    card,
    visits,
    totals: { visits: visits.length },
    preparedFor: actor.role === "patient" ? patient.name : "MCH Clinic — Zanzibar",
    preparedBy: acceptedBy || doctorName || "MediBook Zanzibar MCH Clinic",
  };
}
