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

module.exports = db;
