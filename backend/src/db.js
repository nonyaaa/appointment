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

module.exports = db;
