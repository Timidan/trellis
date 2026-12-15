import { setTimeout as sleep } from 'node:timers/promises'
import { parentPort } from 'node:worker_threads'
import { db, getState, setState } from './db.js'

const key = process.env.CENTAUR_API_KEY
let authError: string | number | null = key ? null : 'Missing CENTAUR_API_KEY'
export let requests = 0
const count = db.prepare<[number], number>('SELECT count(*) FROM attempts WHERE startedAt > ?').pluck()
const evidenceCount = db.prepare<[number], number>(
  "SELECT count(*) FROM attempts WHERE startedAt > ? AND path IN ('/messages','/positions/query')").pluck()
const lastBatch = db.prepare<[], number>(
  "SELECT startedAt FROM attempts WHERE path IN ('/messages','/positions/query') ORDER BY startedAt DESC LIMIT 1").pluck()
const last = db.prepare<[], number>('SELECT startedAt FROM attempts ORDER BY startedAt DESC LIMIT 1').pluck()
const start = db.prepare('INSERT INTO attempts (startedAt, path) VALUES (?, ?)')
const finish = db.prepare('UPDATE attempts SET status = ? WHERE rowid = ?')

// The ledger and cooldown are shared in SQLite. Authentication stops only until restart.
export function stopAuth(status: number) {
  authError = status
  parentPort?.postMessage(status)
}

export function usage() {
  const until = getState<number>('cooldownUntil') ?? 0
  return {
    requestsLastHour: count.get(Date.now() - 3_600_000)!,
    evidenceRequestsLastHour: evidenceCount.get(Date.now() - 3_600_000)!,
    cooldownUntil: until > Date.now() ? until : null, authError,
  }
}

const reserve = db.transaction((path: string) => {
  const state = usage()
  if (authError) throw new Error('Centaur authentication stopped')
  if (state.cooldownUntil) throw new Error('Centaur cooldown active')
  if (state.requestsLastHour >= 650) throw new Error('Local hourly limit reached')
  if (path === '/messages' || path === '/positions/query') {
    // Leave the planned 104-request reserve for core syncs, including during restarts.
    if (state.evidenceRequestsLastHour >= 120 || state.requestsLastHour >= 650 - 104 ||
        Date.now() - (lastBatch.get() ?? 0) < 15_000) {
      throw new Error('Evidence refresh deferred')
    }
  }
  return start.run(Date.now(), path).lastInsertRowid
})

/** The earliest time the read guard allows the next post check. */
export const nextEvidenceAt = () => (lastBatch.get() ?? 0) + 15_000

function retryTime(header: string | null) {
  const now = Date.now()
  if (header && /^\d+$/.test(header)) return now + Number(header) * 1000
  const date = header && Date.parse(header)
  return date && date > now ? date : now + 900_000
}

type Page<T> = {
  results: T[]
  meta: {
    hasMore: boolean
    nextCursor: string | null
    appliedTimeRange?: { startTime: string | null; endTime: string | null }
  }
}

async function request<T>(path: string, params: URLSearchParams): Promise<Page<T>> {
  const delay = (last.get() ?? 0) + 250 - Date.now()
  if (delay > 0) await sleep(delay)
  const id = reserve.immediate(path)
  requests++
  let response: Response
  try {
    response = await fetch(`https://api.centaur.io/v2${path}?${params}`, {
      headers: { 'x-api-key': key! }, redirect: 'error', signal: AbortSignal.timeout(30_000),
    })
  } catch {
    finish.run(0, id)
    throw new Error(`${path} network error`)
  }
  const { status } = response
  finish.run(status, id)
  if (status === 429) setState('cooldownUntil', retryTime(response.headers.get('retry-after')))
  if (status === 401 || status === 403) stopAuth(status)
  if (!response.ok) throw new Error(`${path} HTTP ${status}`)
  const body = await response.json().catch(() => null)
  if (!body?.success || !Array.isArray(body.data?.results) || typeof body.data.meta?.hasMore !== 'boolean') {
    throw new Error(`${path} invalid response`)
  }
  return body.data
}

export async function read<T>(path: string, params: Record<string, string> = {}, firstOnly = false) {
  const query = new URLSearchParams({ limit: '200', ...params })
  const mode = query.has('since') ? 'since' : 'cursor'
  const seen = new Set([query.get(mode)])
  const rows: T[] = []
  let appliedTimeRange, token
  for (;;) {
    const { results, meta } = await request<T>(path, query)
    rows.push(...results)
    appliedTimeRange ??= meta.appliedTimeRange
    // A scroll-back starts from the newest page. Change polls advance with each page.
    if (mode === 'since') token = meta.nextCursor ?? token ?? query.get('since')
    else if (!token) token = meta.nextCursor
    if (!meta.hasMore || firstOnly) return { rows, appliedTimeRange, token, hasMore: meta.hasMore }
    if (!meta.nextCursor || seen.has(meta.nextCursor)) throw new Error(`${path} invalid or repeated cursor`)
    seen.add(meta.nextCursor)
    query.set(mode, meta.nextCursor)
  }
}
