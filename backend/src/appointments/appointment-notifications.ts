import type { NotificationEventType } from '../generated/prisma/enums.js';
import { formatZonedDate, formatZonedTime } from '../common/time/timezone.js';

export interface PreviousAppointmentSnapshot {
  serviceName: string;
  branchName: string;
  staffName: string;
  startsAt: Date;
  endsAt: Date;
}

export interface AppointmentNotificationInput {
  bookingReference: string;
  serviceName: string;
  branchName: string;
  staffName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  customerName?: string | null;
  cancellationReason?: string | null;
  previous?: PreviousAppointmentSnapshot;
}

export interface AppointmentNotificationContent {
  subject: string;
  bodyText: string;
  bodyHtml: string;
  payload: Record<string, unknown>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatLocal(startsAt: Date, endsAt: Date, timezone: string): { date: string; time: string } {
  return {
    date: formatZonedDate(startsAt, timezone),
    time: `${formatZonedTime(startsAt, timezone)} - ${formatZonedTime(endsAt, timezone)}`,
  };
}

/**
 * Builds notification content for the outbox. It never contains the plaintext
 * guest management token: the token exists only in the creation response and
 * only its hash is stored.
 */
export function buildAppointmentNotification(
  eventType: NotificationEventType,
  input: AppointmentNotificationInput,
): AppointmentNotificationContent {
  const greeting = input.customerName ? `Hello ${input.customerName},` : 'Hello,';
  const local = formatLocal(input.startsAt, input.endsAt, input.timezone);

  let headline: string;
  let subject: string;
  let extraLine = '';
  let previousLine = '';

  if (eventType === 'APPOINTMENT_CONFIRMED') {
    headline = 'Your appointment is confirmed.';
    subject = `Appointment confirmed: ${input.bookingReference}`;
  } else if (eventType === 'APPOINTMENT_CANCELLED') {
    headline = 'Your appointment is cancelled.';
    subject = `Appointment cancelled: ${input.bookingReference}`;
    if (input.cancellationReason) {
      extraLine = `Reason: ${input.cancellationReason}`;
    }
  } else {
    headline = 'Your appointment is rescheduled.';
    subject = `Appointment rescheduled: ${input.bookingReference}`;
    if (input.previous) {
      const previousLocal = formatLocal(input.previous.startsAt, input.previous.endsAt, input.timezone);
      previousLine = `Previous time: ${previousLocal.date} ${previousLocal.time} (${input.previous.staffName}, ${input.previous.serviceName}, ${input.previous.branchName})`;
    }
  }

  const lines = [
    greeting,
    '',
    headline,
    '',
    `Reference: ${input.bookingReference}`,
    `Service: ${input.serviceName}`,
    `Branch: ${input.branchName}`,
    `Staff: ${input.staffName}`,
    `When: ${local.date}, ${local.time} (${input.timezone})`,
  ];
  if (previousLine) {
    lines.push(previousLine);
  }
  if (extraLine) {
    lines.push(extraLine);
  }
  lines.push(
    '',
    'To view or manage this appointment, sign in to your account or use your booking reference with the management token you received when you booked. We never send that token by email.',
  );

  const bodyText = lines.join('\n');
  const bodyHtml = [
    '<p>',
    ...lines
      .filter((line) => line.length > 0)
      .map((line) => escapeHtml(line)),
    '</p>',
  ].join('<br />').replace('<p><br />', '<p>');

  const payload: Record<string, unknown> = {
    bookingReference: input.bookingReference,
    serviceName: input.serviceName,
    branchName: input.branchName,
    staffName: input.staffName,
    startsAt: input.startsAt.toISOString(),
    endsAt: input.endsAt.toISOString(),
    timezone: input.timezone,
  };
  if (input.cancellationReason) {
    payload['cancellationReason'] = input.cancellationReason;
  }
  if (input.previous) {
    payload['previous'] = {
      serviceName: input.previous.serviceName,
      branchName: input.previous.branchName,
      staffName: input.previous.staffName,
      startsAt: input.previous.startsAt.toISOString(),
      endsAt: input.previous.endsAt.toISOString(),
    };
  }

  return { subject, bodyText, bodyHtml, payload };
}
