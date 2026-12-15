import { mkdirSync } from 'node:fs'
import { isMainThread } from 'node:worker_threads'
import Database from 'better-sqlite3'
import { chronology, normalizeCalls, type OpenEvent, type Position } from './calls.js'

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
  CREATE TABLE IF NOT EXISTS evidence (
    eventId INTEGER PRIMARY KEY, messageId TEXT NOT NULL, traderId INTEGER NOT NULL, positionId INTEGER NOT NULL,
    platform TEXT, handle TEXT, writtenAt INTEGER, postUrl TEXT, checkedAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS removed (
    kind TEXT, id TEXT, PRIMARY KEY(kind, id)
  );
  CREATE INDEX IF NOT EXISTS calls_trader ON calls(traderId, eventTime);
`)

// Upgrade the base database without losing the last good history or request ledger.
db.transaction(() => {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('calls') WHERE name='role'").get()) {
    db.exec(`
      ALTER TABLE assets ADD COLUMN isMajor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE calls ADD COLUMN openAt INTEGER;
      ALTER TABLE calls ADD COLUMN openPrice REAL;
      ALTER TABLE calls ADD COLUMN quoteSymbol TEXT;
      ALTER TABLE calls ADD COLUMN role TEXT;
      ALTER TABLE calls ADD COLUMN anchorEventId INTEGER;
      ALTER TABLE calls ADD COLUMN lagMs INTEGER;
      ALTER TABLE calls ADD COLUMN gapPct REAL;
      ALTER TABLE calls ADD COLUMN partial INTEGER;
      ALTER TABLE calls ADD COLUMN priorTraderIds TEXT;
      ALTER TABLE calls ADD COLUMN threadIds TEXT;
      CREATE INDEX calls_market ON calls(assetId, direction, eventTime);
      CREATE INDEX calls_anchor ON calls(anchorEventId, eventTime);
    `)
  }
})()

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

export const suppress = db.prepare('INSERT OR IGNORE INTO removed VALUES (?, ?)')
export function removed(kind: string) {
  return new Set(db.prepare<[string], string>('SELECT id FROM removed WHERE kind = ?').pluck().all(kind))
}

type Range = { startTime: string; endTime: string }
export type Ranges = { events: Range; positions: Range }

function bounds(ranges: Ranges) {
  const from = Math.max(Date.parse(ranges.events.startTime), Date.parse(ranges.positions.startTime))
  const asOf = Math.min(Date.parse(ranges.events.endTime), Date.parse(ranges.positions.endTime))
  if (!(from < asOf)) throw new Error('Invalid history range')
  return { from, asOf }
}

export function saveHistory(events: OpenEvent[], positions: Position[], full: boolean, ranges?: Ranges) {
  const { from, asOf } = ranges ? bounds(ranges) : {
    from: getState<number>('historyFrom')!, asOf: getState<number>('chronologyAsOf')!,
  }
  const traders = new Set(db.prepare<[], number>('SELECT id FROM traders').pluck().all())
  const assets = new Map(db.prepare<[], { id: number; symbol: string; name: string }>(
    'SELECT id, symbol, name FROM assets').all().map(a => [a.id, a]))

  const hiddenMessages = removed('messages')
  function merge<T extends OpenEvent | Position>(table: 'events' | 'positions', incoming: T[]): T[] {
    const old: T[] = db.prepare<[], string>(`SELECT payload FROM ${table}`).pluck().all().map(s => JSON.parse(s))
    const time = (r: T) => Date.parse('timeOfEvent' in r ? r.timeOfEvent : r.openAt!)
    const fresh = new Map(incoming.map(row => [row.id, row]))
    if (full) {
      for (const row of old) {
        if (!fresh.has(row.id) && time(row) >= from && time(row) <= asOf) suppress.run(table, String(row.id))
      }
      db.exec(`DELETE FROM ${table}`)
    }
    const hidden = removed(table)
    const positions = removed('positions')
    const valid = (r: T) => time(r) >= from && time(r) <= asOf && traders.has(r.traderId)
      && assets.has(r.assetId) && !hidden.has(String(r.id)) && (!('positionId' in r)
        || (!positions.has(String(r.positionId)) && !hiddenMessages.has(r.messageId ?? '')))
    const insert = db.prepare(`INSERT OR REPLACE INTO ${table} VALUES (?, ?)`)
    const discard = db.prepare(`DELETE FROM ${table} WHERE id = ?`)
    const rows: T[] = []
    for (const row of fresh.values()) {
      if (!valid(row)) { discard.run(row.id); continue }
      insert.run(row.id, JSON.stringify(row))
      rows.push(row)
    }
    if (!full) {
      for (const row of old) {
        if (fresh.has(row.id)) continue
        if (valid(row)) rows.push(row)
        else discard.run(row.id)
      }
    }
    return rows
  }

  const book = merge('positions', positions)
  const openings = merge('events', events)
  const { calls: rows, exclusions } = normalizeCalls(openings, book, asOf)
  if (exclusions.missingPosition) {
    db.exec("DELETE FROM events WHERE json_extract(payload, '$.positionId') NOT IN (SELECT id FROM positions)")
  }

  const { calls, headline, counts } = chronology(rows, from, asOf)
  db.exec('UPDATE assets SET isMajor = 0 WHERE isMajor = 1')
  const mark = db.prepare('UPDATE assets SET isMajor = 1 WHERE id = ?')
  for (const id of headline.excludedAssetIds) mark.run(id)
  const active = new Set(calls.flatMap(c => c.threadIds))
  const previous = db.prepare<[], number>('SELECT DISTINCT anchorEventId FROM calls WHERE anchorEventId IS NOT NULL')
  for (const id of previous.pluck().all()) if (!active.has(id)) suppress.run('threads', String(id))
  db.exec('DELETE FROM calls')
  const insert = db.prepare(`INSERT INTO calls VALUES (
    @eventId, @positionId, @messageId, @traderId, @assetId, @direction, @eventTime,
    @assumed, @retrospective, @openPriceStatus, @status1D, @return1D, @status7D, @return7D,
    @status30D, @return30D, @openAt, @openPrice, @quoteSymbol, @role, @anchorEventId, @lagMs,
    @gapPct, @partial, @priorTraderIds, @threadIds)`)
  for (const c of calls) insert.run({ ...c, assumed: +c.assumed, retrospective: +c.retrospective,
    partial: +c.partial, priorTraderIds: JSON.stringify(c.priorTraderIds), threadIds: JSON.stringify(c.threadIds) })
  db.exec(`DELETE FROM openPositions WHERE traderId NOT IN (SELECT id FROM traders)
    OR id IN (SELECT id FROM removed WHERE kind='positions');
    DELETE FROM evidence WHERE NOT EXISTS (
    SELECT 1 FROM calls c WHERE c.eventId=evidence.eventId AND c.traderId=evidence.traderId
    AND c.positionId=evidence.positionId AND c.messageId=evidence.messageId AND c.threadIds!='[]'
  )`)
  setState('exclusions', exclusions)
  setState('chronology', counts)
  setState('historyFrom', from)
  setState('chronologyAsOf', asOf)
  setState('headline', { ...headline, excludedAssets: headline.excludedAssetIds.map(id => assets.get(id)) })
}

// Rebuild a pre-upgrade snapshot before listening or starting the sync worker.
if (isMainThread) {
  const base = getState<{ appliedTimeRange: Ranges }>('full')
  if (base?.appliedTimeRange && !getState<{ all?: unknown }>('headline')?.all) {
    const ranges = getState('chronologyAsOf') ? undefined : base.appliedTimeRange
    db.transaction(() => saveHistory([], [], false, ranges))()
  }
}
