const crypto = require("crypto");

let Resend = null;
try { Resend = require("resend").Resend; } catch (e) { Resend = null; }

const FROM = process.env.MAIL_FROM || "Slotwise <onboarding@resend.dev>";
const API_KEY = process.env.RESEND_API_KEY || "";

function hasResend() { return Boolean(API_KEY && Resend); }

function fmtDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}
function fmtTime(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${suffix}`;
}
function toIcsDate(iso, hhmm) {
  const [y, mo, d] = iso.split("-").map(Number);
  const [h, m] = hhmm.split(":").map(Number);
  return [y, mo, d, h, m];
}

function buildIcs(appt) {
  try {
    const { createEvent } = require("ics");
    const res = createEvent({
      title: `${appt.service} - Slotwise`,
      description: `Booking code: ${appt.code}\\nParty size: ${appt.partySize || 1}\\n${appt.notes || ""}`,
      location: "Slotwise",
      start: toIcsDate(appt.date, appt.startTime),
      duration: { minutes: appt.durationMin || 30 },
      status: "CONFIRMED",
      organizer: { name: "Slotwise", email: "noreply@slotwise.local" },
      attendees: [{ name: appt.name, email: appt.email, rsvp: true }],
    });
    if (res.error) return null;
    return res.value;
  } catch (e) {
    console.error("ics build failed", e);
    return null;
  }
}

function confirmationHtml(appt) {
  return `
    <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12202b;">
      <h1 style="font-size:22px;margin:0 0 8px;">You're booked</h1>
      <p>Hi ${appt.name.split(" ")[0]}, your appointment is confirmed.</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;">
        <tr><td style="padding:6px 0;color:#5b6b78;">Service</td><td style="padding:6px 0;font-weight:600;">${appt.service}</td></tr>
        <tr><td style="padding:6px 0;color:#5b6b78;">Date</td><td style="padding:6px 0;font-weight:600;">${fmtDate(appt.date)}</td></tr>
        <tr><td style="padding:6px 0;color:#5b6b78;">Time</td><td style="padding:6px 0;font-weight:600;">${fmtTime(appt.startTime)} - ${fmtTime(appt.endTime)}</td></tr>
        <tr><td style="padding:6px 0;color:#5b6b78;">Party size</td><td style="padding:6px 0;">${appt.partySize || 1}</td></tr>
        <tr><td style="padding:6px 0;color:#5b6b78;">Booking code</td><td style="padding:6px 0;font-weight:600;letter-spacing:.12em;">${appt.code}</td></tr>
      </table>
      <p style="color:#5b6b78;font-size:14px;">Keep your booking code to cancel or reschedule. A calendar invite is attached.</p>
    </div>
  `;
}

function reminderHtml(appt) {
  return `
    <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12202b;">
      <h1 style="font-size:20px;margin:0 0 8px;">Reminder: tomorrow</h1>
      <p>Hi ${appt.name.split(" ")[0]}, a quick reminder about your appointment.</p>
      <p><strong>${appt.service}</strong> on ${fmtDate(appt.date)}, ${fmtTime(appt.startTime)} - ${fmtTime(appt.endTime)}.</p>
      <p style="color:#5b6b78;font-size:14px;">Booking code: ${appt.code}. Need to change? Reply to this email.</p>
    </div>
  `;
}

function cancellationHtml(appt) {
  return `
    <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12202b;">
      <h1 style="font-size:20px;margin:0 0 8px;">Appointment cancelled</h1>
      <p>Hi ${appt.name.split(" ")[0]}, your appointment has been cancelled.</p>
      <p>${appt.service} on ${fmtDate(appt.date)}, ${fmtTime(appt.startTime)}.</p>
      <p style="color:#5b6b78;font-size:14px;">Booking code: ${appt.code}.</p>
    </div>
  `;
}

function rescheduleHtml(appt, oldDate, oldTime) {
  return `
    <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12202b;">
      <h1 style="font-size:20px;margin:0 0 8px;">Appointment rescheduled</h1>
      <p>Hi ${appt.name.split(" ")[0]}, your appointment moved.</p>
      <p>From: ${fmtDate(oldDate)} ${fmtTime(oldTime)}<br/>To: ${fmtDate(appt.date)} ${fmtTime(appt.startTime)} - ${fmtTime(appt.endTime)}</p>
      <p style="color:#5b6b78;font-size:14px;">Booking code: ${appt.code}.</p>
    </div>
  `;
}

async function sendEmail({ to, subject, html, attachments, scheduledAt }) {
  if (!hasResend()) {
    console.log(`[mailer:dev] to=${to} subject="${subject}"${scheduledAt ? " scheduledAt=" + scheduledAt : ""}`);
    return { id: "dev-" + crypto.randomBytes(4).toString("hex") };
  }
  const resend = new Resend(API_KEY);
  const payload = { from: FROM, to, subject, html };
  if (attachments && attachments.length) payload.attachments = attachments;
  if (scheduledAt) payload.scheduledAt = scheduledAt;
  const { data, error } = await resend.emails.send(payload);
  if (error) { console.error("[mailer] send error", error); return null; }
  return data;
}

async function cancelScheduled(id) {
  if (!id || !hasResend()) return;
  try {
    const resend = new Resend(API_KEY);
    await resend.emails.cancel(id);
  } catch (e) {
    console.error("[mailer] cancel error", e && e.message);
  }
}

function reminderTime(appt) {
  const [y, mo, d] = appt.date.split("-").map(Number);
  const [h, m] = appt.startTime.split(":").map(Number);
  const dt = new Date(y, mo - 1, d, h, m);
  dt.setHours(dt.getHours() - 24);
  // only schedule if in the future
  if (dt.getTime() <= Date.now()) return null;
  return dt.toISOString();
}

async function sendConfirmation(appt) {
  const icsValue = buildIcs(appt);
  const attachments = icsValue ? [{ filename: "invite.ics", content: Buffer.from(icsValue).toString("base64") }] : undefined;
  const conf = await sendEmail({
    to: appt.email,
    subject: `Confirmed: ${appt.service} on ${appt.date}`,
    html: confirmationHtml(appt),
    attachments,
  });
  let reminderId = null;
  const rt = reminderTime(appt);
  if (rt) {
    const r = await sendEmail({
      to: appt.email,
      subject: `Reminder: ${appt.service} tomorrow`,
      html: reminderHtml(appt),
      scheduledAt: rt,
    });
    reminderId = r && r.id ? r.id : null;
  }
  return { confirmationId: conf && conf.id, reminderId };
}

async function sendCancellation(appt, reminderId) {
  await cancelScheduled(reminderId);
  await sendEmail({
    to: appt.email,
    subject: `Cancelled: ${appt.service} on ${appt.date}`,
    html: cancellationHtml(appt),
  });
}

async function sendReschedule(appt, oldDate, oldTime, reminderId) {
  await cancelScheduled(reminderId);
  await sendEmail({
    to: appt.email,
    subject: `Rescheduled: ${appt.service} on ${appt.date}`,
    html: rescheduleHtml(appt, oldDate, oldTime),
  });
  let newReminderId = null;
  const rt = reminderTime(appt);
  if (rt) {
    const r = await sendEmail({
      to: appt.email,
      subject: `Reminder: ${appt.service} tomorrow`,
      html: reminderHtml(appt),
      scheduledAt: rt,
    });
    newReminderId = r && r.id ? r.id : null;
  }
  return newReminderId;
}

module.exports = { sendConfirmation, sendCancellation, sendReschedule, hasResend };
