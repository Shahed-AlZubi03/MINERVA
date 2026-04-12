'use strict';

require('dotenv').config();
const Database = require('better-sqlite3');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

/**
 * signalStore.js
 * Append-only SQLite table for all incoming intelligence signals.
 * Uses better-sqlite3 for synchronous, high-performance access.
 */

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'minerva.db');

let _db = null;

function getDb() {
  if (!_db) {
    _db = new Database(DB_PATH);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    _initSchema(_db);
  }
  return _db;
}

function _initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS signals (
      signal_id        TEXT PRIMARY KEY,
      source           TEXT NOT NULL,
      raw_text         TEXT NOT NULL,
      language         TEXT NOT NULL CHECK(language IN ('ar', 'en')),
      timestamp        TEXT NOT NULL,
      credibility_score REAL NOT NULL CHECK(credibility_score BETWEEN 0 AND 1),
      capability_tag   TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_signals_capability ON signals(capability_tag);
    CREATE INDEX IF NOT EXISTS idx_signals_timestamp  ON signals(timestamp);
  `);
}

/**
 * Inserts a new signal record.
 * @param {{
 *   source: string,
 *   raw_text: string,
 *   language: 'ar'|'en',
 *   credibility_score: number,
 *   capability_tag: string,
 *   timestamp?: string   // ISO-8601; defaults to now
 * }} data
 * @returns {string} The generated signal_id
 */
function insertSignal(data) {
  const db = getDb();
  const signal_id = uuidv4();
  const timestamp = data.timestamp || new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO signals
      (signal_id, source, raw_text, language, timestamp, credibility_score, capability_tag)
    VALUES
      (@signal_id, @source, @raw_text, @language, @timestamp, @credibility_score, @capability_tag)
  `);

  stmt.run({
    signal_id,
    source: data.source,
    raw_text: data.raw_text,
    language: data.language,
    timestamp,
    credibility_score: data.credibility_score,
    capability_tag: data.capability_tag,
  });

  return signal_id;
}

/**
 * Returns all signals whose capability_tag matches the given value.
 * @param {string} tag
 * @returns {Array<Object>}
 */
function queryByCapability(tag) {
  const db = getDb();
  return db
    .prepare('SELECT * FROM signals WHERE capability_tag = ? ORDER BY timestamp DESC')
    .all(tag);
}

/**
 * Returns signals inserted within the last N hours.
 * @param {number} hours
 * @returns {Array<Object>}
 */
function queryRecent(hours) {
  const db = getDb();
  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  return db
    .prepare('SELECT * FROM signals WHERE timestamp >= ? ORDER BY timestamp DESC')
    .all(since);
}

/**
 * Closes the database connection (useful for tests / graceful shutdown).
 */
function close() {
  if (_db) {
    _db.close();
    _db = null;
  }
}

module.exports = { insertSignal, queryByCapability, queryRecent, close };
