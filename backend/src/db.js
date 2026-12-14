const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

const dbDir = path.resolve(__dirname, "../../database");
const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(dbDir, "appointments.db");

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(fs.readFileSync(path.join(dbDir, "schema.sql"), "utf8"));

const { n } = db.prepare("SELECT COUNT(*) AS n FROM services").get();
if (n === 0) {
  db.exec(fs.readFileSync(path.join(dbDir, "seed.sql"), "utf8"));
}

// Lightweight migrations for older databases.
function addColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}
addColumn("appointments", "party_size", "INTEGER NOT NULL DEFAULT 1");
addColumn("appointments", "reminder_id", "TEXT");
addColumn("appointments", "rescheduled_at", "TEXT");
addColumn("services", "organization_id", "INTEGER REFERENCES organizations(id)");
addColumn("appointments", "organization_id", "INTEGER REFERENCES organizations(id)");

// Ensure demo facilities/organizations exist (for databases created before this feature).
const facilityCount = db.prepare("SELECT COUNT(*) AS n FROM facilities").get().n;
if (facilityCount === 0) {
  db.exec(`INSERT INTO facilities (name, description) VALUES
    ('Health & Wellness', 'Clinics, therapy and wellness centers'),
    ('Beauty & Personal Care', 'Salons, spas and grooming'),
    ('Fitness & Training', 'Gyms, studios and coaching')`);
  db.exec(`INSERT INTO organizations (facility_id, name, description, location, rating) VALUES
    (1, 'Downtown Wellness Clinic', 'Primary care and therapy appointments.', '12 Main St', 4.8),
    (1, 'City Physio Studio', 'Physiotherapy and rehab sessions.', '45 River Rd', 4.7),
    (2, 'Glow Beauty Salon', 'Hair, skin and nail services.', '8 Market Ave', 4.9),
    (2, 'Serenity Spa', 'Massage and relaxation treatments.', '22 Park Lane', 4.6),
    (3, 'Peak Fitness Studio', 'Personal training and classes.', '9 Gym St', 4.8),
    (3, 'Zen Yoga Collective', 'Yoga and mindfulness sessions.', '3 Hill Rd', 4.7)`);
}

// In databases created before facilities existed, all services were attached to the first
// organization. Move the physio service back to the second organization.
db.prepare("UPDATE services SET organization_id = 2 WHERE name = 'Extended session' AND organization_id = 1 AND EXISTS (SELECT 1 FROM organizations WHERE id = 2)").run();

// Assign any service without an organization to the first organization.
const firstOrg = db.prepare("SELECT id FROM organizations ORDER BY id LIMIT 1").get();
if (firstOrg) {
  db.prepare("UPDATE services SET organization_id = ? WHERE organization_id IS NULL").run(firstOrg.id);
  db.prepare("UPDATE appointments SET organization_id = ? WHERE organization_id IS NULL AND service_id IN (SELECT id FROM services WHERE organization_id = ?)").run(firstOrg.id, firstOrg.id);
}

// Add demo services for organizations that have none (idempotent).
const extraServices = [
  [ "Glow Beauty Salon", "Hair styling", "Cut and style appointment.", 60, 5000 ],
  [ "Serenity Spa", "Relaxation massage", "60-minute full body massage.", 60, 7000 ],
  [ "Peak Fitness Studio", "Personal training", "One-on-one training session.", 45, 6500 ],
  [ "Zen Yoga Collective", "Yoga class", "Guided group yoga session.", 60, 2500 ],
];
const insertSvc = db.prepare(`
  INSERT INTO services (organization_id, name, description, duration_min, price_cents)
  SELECT o.id, ?, ?, ?, ? FROM organizations o
  WHERE o.name = ? AND NOT EXISTS (
    SELECT 1 FROM services s WHERE s.organization_id = o.id AND s.name = ?
  )
`);
for (const [orgName, name, desc, dur, price] of extraServices) {
  insertSvc.run(name, desc, dur, price, orgName, name);
}

module.exports = db;