import { parentPort, Worker } from 'node:worker_threads'
import { nextEvidenceAt, read, requests, stopAuth, usage } from './centaur.js'
import { evidence, evidenceStatus, noteVisible, saveFeedLinks } from './evidence.js'
import { counts, db, getState, removed, saveHistory, setState, suppress, type Ranges } from './db.js'
import { DAY, type OpenEvent, type OpenPosition, type Position } from './calls.js'

type Trader = {
  id: number; name: string; slug: string | null; avatarUrl: string | null
  source: {
    platform: string; handle: string | null; profileUrl: string | null
    avatarUrl: string | null; audienceCount: number | null
  } | null
}
type Asset = { id: number; name: string; symbol: string; resolvedAssetClass: string; logoUrl: string | null }
type Item = { id: number; positionId: number; traderId: number; assetId: number; direction: 'long' | 'short'; type: string }
type Group = {
  id: string; writtenAt: string; trader: { id: number }; source: { platform: string; url: string | null; identity: { handle: string | null } }
  events: Item[]
}

async function history(full: boolean) {
  if (!full && !getState('chronologyAsOf')) throw new Error('Awaiting first full sync')
  const events = await read<OpenEvent>('/events', { types: 'open' }, !full)
  const positions = await read<Position>('/positions', {}, !full)
  const traders = full ? await read<Trader>('/traders') : null
  const assets = full ? await read<Asset>('/assets') : null
  const appliedTimeRange = { events: events.appliedTimeRange, positions: positions.appliedTimeRange } as Ranges
  return {
    appliedTimeRange,
    save() {
      if (traders && assets) {
        const ids = new Set(traders.rows.map(t => t.id))
        for (const id of db.prepare<[], number>('SELECT id FROM traders').pluck().all()) {
          if (!ids.has(id)) suppress.run('traders', String(id))
        }
        const hidden = removed('traders')
        db.exec('DELETE FROM traders; DELETE FROM assets')
        const trader = db.prepare('INSERT OR REPLACE INTO traders VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        for (const t of traders.rows) {
          if (hidden.has(String(t.id))) continue
          const s = t.source
          // Centaur names some traders UNKNOWN TRADER; their handle says more.
          const name = s?.handle && (!t.name?.trim() || /^unknown trader$/i.test(t.name.trim())) ? `@${s.handle}` : t.name
          trader.run(t.id, name, t.slug, s?.platform, s?.handle, s?.profileUrl,
            t.avatarUrl ?? s?.avatarUrl, s?.audienceCount)
        }
        const asset = db.prepare('INSERT OR REPLACE INTO assets VALUES (?, ?, ?, ?, ?, 0)')
        for (const a of assets.rows) asset.run(a.id, a.name, a.symbol, a.resolvedAssetClass, a.logoUrl)
        db.exec('DELETE FROM feed WHERE traderId NOT IN (SELECT id FROM traders)')
      }
      saveHistory(events.rows, positions.rows, full, appliedTimeRange)
    },
  }
}

async function refresh() {
  const book = await read<OpenPosition>('/positions/open')
  return {
    appliedTimeRange: book.appliedTimeRange,
    save() {
      db.exec('DELETE FROM openPositions')
      const hidden = removed('traders')
      const positions = removed('positions')
      const open = db.prepare('INSERT OR REPLACE INTO openPositions VALUES (?, ?, ?, ?, ?)')
      for (const p of book.rows) {
        if (hidden.has(String(p.traderId)) || positions.has(String(p.id))) continue
        open.run(p.id, p.traderId, p.assetId, p.direction === 'long' ? 1 : -1, p.currentReturnPercentage)
      }
    },
  }
}

async function feed() {
  const since = getState<string>('since')
  const previous = getState<string>('previousSince')
  const startedAt = Date.now()
  const snapshot = !since || startedAt - (getState<number>('feedSnapshot') ?? 0) >= 3_600_000
  const params = { kinds: 'trade,view', limit: '100' }
  const replay = !snapshot && previous && previous !== since
    ? await read<Group>('/feed', { ...params, since: previous }) : null
  const page = await read<Group>('/feed', snapshot ? params : { ...params, since })
  const token = page.token ?? (!snapshot && since)
  if (!token) throw new Error('Missing feed change token')
  return {
    appliedTimeRange: page.appliedTimeRange,
    save() {
      const now = Date.now()
      if (snapshot) {
        const start = Date.parse(page.appliedTimeRange?.startTime ?? '')
        const end = Date.parse(page.appliedTimeRange?.endTime ?? '')
        if (!(start < end)) throw new Error('Invalid feed range')
        const ids = new Set(page.rows.map(g => g.id))
        const old = db.prepare<[number, number], string>(
          'SELECT messageId FROM feed WHERE postedAt >= ? AND postedAt <= ?').pluck()
        const gone = old.all(start, end).filter(id => !ids.has(id))
        for (const id of gone) suppress.run('messages', id)
        if (gone.length && getState('chronologyAsOf')) {
          db.prepare(`INSERT OR IGNORE INTO removed
            SELECT 'positions', json_extract(payload, '$.positionId') FROM events
            WHERE json_extract(payload, '$.messageId') IN (SELECT value FROM json_each(?))`).run(JSON.stringify(gone))
          saveHistory([], [], false)
        }
        db.exec('DELETE FROM feed')
        setState('feedSnapshot', startedAt)
      }
      const hidden = removed('traders')
      const hiddenMessages = removed('messages')
      const upsert = db.prepare('INSERT OR REPLACE INTO feed VALUES (?, ?, ?, ?, NULL, ?)')
      for (const g of [...(replay?.rows ?? []), ...page.rows]) {
        if (hidden.has(String(g.trader.id)) || hiddenMessages.has(g.id)) continue
        saveFeedLinks(g, now)
        const items = g.events.map(i => ({
          assetId: i.assetId, direction: i.direction === 'long' ? 1 : -1, kind: i.type,
        }))
        upsert.run(g.id, g.trader.id, Date.parse(g.writtenAt), g.source.platform, JSON.stringify(items))
      }
      db.prepare('DELETE FROM feed WHERE postedAt < ?').run(Date.now() - 7 * DAY)
      setState('previousSince', snapshot ? null : since)
      setState('since', token)
    },
  }
}

const jobs = {
  full: { interval: 3_600_000, run: () => history(true) },
  recent: { interval: 120_000, run: () => history(false) },
  refresh: { interval: 900_000, run: refresh },
  feed: { interval: 300_000, run: feed },
  evidence: { interval: 30_000, run: evidence },
}
type Job = keyof typeof jobs
type SyncState = { lastSuccess: number | null; error: string | null; appliedTimeRange?: unknown }
const names = Object.keys(jobs) as Job[]

export function status() {
  const states = names.map(name => {
    const s = getState<SyncState>(name) ?? { lastSuccess: null, error: null }
    const stale = !!s.error || !s.lastSuccess || Date.now() - s.lastSuccess > jobs[name].interval
    return [name, { ...s, stale }] as const
  })
  const budget = usage()
  return {
    jobs: Object.fromEntries(states), stale: !!budget.authError || !!budget.cooldownUntil || states.some(([, s]) => s.stale),
    rows: counts(), exclusions: getState('exclusions'), ...budget,
    evidence: evidenceStatus(), chronology: getState('chronology'), historyFrom: getState('historyFrom'),
    chronologyAsOf: getState('chronologyAsOf'), feedSnapshot: getState('feedSnapshot'),
  }
}

async function run(name: Job) {
  const start = Date.now()
  const before = requests
  const metrics = () => ({ requests: requests - before, durationMs: Date.now() - start })
  let error: string | null = null
  try {
    const result = await jobs[name].run()
    db.transaction(() => {
      result.save()
      setState(name, { lastSuccess: Date.now(), error, appliedTimeRange: result.appliedTimeRange, ...metrics() })
    })()
  } catch (e) {
    error = e instanceof Error ? e.message : 'Sync failed'
    const prior = getState<SyncState>(name) ?? { lastSuccess: null }
    setState(name, { ...prior, error, ...metrics() })
  }
  if (requests > before || error) console.log(name, { ...metrics(), error })
}

const due = { full: 0, recent: 0, refresh: 0, feed: 0, evidence: 0 }
let timer: ReturnType<typeof setTimeout> | undefined
let busy = false

/** A visitor opened a call with unchecked posts: check them as soon as the read guard allows. */
function hurryEvidence() {
  const soon = Math.max(Date.now() + 500, nextEvidenceAt() + 500)
  if (due.evidence <= soon) return
  due.evidence = soon
  if (!busy) { clearTimeout(timer); timer = setTimeout(tick, soon - Date.now()) }
}

async function tick() {
  busy = true
  for (const name of names) {
    if (Date.now() < due[name]) continue
    due[name] = Date.now() + jobs[name].interval
    await run(name)
  }
  busy = false
  timer = setTimeout(tick, Math.max(0, Math.min(...Object.values(due)) - Date.now()))
}

type EvidenceHint = { eventIds: number[]; hurry: boolean }
let worker: Worker | undefined

export function startSync() {
  worker = new Worker(new URL(import.meta.url))
  worker.on('message', stopAuth)
}

export function prioritizeEvidence(hint: EvidenceHint) {
  worker?.postMessage(hint)
}

// Only the worker owns the schedule, the visible set and the Centaur read guard.
if (parentPort) {
  parentPort.on('message', ({ eventIds, hurry }: EvidenceHint) => {
    for (const id of eventIds) noteVisible(id)
    if (hurry) hurryEvidence()
  })
  for (const name of names) {
    const state = getState<SyncState>(name)
    if (state?.lastSuccess && !state.error) due[name] = state.lastSuccess + jobs[name].interval
  }
  // The base feed stored links without an expiry. Only the short-lived cache may serve them.
  if (db.prepare('SELECT 1 FROM feed WHERE postUrl IS NOT NULL LIMIT 1').get()) {
    db.exec('UPDATE feed SET postUrl=NULL')
    setState('feedSnapshot', null)
    due.feed = 0
  }
  void tick()
}
