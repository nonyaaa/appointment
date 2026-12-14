const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const db = require("./db");
const mailer = require("./mailer");

const PORT = Number(process.env.PORT || 4000);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "change-me";
const STEP = Number(process.env.SLOT_STEP_MIN || 30);
const CLOSED_DAYS = (process.env.CLOSED_DAYS ?? "0")
  .split(",")
  .filter((s) => s !== "")
  .map(Number);

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const fromMin = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

const OPEN = toMin(process.env.OPEN_TIME || "09:00");
const CLOSE = toMin(process.env.CLOSE_TIME || "17:00");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseDate(str) {
  if (!DATE_RE.test(str)) return null;
  const [y, m, d] = str.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

function todayString() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

function nowMinutes() {
  const t = new Date();
  return t.getHours() * 60 + t.getMinutes();
}

function newCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function getService(id) {
  return db.prepare("SELECT * FROM services WHERE id = ? AND active = 1").get(id);
}

function hasOverlap(date, startMin, endMin, excludeId) {
  const sql = excludeId
    ? `SELECT 1 FROM appointments
       WHERE date = ? AND status = 'confirmed' AND start_min < ? AND end_min > ? AND id <> ?
       LIMIT 1`
    : `SELECT 1 FROM appointments
       WHERE date = ? AND status = 'confirmed' AND start_min < ? AND end_min > ?
       LIMIT 1`;
  const args = excludeId ? [date, endMin, startMin, excludeId] : [date, endMin, startMin];
  const row = db.prepare(sql).get(...args);
  return Boolean(row);
}

function freeSlots(dateStr, duration) {
  const date = parseDate(dateStr);
  if (!date) return [];
  if (CLOSED_DAYS.includes(date.getDay())) return [];
  const today = todayString();
  if (dateStr < today) return [];

  const slots = [];
  for (let t = OPEN; t + duration <= CLOSE; t += STEP) {
    if (dateStr === today && t <= nowMinutes()) continue;
    if (!hasOverlap(dateStr, t, t + duration)) slots.push(fromMin(t));
  }
  return slots;
}

const publicAppointment = (row) => ({
  id: row.id,
  code: row.code,
  date: row.date,
  startTime: row.start_time,
  endTime: fromMin(row.end_min),
  service: row.service_name,
  serviceId: row.service_id,
  name: row.customer_name,
  email: row.email,
  phone: row.phone,
  notes: row.notes,
  partySize: row.party_size,
  status: row.status,
  createdAt: row.created_at,
});

const SELECT_APPT = `
  SELECT a.*, s.name AS service_name
  FROM appointments a JOIN services s ON s.id = a.service_id`;

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:3000" }));
app.use(express.json({ limit: "20kb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.get("/api/facilities", (_req, res) => {
  const rows = db
    .prepare("SELECT id, name, description FROM facilities WHERE active = 1 ORDER BY id")
    .all();
  res.json(rows);
});

app.get("/api/organizations", (req, res) => {
  const { facilityId } = req.query;
  const sql = facilityId
    ? "SELECT id, facility_id AS facilityId, name, description, location, rating, image_url AS imageUrl FROM organizations WHERE active = 1 AND facility_id = ? ORDER BY id"
    : "SELECT id, facility_id AS facilityId, name, description, location, rating, image_url AS imageUrl FROM organizations WHERE active = 1 ORDER BY id";
  const rows = facilityId ? db.prepare(sql).all(Number(facilityId)) : db.prepare(sql).all();
  res.json(rows);
});

app.get("/api/services", (req, res) => {
  const { organizationId } = req.query;
  const sql = organizationId
    ? `SELECT s.id, s.organization_id AS organizationId, s.name, s.description,
              s.duration_min AS durationMin, s.price_cents AS priceCents,
              o.name AS organizationName
       FROM services s LEFT JOIN organizations o ON o.id = s.organization_id
       WHERE s.active = 1 AND s.organization_id = ? ORDER BY s.id`
    : `SELECT s.id, s.organization_id AS organizationId, s.name, s.description,
              s.duration_min AS durationMin, s.price_cents AS priceCents,
              o.name AS organizationName
       FROM services s LEFT JOIN organizations o ON o.id = s.organization_id
       WHERE s.active = 1 ORDER BY s.id`;
  const rows = organizationId ? db.prepare(sql).all(Number(organizationId)) : db.prepare(sql).all();
  res.json(rows);
});

app.get("/api/availability", (req, res) => {
  const { date, serviceId } = req.query;
  if (!parseDate(String(date || ""))) {
    return res.status(400).json({ error: "Pick a valid date (YYYY-MM-DD)." });
  }
  const service = getService(Number(serviceId));
  if (!service) return res.status(400).json({ error: "Choose a service first." });
  res.json({ date, slots: freeSlots(date, service.duration_min) });
});

app.post("/api/appointments", async (req, res) => {
  const { serviceId, date, time, name, email, phone = "", notes = "", partySize = 1 } = req.body || {};

  const service = getService(Number(serviceId));
  if (!service) return res.status(400).json({ error: "Choose a service." });
  if (!parseDate(String(date || ""))) return res.status(400).json({ error: "Pick a valid date." });
  if (!TIME_RE.test(String(time || ""))) return res.status(400).json({ error: "Pick a time." });
  if (!name || String(name).trim().length < 2) {
    return res.status(400).json({ error: "Enter your full name." });
  }
  if (!EMAIL_RE.test(String(email || ""))) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  const party = Math.max(1, Math.min(20, Number(partySize) || 1));

  const startMin = toMin(time);
  const endMin = startMin + service.duration_min;

  const book = db.transaction(() => {
    // Re-check inside the transaction so two people cannot take the same slot.
    if (!freeSlots(date, service.duration_min).includes(time)) return null;
    const code = newCode();
    const info = db
      .prepare(
        `INSERT INTO appointments
           (code, service_id, date, start_time, start_min, end_min, customer_name, email, phone, notes, party_size)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        service.id,
        date,
        time,
        startMin,
        endMin,
        String(name).trim(),
        String(email).trim().toLowerCase(),
        String(phone).trim().slice(0, 40),
        String(notes).trim().slice(0, 500),
        party
      );
    return db.prepare(`${SELECT_APPT} WHERE a.id = ?`).get(info.lastInsertRowid);
  });

  let row;
  try {
    row = book();
  } catch (err) {
    if (String(err.code).startsWith("SQLITE_CONSTRAINT")) row = null;
    else throw err;
  }
  if (!row) {
    return res.status(409).json({ error: "That time was just taken. Please pick another slot." });
  }
  // Send confirmation email + schedule reminder (non-blocking for response).
  const appt = {
    code: row.code,
    date: row.date,
    startTime: row.start_time,
    endTime: fromMin(row.end_min),
    service: row.service_name,
    name: row.customer_name,
    email: row.email,
    phone: row.phone,
    notes: row.notes,
    partySize: row.party_size,
    durationMin: service.duration_min,
  };
  mailer.sendConfirmation(appt)
    .then(({ reminderId }) => {
      if (reminderId) db.prepare("UPDATE appointments SET reminder_id = ? WHERE id = ?").run(reminderId, row.id);
    })
    .catch((e) => console.error("[mailer] confirmation failed", e));
  res.status(201).json({ ...publicAppointment(row), emailSent: mailer.hasResend() });
});

// Customer looks up a booking by code + email.
app.get("/api/appointments/:code", (req, res) => {
  const email = String(req.query.email || "").trim().toLowerCase();
  if (!email) return res.status(400).json({ error: "Email is required." });
  const row = db
    .prepare(`${SELECT_APPT} WHERE a.code = ? AND a.email = ?`)
    .get(String(req.params.code).toUpperCase(), email);
  if (!row) return res.status(404).json({ error: "No booking matches that code and email." });
  res.json(publicAppointment(row));
});

// Customer cancels with their booking code and the email they used.
app.patch("/api/appointments/:code/cancel", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const row = db
    .prepare(`${SELECT_APPT} WHERE a.code = ? AND a.email = ?`)
    .get(String(req.params.code).toUpperCase(), email);
  if (!row) return res.status(404).json({ error: "No booking matches that code and email." });
  db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(row.id);
  const appt = {
    code: row.code, date: row.date, startTime: row.start_time, endTime: fromMin(row.end_min),
    service: row.service_name, name: row.customer_name, email: row.email, partySize: row.party_size,
  };
  mailer.sendCancellation(appt, row.reminder_id).catch((e) => console.error("[mailer] cancel failed", e));
  res.json({ ...publicAppointment(row), status: "cancelled" });
});

// Customer reschedules with booking code + email.
app.patch("/api/appointments/:code/reschedule", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const { date, time } = req.body || {};
  if (!parseDate(String(date || ""))) return res.status(400).json({ error: "Pick a valid date." });
  if (!TIME_RE.test(String(time || ""))) return res.status(400).json({ error: "Pick a time." });

  const row = db
    .prepare(`${SELECT_APPT} WHERE a.code = ? AND a.email = ?`)
    .get(String(req.params.code).toUpperCase(), email);
  if (!row) return res.status(404).json({ error: "No booking matches that code and email." });
  if (row.status !== "confirmed") return res.status(400).json({ error: "Only confirmed appointments can be rescheduled." });

  const service = db.prepare("SELECT * FROM services WHERE id = ?").get(row.service_id);
  if (!service) return res.status(400).json({ error: "Service not found." });

  const startMin = toMin(time);
  const endMin = startMin + service.duration_min;

  // closed days / past / hours checks
  const d = parseDate(date);
  if (CLOSED_DAYS.includes(d.getDay())) return res.status(400).json({ error: "We are closed that day." });
  if (date < todayString()) return res.status(400).json({ error: "Cannot book a past date." });
  if (startMin < OPEN || endMin > CLOSE) return res.status(400).json({ error: "Outside opening hours." });
  if (date === todayString() && startMin <= nowMinutes()) return res.status(400).json({ error: "That time has passed." });

  if (hasOverlap(date, startMin, endMin, row.id)) {
    return res.status(409).json({ error: "That time was just taken. Please pick another slot." });
  }

  const oldDate = row.date;
  const oldTime = row.start_time;
  db.prepare(
    "UPDATE appointments SET date = ?, start_time = ?, start_min = ?, end_min = ?, rescheduled_at = datetime('now') WHERE id = ?"
  ).run(date, time, startMin, endMin, row.id);

  const updated = db.prepare(`${SELECT_APPT} WHERE a.id = ?`).get(row.id);
  const appt = {
    code: updated.code, date: updated.date, startTime: updated.start_time, endTime: fromMin(updated.end_min),
    service: updated.service_name, name: updated.customer_name, email: updated.email, partySize: updated.party_size,
    durationMin: service.duration_min,
  };
  mailer.sendReschedule(appt, oldDate, oldTime, row.reminder_id)
    .then((newReminderId) => {
      if (newReminderId) db.prepare("UPDATE appointments SET reminder_id = ? WHERE id = ?").run(newReminderId, row.id);
    })
    .catch((e) => console.error("[mailer] reschedule failed", e));

  res.json({ ...publicAppointment(updated), status: updated.status });
});

// ---- Admin ----
function requireAdmin(req, res, next) {
  const given = Buffer.from(String(req.get("x-admin-token") || ""));
  const wanted = Buffer.from(ADMIN_TOKEN);
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) {
    return res.status(401).json({ error: "Wrong admin token." });
  }
  next();
}

app.get("/api/admin/appointments", requireAdmin, (req, res) => {
  const { date, status, serviceId } = req.query;
  const conds = [];
  const args = [];
  if (date) { conds.push("a.date = ?"); args.push(String(date)); }
  else { conds.push("a.date >= ?"); args.push(todayString()); }
  if (status && ["confirmed", "cancelled", "completed"].includes(status)) { conds.push("a.status = ?"); args.push(status); }
  if (serviceId) { conds.push("a.service_id = ?"); args.push(Number(serviceId)); }
  const sql = `${SELECT_APPT} WHERE ${conds.join(" AND ")} ORDER BY a.date, a.start_min`;
  const rows = db.prepare(sql).all(...args);
  res.json(rows.map(publicAppointment));
});

app.get("/api/admin/stats", requireAdmin, (req, res) => {
  const { date } = req.query;
  const d = date || todayString();
  const todayRows = db.prepare(`SELECT status, COUNT(*) AS c FROM appointments WHERE date = ? GROUP BY status`).all(d);
  const stats = { date: d, confirmed: 0, cancelled: 0, completed: 0, total: 0, upcoming: 0, revenueCents: 0 };
  for (const r of todayRows) { stats[r.status] = r.c; stats.total += r.c; }
  const up = db.prepare("SELECT COUNT(*) AS c FROM appointments WHERE date >= ? AND status = 'confirmed'").get(todayString());
  stats.upcoming = up.c;
  const rev = db.prepare(`SELECT COALESCE(SUM(s.price_cents * a.party_size),0) AS r FROM appointments a JOIN services s ON s.id=a.service_id WHERE a.date = ? AND a.status IN ('confirmed','completed')`).get(d);
  stats.revenueCents = rev.r;
  res.json(stats);
});

app.patch("/api/admin/appointments/:id", requireAdmin, (req, res) => {
  const { status } = req.body || {};
  if (!["confirmed", "cancelled", "completed"].includes(status)) {
    return res.status(400).json({ error: "Status must be confirmed, cancelled or completed." });
  }
  const before = db.prepare(`${SELECT_APPT} WHERE a.id = ?`).get(Number(req.params.id));
  try {
    const info = db
      .prepare("UPDATE appointments SET status = ? WHERE id = ?")
      .run(status, Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: "Appointment not found." });
  } catch (err) {
    if (String(err.code).startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "Another booking already holds that time." });
    }
    throw err;
  }
  const row = db.prepare(`${SELECT_APPT} WHERE a.id = ?`).get(Number(req.params.id));
  if (status === "cancelled" && before && before.status !== "cancelled") {
    const appt = {
      code: row.code, date: row.date, startTime: row.start_time, endTime: fromMin(row.end_min),
      service: row.service_name, name: row.customer_name, email: row.email, partySize: row.party_size,
    };
    mailer.sendCancellation(appt, row.reminder_id).catch((e) => console.error("[mailer] cancel failed", e));
  }
  res.json(publicAppointment(row));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Server error. Please try again." });
});

app.listen(PORT, () => console.log(`Slotwise API listening on http://localhost:${PORT}`));
