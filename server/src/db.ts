import { mkdirSync } from 'node:fs'
import Database from 'better-sqlite3'
import { normalizeCalls, type OpenEvent, type Position } from './calls.js'

mkdirSync('data', { recursive: true })
export const db = new Database('data/trellis.db')
db.pragma('journal_mode = WAL')
db.exec(`
  CREATE TABLE IF NOT EXISTS attempts (startedAt INTEGER NOT NULL, path TEXT NOT NULL, status INTEGER);
  CREATE INDEX IF NOT EXISTS attempts_time ON attempts(startedAt);
  CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS positions (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS openPositions (
    id INTEGER PRIMARY KEY, traderId INTEGER, assetId INTEGER, direction INTEGER, currentReturn REAL
  );
  CREATE TABLE IF NOT EXISTS traders (
    id INTEGER PRIMARY KEY, name TEXT, slug TEXT, platform TEXT, handle TEXT,
    profileUrl TEXT, avatarUrl TEXT, audienceCount INTEGER
  );
  CREATE TABLE IF NOT EXISTS assets (
    id INTEGER PRIMARY KEY, name TEXT, symbol TEXT, assetClass TEXT, logoUrl TEXT
  );
  CREATE TABLE IF NOT EXISTS feed (
    messageId TEXT PRIMARY KEY, traderId INTEGER, postedAt INTEGER NOT NULL,
    platform TEXT, postUrl TEXT, items TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS calls (
    eventId INTEGER PRIMARY KEY, positionId INTEGER, messageId TEXT, traderId INTEGER,
    assetId INTEGER, direction INTEGER, eventTime INTEGER NOT NULL,
    assumed INTEGER NOT NULL, retrospective INTEGER NOT NULL, openPriceStatus TEXT,
    status1D TEXT, return1D REAL, status7D TEXT, return7D REAL, status30D TEXT, return30D REAL
  );
  CREATE INDEX IF NOT EXISTS calls_trader ON calls(traderId, eventTime);
`)

const readState = db.prepare<[string], string>('SELECT value FROM state WHERE key = ?').pluck()
const writeState = db.prepare('INSERT OR REPLACE INTO state VALUES (?, ?)')

export function getState<T>(key: string): T | null {
  const value = readState.get(key)
  return value ? JSON.parse(value) : null
}

export function setState(key: string, value: unknown) {
  writeState.run(key, JSON.stringify(value))
}

export function counts() {
  return Object.fromEntries(['events', 'positions', 'traders', 'assets', 'openPositions', 'calls', 'feed']
    .map(table => [table, db.prepare(`SELECT count(*) FROM ${table}`).pluck().get()]))
}

// The short refresh merges into the two inputs before applying the same collapse as a full read.
export function saveHistory(events: OpenEvent[], positions: Position[], full: boolean) {
  function merge<T extends { id: number }>(table: string, rows: T[]): T[] {
    if (full) db.exec(`DELETE FROM ${table}`)
    const insert = db.prepare(`INSERT OR REPLACE INTO ${table} VALUES (?, ?)`)
    for (const row of rows) insert.run(row.id, JSON.stringify(row))
    return db.prepare<[], string>(`SELECT payload FROM ${table}`).pluck().all().map(s => JSON.parse(s))
  }
  const { calls, exclusions } = normalizeCalls(merge('events', events), merge('positions', positions))
  db.exec('DELETE FROM calls')
  const insert = db.prepare(`INSERT INTO calls VALUES (
    @eventId, @positionId, @messageId, @traderId, @assetId, @direction, @eventTime,
    @assumed, @retrospective, @openPriceStatus, @status1D, @return1D, @status7D, @return7D,
    @status30D, @return30D)`)
  for (const c of calls) insert.run({ ...c, assumed: +c.assumed, retrospective: +c.retrospective })
  setState('exclusions', exclusions)
}

export function listTraders() {
  const rows = db.prepare(`
    WITH history AS (
      SELECT *, CASE WHEN NOT retrospective THEN return7D END AS score FROM calls
    ), book AS (
      SELECT traderId, count(*) AS n FROM openPositions GROUP BY traderId
    )
    SELECT h.traderId AS id, t.name, t.slug, t.platform, t.handle, t.profileUrl, t.avatarUrl,
      t.audienceCount, json_group_array(DISTINCT a.assetClass ORDER BY a.assetClass)
        FILTER (WHERE a.assetClass IS NOT NULL) AS assetClasses,
      count(*) AS callCount, count(score) AS scored7D, 100 * avg(score > 0) AS winRate7D,
      avg(score) AS meanReturn7D, max(h.eventTime) AS lastCallTime,
      CASE WHEN ? THEN coalesce(book.n, 0) END AS openPositionCount
    FROM history h LEFT JOIN traders t ON t.id = h.traderId
    LEFT JOIN assets a ON a.id = h.assetId LEFT JOIN book ON book.traderId = h.traderId
    GROUP BY h.traderId ORDER BY t.name COLLATE NOCASE, h.traderId
  `).all(+!!getState<{ lastSuccess: number }>('refresh')?.lastSuccess) as { assetClasses: string }[]
  return rows.map(r => ({ ...r, assetClasses: JSON.parse(r.assetClasses) }))
}

export function listCalls(ids: number[], since: number, limit: number, timed: boolean) {
  const rows = db.prepare(`
    SELECT c.*, o.currentReturn, a.name AS assetName, a.symbol, a.assetClass, a.logoUrl
    FROM calls c LEFT JOIN assets a ON a.id = c.assetId
    LEFT JOIN openPositions o ON o.id = c.positionId AND o.traderId = c.traderId
      AND o.assetId = c.assetId AND o.direction = c.direction
    WHERE c.traderId IN (SELECT value FROM json_each(?)) AND c.eventTime >= ?
      AND (NOT ? OR NOT c.retrospective)
    ORDER BY c.eventTime DESC, c.eventId DESC LIMIT ?
  `).all(JSON.stringify(ids), since, +timed, limit) as { assumed: number; retrospective: number }[]
  return rows.map(r => ({ ...r, assumed: !!r.assumed, retrospective: !!r.retrospective }))
}

export function listFeed(limit: number) {
  const rows = db.prepare('SELECT * FROM feed ORDER BY postedAt DESC, messageId DESC LIMIT ?')
    .all(limit) as { items: string }[]
  return rows.map(r => ({ ...r, items: JSON.parse(r.items) }))
}
