'use strict';

require('dotenv').config();
const Database = require('better-sqlite3');
const path = require('path');

/**
 * memoryManager.js
 * SQLite-backed persistent memory store shared across all agents.
 *
 * Schema:
 *   memory_store (key TEXT PK, value TEXT, updated_at TEXT)
 *   memory_log   (id INTEGER PK, key TEXT, value TEXT, written_at TEXT)
 */

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'minerva.db');

let _db = null;

function getDb() {
  if (!_db) {
    _db = new Database(DB_PATH);
    _db.pragma('journal_mode = WAL');
    _initSchema(_db);
  }
  return _db;
}

function _initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_store (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memory_log (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      key        TEXT NOT NULL,
      value      TEXT NOT NULL,
      written_at TEXT NOT NULL
    );
  `);
}

/**
 * Reads a value from persistent memory.
 * @param {string} key
 * @returns {string|null}
 */
function recall(key) {
  const row = getDb()
    .prepare('SELECT value FROM memory_store WHERE key = ?')
    .get(key);
  return row ? row.value : null;
}

/**
 * Writes (upserts) a value and appends an audit entry to memory_log.
 * @param {string} key
 * @param {string} value
 */
function remember(key, value) {
  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO memory_store (key, value, updated_at)
    VALUES (@key, @value, @now)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run({ key, value, now });

  db.prepare(
    'INSERT INTO memory_log (key, value, written_at) VALUES (?, ?, ?)'
  ).run(key, value, now);
}

/**
 * Deletes a key from the active memory store (log is preserved).
 * @param {string} key
 */
function forget(key) {
  getDb().prepare('DELETE FROM memory_store WHERE key = ?').run(key);
}

/**
 * Returns all active key-value pairs.
 * @returns {Array<{key: string, value: string, updated_at: string}>}
 */
function listAll() {
  return getDb().prepare('SELECT * FROM memory_store ORDER BY updated_at DESC').all();
}

/**
 * Closes the database (shared with signalStore if using the same DB_PATH).
 */
function close() {
  if (_db) {
    _db.close();
    _db = null;
  }
}

module.exports = { recall, remember, forget, listAll, close };
