import { read, requests, usage } from './centaur.js'
import { counts, db, getState, saveHistory, setState } from './db.js'
import type { OpenEvent, OpenPosition, Position } from './calls.js'

type Trader = {
  id: number; name: string; slug: string | null; avatarUrl: string | null
  source: {
    platform: string; handle: string | null; profileUrl: string | null
    avatarUrl: string | null; audienceCount: number | null
  } | null
}
type Asset = { id: number; name: string; symbol: string; resolvedAssetClass: string; logoUrl: string | null }
type Item = { assetId: number; direction: 'long' | 'short'; type?: string }
type Group = {
  id: string; writtenAt: string; trader: { id: number }; source: { platform: string; url: string | null }
  events: Item[]; views: Item[]
}

async function history(full: boolean) {
  if (!full && !getState<SyncState>('full')?.lastSuccess) throw new Error('Awaiting first full sync')
  const events = await read<OpenEvent>('/events', { types: 'open' }, !full)
  const positions = await read<Position>('/positions', {}, !full)
  const traders = full ? await read<Trader>('/traders') : null
  const assets = full ? await read<Asset>('/assets') : null
  const book = full ? null : await read<OpenPosition>('/positions/open')
  return {
    appliedTimeRange: { events: events.appliedTimeRange, positions: positions.appliedTimeRange },
    save() {
      saveHistory(events.rows, positions.rows, full)
      if (traders && assets) {
        db.exec('DELETE FROM traders; DELETE FROM assets')
        const trader = db.prepare('INSERT OR REPLACE INTO traders VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        for (const t of traders.rows) {
          const s = t.source
          trader.run(t.id, t.name, t.slug, s?.platform, s?.handle, s?.profileUrl,
            t.avatarUrl ?? s?.avatarUrl, s?.audienceCount)
        }
        const asset = db.prepare('INSERT OR REPLACE INTO assets VALUES (?, ?, ?, ?, ?)')
        for (const a of assets.rows) asset.run(a.id, a.name, a.symbol, a.resolvedAssetClass, a.logoUrl)
      }
      if (book) {
        db.exec('DELETE FROM openPositions')
        const open = db.prepare('INSERT OR REPLACE INTO openPositions VALUES (?, ?, ?, ?, ?)')
        for (const p of book.rows) {
          open.run(p.id, p.traderId, p.assetId, p.direction === 'long' ? 1 : -1, p.currentReturnPercentage)
        }
      }
    },
  }
}

async function feed() {
  const since = getState<string>('since')
  const snapshot = !since || Date.now() - (getState<number>('feedSnapshot') ?? 0) >= 3_600_000
  const params = { kinds: 'trade,view', limit: '100', ...(!snapshot && { since }) }
  const { rows, appliedTimeRange, token } = await read<Group>('/feed', params)
  if (!token) throw new Error('Missing feed change token')
  return {
    appliedTimeRange,
    save() {
      if (snapshot) {
        db.exec('DELETE FROM feed')
        setState('feedSnapshot', Date.now())
      }
      const upsert = db.prepare('INSERT OR REPLACE INTO feed VALUES (?, ?, ?, ?, ?, ?)')
      for (const g of rows) {
        const items = [...g.events, ...g.views].map(i => ({
          assetId: i.assetId, direction: i.direction === 'long' ? 1 : -1, kind: i.type ?? 'view',
        }))
        upsert.run(g.id, g.trader.id, Date.parse(g.writtenAt), g.source.platform, g.source.url, JSON.stringify(items))
      }
      setState('since', token)
    },
  }
}

const jobs = {
  full: { interval: 3_600_000, run: () => history(true) },
  refresh: { interval: 900_000, run: () => history(false) },
  feed: { interval: 60_000, run: feed },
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
  return {
    jobs: Object.fromEntries(states), stale: states.some(([, s]) => s.stale),
    rows: counts(), exclusions: getState('exclusions'), ...usage(),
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
  console.log(name, { ...metrics(), error })
}

export async function schedule() {
  const due = { full: 0, refresh: 0, feed: 0 }
  async function tick() {
    for (const name of names) {
      if (Date.now() < due[name]) continue
      due[name] = Date.now() + jobs[name].interval
      await run(name)
    }
    setTimeout(tick, Math.max(0, Math.min(...Object.values(due)) - Date.now()))
  }
  await tick()
}
