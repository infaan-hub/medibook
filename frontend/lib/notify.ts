/**
 * Notification helpers — create inbox rows, push realtime envelopes, and
 * fan out web push where appropriate.
 *
 * Realtime events are only emitted AFTER the corresponding DB write succeeds.
 */
import { prisma, withDatabaseIdentity } from "./db";
import { dateStr } from "./serialize";
import { pushEvent, pushEventAll } from "./realtime";
import { sendWebPushBounded, type PushResult } from "./push";
import type { Notification, NotificationType, Appointment } from "@prisma/client";

/** Django _TITLES map (helpers.py). */
const TITLES: Record<string, string> = {
  appointment_request: "New appointment request",
  appointment_confirmed: "Appointment accepted",
  appointment_cancelled: "Appointment cancelled",
  appointment_rejected: "Appointment rejected",
  appointment_reminder: "Appointment reminder",
  review: "New review",
  system: "MediBook update",
};

export function notificationPayload(notification: Notification): Record<string, unknown> {
  return {
    id: notification.id,
    notification_type: notification.notification_type,
    title: notification.title,
    message: notification.message,
    related_appointment: notification.related_appointment_id,
    is_read: notification.is_read,
    created_at: notification.created_at.toISOString(),
    updated_at: notification.updated_at.toISOString(),
  };
}

export function appointmentPayload(appointment: Appointment): Record<string, unknown> {
  return {
    id: appointment.id,
    status: appointment.status,
    appointment_date: dateStr(appointment.appointment_date),
    start_time: appointment.start_time,
    end_time: appointment.end_time,
    doctor_id: appointment.doctor_id,
    patient_id: appointment.patient_id,
    reason: appointment.reason,
    updated_at: appointment.updated_at.toISOString(),
  };
}

function versionOf(date: Date | undefined): number {
  return date ? date.getTime() : Date.now();
}

/**
 * Notifications are server-generated for ANY recipient (a doctor confirming
 * an appointment, an RCH request being accepted, a login OTP, …). Under RLS
 * the caller identity is not privileged, so creating the inbox row for the
 * recipient and reading that recipient's push subscriptions would be blocked
 * (the policy only allows the recipient's own rows). Run the whole
 * create → push fan-out under the system identity.
 */
const NOTIFY_SYSTEM_IDENTITY = {
  userId: null,
  role: "admin",
  mode: "system" as const,
  isSuperuser: true,
};

function withSystemIdentity<T>(fn: () => Promise<T>): Promise<T> {
  return withDatabaseIdentity(NOTIFY_SYSTEM_IDENTITY, fn);
}

/**
 * Create an inbox row, push it live, and attempt web push delivery.
 *
 * `notifyWithPush` also hands back the push result, so callers that must
 * report which channels actually accepted the message (the login OTP) can
 * distinguish "inbox row created" from "reached at least one device".
 */
export async function notifyWithPush(
  recipientId: number,
  notificationType: NotificationType | string,
  message: string,
  appointmentId?: number | null,
  /** Overrides the default title for this notification type (push + inbox). */
  title?: string
): Promise<{ notification: Notification; push: PushResult }> {
  return withSystemIdentity(async () => {
    const notification = await prisma.notification.create({
      data: {
        recipient_id: recipientId,
        notification_type: notificationType as NotificationType,
        title: title ?? TITLES[notificationType] ?? "MediBook update",
        message,
        ...(appointmentId != null ? { related_appointment_id: appointmentId } : {}),
      },
    });

    // DB write succeeded → safe to emit realtime + push.
    pushEvent([recipientId], "notification.created", notificationPayload(notification), {
      version: versionOf(notification.updated_at),
      entityId: notification.id,
    });

    // Awaited, not fire-and-forget: on Vercel the instance can be frozen the
    // moment this response returns, which would abort the push to FCM/APNs and
    // leave the user with an inbox entry and no OS notification. The realtime
    // event above is already synchronous, so ordering is unaffected.
    const push = await sendWebPushBounded(recipientId, {
      title: notification.title,
      body: message,
      url: appointmentId != null ? `/appointments/${appointmentId}` : "/notifications",
      appointment_id: appointmentId ?? undefined,
      notification_id: notification.id,
      tag:
        notificationType === "appointment_reminder" && appointmentId != null
          ? `reminder-${appointmentId}`
          : `notification-${notification.id}`,
    });

    return { notification, push };
  });
}

/** Create an inbox row, push it live, and attempt web push delivery. */
export async function notify(
  recipientId: number,
  notificationType: NotificationType | string,
  message: string,
  appointmentId?: number | null,
  /** Overrides the default title for this notification type (push + inbox). */
  title?: string
): Promise<Notification> {
  return (await notifyWithPush(recipientId, notificationType, message, appointmentId, title))
    .notification;
}

/** Emit notification.updated after mark-read / patch so clients sync is_read. */
export function broadcastNotificationUpdated(notification: Notification): void {
  pushEvent([notification.recipient_id], "notification.updated", notificationPayload(notification), {
    version: versionOf(notification.updated_at),
    entityId: notification.id,
  });
}

/** Push appointment events to both parties. */
export function broadcastAppointmentEvent(
  appointment: Appointment,
  event:
    | "appointment.created"
    | "appointment.updated"
    | "appointment.emergency_created"
    | "appointment.emergency_accepted"
    | "appointment.emergency_rejected"
    | "appointment.emergency_in_progress"
    | "appointment.emergency_completed",
  recipientIds: Array<number | null | undefined>
): void {
  const targets = recipientIds.filter((id): id is number => typeof id === "number");
  pushEvent(targets, event, appointmentPayload(appointment), {
    version: versionOf(appointment.updated_at),
    entityId: appointment.id,
  });
  broadcastPlatformDataUpdated("appointments");
}

/** After a booking changes occupancy, refresh open slots for connected clients. */
export function broadcastAvailabilityUpdated(
  doctorId: number,
  date: string
): void {
  pushEventAll(
    "doctor.availability.updated",
    { doctor_id: doctorId, date },
    { version: Date.now(), entityId: `doctor-${doctorId}-${date}` }
  );
  broadcastPlatformDataUpdated("doctor-availability");
}

/** Tell connected clients a treatment's follow-up booking state has changed. */
export function broadcastTreatmentUpdated(
  treatmentId: number,
  recipients: Array<number | null | undefined>,
  status: string | null
): void {
  const targets = recipients.filter((id): id is number => typeof id === "number");
  pushEvent(
    targets,
    "treatment.updated",
    { id: treatmentId, follow_up_booking_status: status },
    { version: Date.now(), entityId: `treatment-${treatmentId}` }
  );
  broadcastPlatformDataUpdated("patient-history");
}

/** Signal every open screen to fetch fresh data after a successful write. */
export function broadcastPlatformDataUpdated(resource: string): void {
  pushEventAll(
    "platform.data.updated",
    { resource },
    { version: Date.now() }
  );
}

/** Ambulance dispatch events: notify the patient and refresh coordinator dashboards. */
export function broadcastAmbulanceEvent(
  request: { id: number; patient_id: number; status: string },
  event: "ambulance.created" | "ambulance.updated"
): void {
  pushEvent(
    [request.patient_id],
    event,
    { id: request.id, status: request.status, patient: request.patient_id },
    { version: Date.now(), entityId: request.id }
  );
  broadcastPlatformDataUpdated("ambulance");
}

/** Low-level push (used by DELETE /api/appointments/{id}/ → appointment.deleted). */
export function pushRaw(
  event: string,
  payload: Record<string, unknown>,
  recipientIds: Array<number | null | undefined>
): void {
  const targets = recipientIds.filter((id): id is number => typeof id === "number");
  const rawId = payload.id;
  const entityId =
    typeof rawId === "string" || typeof rawId === "number" ? rawId : undefined;
  pushEvent(targets, event, payload, {
    version: Date.now(),
    ...(entityId !== undefined ? { entityId } : {}),
  });
}
