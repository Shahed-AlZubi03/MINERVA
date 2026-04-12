'use strict';

require('dotenv').config();
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.SIGNALS_DB_PATH || path.join(__dirname, '..', 'data', 'signals.db');

// Ensure the data directory exists before opening the database.
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent read performance.
db.pragma('journal_mode = WAL');

// Initialise schema once on module load.
db.exec(`
  CREATE TABLE IF NOT EXISTS signals (
    signal_id        TEXT PRIMARY KEY,
    source           TEXT NOT NULL,
    raw_text         TEXT NOT NULL,
    language         TEXT NOT NULL CHECK(language IN ('ar', 'en')),
    timestamp        TEXT NOT NULL,
    credibility_score REAL NOT NULL DEFAULT 0.5,
    capability_tag   TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_signals_capability ON signals(capability_tag);
  CREATE INDEX IF NOT EXISTS idx_signals_timestamp  ON signals(timestamp);
`);

const stmtInsert = db.prepare(`
  INSERT INTO signals
    (signal_id, source, raw_text, language, timestamp, credibility_score, capability_tag)
  VALUES
    (@signal_id, @source, @raw_text, @language, @timestamp, @credibility_score, @capability_tag)
`);

const stmtByCapability = db.prepare(`
  SELECT * FROM signals
  WHERE capability_tag = ?
  ORDER BY timestamp DESC
`);

const stmtRecent = db.prepare(`
  SELECT * FROM signals
  WHERE timestamp >= datetime('now', ? || ' hours')
  ORDER BY timestamp DESC
`);

/**
 * Appends a new signal record to the store.
 *
 * @param {Object} data
 * @param {string}  data.source           - Origin of the signal (e.g. 'Reuters', 'internal')
 * @param {string}  data.raw_text         - Unprocessed signal content
 * @param {'ar'|'en'} data.language       - Detected or asserted language
 * @param {number}  [data.credibility_score=0.5] - Float between 0 and 1
 * @param {string}  data.capability_tag   - Domain tag (e.g. 'governance', 'security')
 * @returns {string} The generated signal_id (UUID v4)
 */
function insertSignal(data) {
  const signal_id = uuidv4();
  const timestamp = new Date().toISOString();

  stmtInsert.run({
    signal_id,
    source: data.source,
    raw_text: data.raw_text,
    language: data.language,
    timestamp,
    credibility_score: data.credibility_score ?? 0.5,
    capability_tag: data.capability_tag,
  });

  return signal_id;
}

/**
 * Returns all signals matching the given capability tag, newest first.
 *
 * @param {string} tag
 * @returns {Array<Object>}
 */
function queryByCapability(tag) {
  return stmtByCapability.all(tag);
}

/**
 * Returns signals received within the last N hours, newest first.
 *
 * @param {number} hours
 * @returns {Array<Object>}
 */
function queryRecent(hours) {
  return stmtRecent.all(`-${hours}`);
}

module.exports = { insertSignal, queryByCapability, queryRecent };
