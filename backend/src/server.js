const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const db = require("./db");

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

function hasOverlap(date, startMin, endMin) {
  const row = db
    .prepare(
      `SELECT 1 FROM appointments
       WHERE date = ? AND status = 'confirmed' AND start_min < ? AND end_min > ?
       LIMIT 1`
    )
    .get(date, endMin, startMin);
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
  name: row.customer_name,
  email: row.email,
  phone: row.phone,
  notes: row.notes,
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

app.get("/api/services", (_req, res) => {
  const rows = db
    .prepare(
      `SELECT id, name, description, duration_min AS durationMin, price_cents AS priceCents
       FROM services WHERE active = 1 ORDER BY id`
    )
    .all();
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

app.post("/api/appointments", (req, res) => {
  const { serviceId, date, time, name, email, phone = "", notes = "" } = req.body || {};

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

  const startMin = toMin(time);
  const endMin = startMin + service.duration_min;

  const book = db.transaction(() => {
    // Re-check inside the transaction so two people cannot take the same slot.
    if (!freeSlots(date, service.duration_min).includes(time)) return null;
    const code = newCode();
    const info = db
      .prepare(
        `INSERT INTO appointments
           (code, service_id, date, start_time, start_min, end_min, customer_name, email, phone, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        String(notes).trim().slice(0, 500)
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
  res.status(201).json(publicAppointment(row));
});

// Customer cancels with their booking code and the email they used.
app.patch("/api/appointments/:code/cancel", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const row = db
    .prepare(`${SELECT_APPT} WHERE a.code = ? AND a.email = ?`)
    .get(String(req.params.code).toUpperCase(), email);
  if (!row) return res.status(404).json({ error: "No booking matches that code and email." });
  db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(row.id);
  res.json({ ...publicAppointment(row), status: "cancelled" });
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
  const { date } = req.query;
  const rows = date
    ? db.prepare(`${SELECT_APPT} WHERE a.date = ? ORDER BY a.start_min`).all(String(date))
    : db
        .prepare(`${SELECT_APPT} WHERE a.date >= ? ORDER BY a.date, a.start_min`)
        .all(todayString());
  res.json(rows.map(publicAppointment));
});

app.patch("/api/admin/appointments/:id", requireAdmin, (req, res) => {
  const { status } = req.body || {};
  if (!["confirmed", "cancelled", "completed"].includes(status)) {
    return res.status(400).json({ error: "Status must be confirmed, cancelled or completed." });
  }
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
  res.json(publicAppointment(row));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Server error. Please try again." });
});

app.listen(PORT, () => console.log(`Slotwise API listening on http://localhost:${PORT}`));
