-- Slotwise appointment database (SQLite)

CREATE TABLE IF NOT EXISTS facilities (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  description   TEXT,
  active        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS organizations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  facility_id   INTEGER NOT NULL REFERENCES facilities(id),
  name          TEXT    NOT NULL,
  description   TEXT,
  location      TEXT,
  rating        REAL    DEFAULT 4.5,
  image_url     TEXT,
  active        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS services (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER REFERENCES organizations(id),
  name           TEXT    NOT NULL,
  description    TEXT,
  duration_min   INTEGER NOT NULL CHECK (duration_min > 0),
  price_cents    INTEGER NOT NULL DEFAULT 0,
  active         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS appointments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  code           TEXT    NOT NULL UNIQUE,            -- short reference shown to the customer
  service_id     INTEGER NOT NULL REFERENCES services(id),
  date           TEXT    NOT NULL,                   -- YYYY-MM-DD
  start_time     TEXT    NOT NULL,                   -- HH:MM (24h)
  start_min      INTEGER NOT NULL,                   -- minutes from midnight
  end_min        INTEGER NOT NULL,
  customer_name  TEXT    NOT NULL,
  email          TEXT    NOT NULL,
  phone          TEXT,
  notes          TEXT,
  party_size     INTEGER NOT NULL DEFAULT 1,
  reminder_id    TEXT,
  rescheduled_at TEXT,
  status         TEXT    NOT NULL DEFAULT 'confirmed'
                 CHECK (status IN ('confirmed', 'cancelled', 'completed')),
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments (date, status);

-- Safety net against double booking the exact same start time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_slot
  ON appointments (date, start_min) WHERE status = 'confirmed';
