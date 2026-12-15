import { DAY, median, outcomes, percent, type Role } from './calls.js'
import { db, getState } from './db.js'
import { noteVisible } from './evidence.js'
import { clusterQuorums } from './quorums.js'
import { hurryEvidence } from './sync.js'

export class ReadError extends Error {
  constructor(public status: 400 | 404 | 410 | 503, public code: string, message: string) { super(message) }
}

function positive(value: string) {
  return /^\d+$/.test(value) && Number.isSafeInteger(+value) && +value > 0
}

export function idOf(value: string) {
  if (!positive(value)) throw new ReadError(400, 'INVALID_ID', 'Expected a positive integer ID.')
  return +value
}

export function setIds(input: string) {
  const parts = input.split(',')
  const ids = parts.map(Number)
  if (ids.length < 3 || ids.length > 10 || !parts.every(positive) || new Set(ids).size !== ids.length) {
    throw new ReadError(400, 'INVALID_SET', 'Select 3–10 distinct traders.')
  }
  return ids
}

function missing(kind: 'threads' | 'traders', id: number): never {
  if (db.prepare('SELECT 1 FROM removed WHERE kind = ? AND id = ?').get(kind, String(id))) {
    throw new ReadError(410, 'REMOVED', 'This item is no longer available.')
  }
  throw new ReadError(404, 'NOT_FOUND', 'Item not found.')
}

function cursor(time: number, id: number) {
  return Buffer.from(`${time},${id}`).toString('base64url')
}

export function page({ limit = '20', cursor: token }: Record<string, string | undefined>) {
  if (!positive(limit) || +limit > 50) throw new ReadError(400, 'INVALID_LIMIT', 'Limit must be 1–50.')
  if (token === undefined) return { limit: +limit, time: Number.MAX_SAFE_INTEGER, id: Number.MAX_SAFE_INTEGER }
  const [time, id] = Buffer.from(token, 'base64url').toString().split(',')
  if (!positive(time) || !positive(id) || cursor(+time, +id) !== token) {
    throw new ReadError(400, 'INVALID_CURSOR', 'Invalid cursor.')
  }
  return { limit: +limit, time: +time, id: +id }
}
type Page = ReturnType<typeof page>

const profile = 't.name, t.platform, t.handle, t.profileUrl, t.avatarUrl'
const market = 'c.assetId, a.name AS assetName, a.symbol, a.assetClass, a.logoUrl, a.isMajor, c.direction'
const price = 'c.eventId, c.eventTime AS at, c.openPrice AS price, c.openPriceStatus AS priceStatus, c.quoteSymbol'
const eligible = "c.role NOT IN ('untimed','partial')"
type Trader = {
  id: number; name: string; platform: string | null; handle: string | null
  profileUrl: string | null; avatarUrl: string | null
}
type Member = Omit<Trader, 'id'> & {
  traderId: number; eventId: number; at: number; price: number | null
  priceStatus: string | null; quoteSymbol: string | null
  postUrl: string | null; sourceState: string
}

export function traders() {
  return db.prepare(`SELECT t.id, ${profile}, t.audienceCount, count(*) AS callCount,
      count(*) FILTER (WHERE ${eligible}) AS eligibleCalls
    FROM traders t JOIN calls c ON t.id = c.traderId
    GROUP BY t.id ORDER BY t.name COLLATE NOCASE, t.id`).all()
}

type Thread = {
  id: number; lastJoinAt: number; assetId: number; symbol: string; assetName: string; assetClass: string
  logoUrl: string | null; major: boolean; direction: number; partial: boolean
  first: Member[]; joined: (Member & { lagMs: number; gapPct: number | null })[]
}

function threads(ids: number[]) {
  const rows = db.prepare(`
    SELECT j.value AS id, ${market}, c.partial, c.anchorEventId, c.lagMs, c.gapPct,
      c.traderId, t.name, coalesce(e.platform,t.platform) AS platform, coalesce(e.handle,t.handle) AS handle,
      t.profileUrl, t.avatarUrl, ${price}, e.postUrl,
      CASE WHEN e.postUrl IS NOT NULL THEN 'available'
           WHEN c.messageId IS NULL OR e.eventId IS NOT NULL OR r.id IS NOT NULL THEN 'unavailable'
           ELSE 'checking' END AS sourceState
    FROM calls c JOIN assets a ON a.id = c.assetId JOIN traders t ON t.id = c.traderId
    LEFT JOIN removed r ON r.kind='messages' AND r.id=c.messageId
    LEFT JOIN evidence e ON e.eventId=c.eventId AND e.expiresAt > ? AND r.id IS NULL
    JOIN json_each(c.threadIds) j WHERE j.value IN (SELECT value FROM json_each(?))
    ORDER BY c.eventTime, c.eventId`).all(Date.now(), JSON.stringify(ids)) as (Member & {
      id: number; assetId: number; symbol: string; assetName: string; assetClass: string
      logoUrl: string | null; direction: number; isMajor: number; partial: number
      anchorEventId: number | null; lagMs: number; gapPct: number | null
    })[]
  if (rows.some(r => r.sourceState === 'checking')) hurryEvidence()
  const groups = new Map<number, Thread>()
  for (const { id, assetId, symbol, assetName, assetClass, logoUrl, direction, isMajor, partial,
    anchorEventId, lagMs, gapPct, ...member } of rows) {
    noteVisible(member.eventId)
    let thread = groups.get(id)
    if (!thread) {
      thread = { id, assetId, symbol, assetName, assetClass, logoUrl, major: !!isMajor,
        direction, lastJoinAt: 0, partial: false, first: [], joined: [] }
      groups.set(id, thread)
    }
    if (anchorEventId === id) {
      thread.joined.push({ ...member, lagMs, gapPct })
      thread.lastJoinAt = member.at
      thread.partial = !!partial
    } else thread.first.push(member)
  }
  return ids.map(id => groups.get(id) ?? missing('threads', id))
}

export function thread(id: number) {
  const row = threads([id])[0]
  const earlier = db.prepare<[number], { threadId: number; name: string; traderId: number; lagMs: number }>(`
    SELECT f.eventId AS threadId, t.name, f.traderId, c.eventTime - f.eventTime AS lagMs
    FROM calls c JOIN json_each(c.threadIds) j JOIN calls f ON f.eventId = j.value
    JOIN traders t ON t.id = f.traderId
    WHERE c.eventId = ? AND f.eventTime < c.eventTime
    ORDER BY f.eventTime DESC, f.eventId LIMIT 1`)
  return { ...row, first: row.first.map(m => ({ ...m, earlier: earlier.get(m.eventId) ?? null })) }
}

export function live({ limit, time, id }: Page) {
  const groups = db.prepare(`SELECT anchorEventId AS id, max(eventTime) AS lastJoinAt
    FROM calls WHERE anchorEventId IS NOT NULL GROUP BY anchorEventId
    HAVING (lastJoinAt, anchorEventId) < (?, ?) ORDER BY lastJoinAt DESC, anchorEventId DESC LIMIT ?`)
    .all(time, id, limit + 1) as { id: number; lastJoinAt: number }[]
  const last = groups[limit - 1]
  return {
    headline: getState('headline'), items: threads(groups.slice(0, limit).map(r => r.id)),
    nextCursor: groups.length > limit ? cursor(last.lastJoinAt, last.id) : null,
  }
}

export function pairs() {
  const rows = db.prepare<[], {
    anchorEventId: number; eventId: number; at: number; firstTraderId: number; firstName: string
    traderId: number; name: string; avatarUrl: string | null; assetId: number; symbol: string
    direction: 1 | -1; isMajor: number; lagMs: number; gapPct: number
  }>(`SELECT c.anchorEventId, c.eventId, c.eventTime AS at, f.traderId AS firstTraderId, ft.name AS firstName,
      c.traderId, t.name, t.avatarUrl, c.assetId, a.symbol, c.direction, a.isMajor, c.lagMs, c.gapPct
    FROM calls c JOIN calls f ON f.eventId = c.anchorEventId
    JOIN traders t ON t.id = c.traderId JOIN traders ft ON ft.id = f.traderId
    JOIN assets a ON a.id = c.assetId
    WHERE c.role = 'joined' AND c.gapPct IS NOT NULL
    ORDER BY c.eventTime DESC, c.eventId DESC`).all()
  return { headline: getState('headline'), pairs: rows.map(({ isMajor, ...row }) => ({ ...row, major: !!isMajor })) }
}

export function trader(id: number, p: Page) {
  const trader = db.prepare<[number], Trader>(`SELECT t.id, ${profile} FROM traders t WHERE id = ?`).get(id)
  if (!trader) missing('traders', id)
  const rows = db.prepare(`SELECT role, gapPct, return7D FROM calls WHERE traderId = ?`).all(id) as {
    role: Role; gapPct: number | null; return7D: number | null
  }[]
  const roles = { first: 0, joined: 0, alone: 0, pending: 0, tied: 0, partial: 0, untimed: 0 }
  for (const row of rows) roles[row.role]++
  const gaps = rows.filter(r => r.role === 'joined').flatMap(r => r.gapPct ?? [])
  const returns = rows.filter(r => r.role !== 'untimed' && r.role !== 'partial').flatMap(r => r.return7D ?? [])
  const { scored, winRate } = outcomes(returns)
  const stats = { ...roles, pricedJoins: gaps.length, medianGapPct: median(gaps),
    scored7D: scored, winRate7D: winRate, meanReturn7D: scored ? returns.reduce((s, v) => s + v, 0) / scored : null }
  const rowsPage = db.prepare(`SELECT ${price}, ${market}, assumed, retrospective, role, threadIds,
      lagMs, gapPct, status7D, return7D FROM calls c JOIN assets a ON a.id = c.assetId
    WHERE traderId = ? AND (eventTime, eventId) < (?, ?) ORDER BY eventTime DESC, eventId DESC LIMIT ?`)
    .all(id, p.time, p.id, p.limit + 1) as {
      eventId: number; at: number; isMajor: number; assumed: number; retrospective: number; threadIds: string
    }[]
  const calls = rowsPage.slice(0, p.limit).map(({ isMajor, assumed, retrospective, threadIds, ...row }) =>
    ({ ...row, major: !!isMajor, assumed: !!assumed, retrospective: !!retrospective, threadIds: JSON.parse(threadIds) }))
  const last = calls.at(-1)
  return { trader, stats, calls, nextCursor: rowsPage.length > p.limit ? cursor(last!.at, last!.eventId) : null }
}

const picks = 'WITH picks AS (SELECT value FROM json_each(?))'
// priorTraderIds is chronological. The first selected trader can differ from the thread's anchor.
const prior = '(SELECT value FROM json_each(c.priorTraderIds) WHERE value IN picks ORDER BY key LIMIT 1)'
const setRows = db.prepare<[string], Trader & {
  eligibleCalls: number; joinedInSet: number; first: number; joined: number; alone: number; pending: number
}>(`${picks}
    SELECT t.id, ${profile}, count(*) FILTER (WHERE ${eligible}) AS eligibleCalls,
      count(*) FILTER (WHERE ${eligible} AND ${prior} IS NOT NULL) AS joinedInSet,
      count(*) FILTER (WHERE role='first') AS first, count(*) FILTER (WHERE role='joined') AS joined,
      count(*) FILTER (WHERE role='alone') AS alone, count(*) FILTER (WHERE role='pending') AS pending
    FROM traders t LEFT JOIN calls c ON c.traderId=t.id
    WHERE t.id IN picks GROUP BY t.id`)

function setSummary(traderIds: number[]) {
  const rows = setRows.all(JSON.stringify(traderIds))
  const members = traderIds.map(id => rows.find(t => t.id === id) ?? missing('traders', id))
  const eligibleCalls = members.reduce((sum, m) => sum + m.eligibleCalls, 0)
  const repeatedCalls = members.reduce((sum, m) => sum + m.joinedInSet, 0)
  return { members, overlap: { eligibleCalls, repeatedCalls, repeatPct: percent(repeatedCalls, eligibleCalls) } }
}

export function pickedSet(traderIds: number[]) {
  const summary = setSummary(traderIds)
  const members = summary.members.map(({ eligibleCalls, ...member }) => member)
  const person = (traderId: number) => ({ traderId, name: members.find(m => m.id === traderId)!.name })
  const repeats = db.prepare<[string], {
    threadId: number; symbol: string; direction: number; at: number
    leaderId: number; followerId: number; lagMs: number; gapPct: number | null
  }>(`${picks}
    SELECT c.anchorEventId AS threadId, a.symbol, c.direction, c.eventTime AS at,
      p.traderId AS leaderId, c.traderId AS followerId, c.eventTime - p.eventTime AS lagMs,
      CASE WHEN p.eventId = c.anchorEventId THEN c.gapPct
           WHEN p.openPriceStatus = 'final' AND c.openPriceStatus = 'final'
             AND p.openPrice > 0 AND c.openPrice > 0 AND p.quoteSymbol != '' AND p.quoteSymbol = c.quoteSymbol
           THEN 100 * c.direction * (c.openPrice / p.openPrice - 1) END AS gapPct
    FROM calls c JOIN assets a ON a.id = c.assetId
    JOIN calls p ON p.traderId = ${prior} AND p.assetId = c.assetId AND p.direction = c.direction
      AND p.role != 'untimed'
      AND p.eventTime >= c.eventTime - ${DAY} AND p.eventTime < c.eventTime
    WHERE c.traderId IN picks AND ${eligible}
    ORDER BY c.eventTime DESC, c.eventId DESC LIMIT 5`).all(JSON.stringify(traderIds))
    .map(({ leaderId, followerId, ...call }) => ({ ...call, leader: person(leaderId), follower: person(followerId) }))
  return { traderIds, members, repeats, overlap: summary.overlap }
}

function podQuorums(traderIds: number[]) {
  const calls = db.prepare<[string], Pick<Member, 'traderId' | 'name' | 'avatarUrl' | 'eventId' | 'at'
    | 'price' | 'priceStatus' | 'quoteSymbol'> & {
    assetId: number; assetName: string; symbol: string; logoUrl: string | null; direction: 1 | -1
    isMajor: number; threadId: number | null; return1D: number | null; status1D: string | null
    return7D: number | null; status7D: string | null
  }>(`${picks}
    SELECT c.traderId, t.name, t.avatarUrl, ${price}, ${market}, c.anchorEventId AS threadId,
      c.return1D, c.status1D, c.return7D, c.status7D
    FROM calls c JOIN traders t ON t.id = c.traderId JOIN assets a ON a.id = c.assetId
    WHERE c.traderId IN picks AND ${eligible} ORDER BY c.eventTime, c.eventId`).all(JSON.stringify(traderIds))
  return clusterQuorums(calls).map(({ forming: c, members }) => ({
    id: c.eventId, threadId: c.threadId, assetId: c.assetId, symbol: c.symbol, assetName: c.assetName,
    logoUrl: c.logoUrl, direction: c.direction, major: !!c.isMajor, formedAt: c.at,
    members: members.map(({ traderId, name, avatarUrl, eventId, at, price, quoteSymbol }) =>
      ({ traderId, name, avatarUrl, eventId, at, price, quoteSymbol })),
    entry: { price: c.price, quoteSymbol: c.quoteSymbol, priceStatus: c.priceStatus },
    return1D: c.return1D, status1D: c.status1D, return7D: c.return7D, status7D: c.status7D,
  }))
}

export function pod(traderIds: number[]) {
  const { members: selected, overlap } = setSummary(traderIds)
  const pool = db.prepare<[string, number], Omit<Trader, 'id' | 'profileUrl'> & {
    traderId: number; eligibleCalls: number; firstOut: number; shared: number
  }>(`${picks}
    SELECT t.id AS traderId, t.name, t.avatarUrl, t.handle, t.platform,
      count(*) FILTER (WHERE ${eligible}) AS eligibleCalls,
      count(*) FILTER (WHERE a.isMajor = 0 AND c.role = 'first') AS firstOut,
      count(*) FILTER (WHERE a.isMajor = 0 AND c.role IN ('first','joined')) AS shared
    FROM traders t LEFT JOIN calls c ON c.traderId = t.id LEFT JOIN assets a ON a.id = c.assetId
    GROUP BY t.id HAVING t.id IN picks OR (eligibleCalls >= 8 AND shared >= 3 AND max(c.eventTime) >= ?)`)
    .all(JSON.stringify(traderIds), getState<number>('chronologyAsOf')! - 30 * DAY)
    .map(t => ({ ...t, originality: t.shared < 3 ? null : (t.firstOut + 1) / (t.shared + 2) }))
  const members = selected.map(m => {
    const { firstOut, shared, originality } = pool.find(t => t.traderId === m.id)!
    return { ...m, firstOut, shared, originality, redundancy: m.eligibleCalls ? m.joinedInSet / m.eligibleCalls : null }
  })

  const drop = members.filter(m => overlap.repeatedCalls ? m.joinedInSet > 0 : m.originality !== null)
    .sort((a, b) => (b.redundancy ?? 0) - (a.redundancy ?? 0)
      || (a.originality ?? Infinity) - (b.originality ?? Infinity) || a.eligibleCalls - b.eligibleCalls)[0]
  let swap = null
  if (drop && traderIds.length >= 3) {
    // Like for like: a far busier trader would lower the repeat rate just by adding calls.
    const busiest = Math.max(30, 2 * drop.eligibleCalls)
    const best = pool.filter(t => !traderIds.includes(t.traderId) && t.eligibleCalls <= busiest)
      .sort((a, b) => b.originality! - a.originality! || a.traderId - b.traderId)
      .slice(0, 25).map(add => {
        const ids = traderIds.map(id => id === drop.id ? add.traderId : id)
        return { add, after: { traderIds: ids, ...setSummary(ids).overlap } }
      })
      // Only offer a swap that leaves the pod no more repetitive, and for a pod with no repeats, more original.
      .filter(({ after }) => overlap.eligibleCalls === 0
        || after.repeatedCalls / after.eligibleCalls <= overlap.repeatedCalls / overlap.eligibleCalls)
      .filter(({ add }) => overlap.repeatedCalls > 0 || add.originality! > (drop.originality ?? 0))
      // Stable sort keeps the originality and ID tie-breaks.
      .sort(({ after: a }, { after: b }) => a.repeatedCalls / a.eligibleCalls - b.repeatedCalls / b.eligibleCalls)[0]
    if (best) swap = {
      drop: { traderId: drop.id, name: drop.name, avatarUrl: drop.avatarUrl,
        reason: overlap.repeatedCalls ? 'repeats' : 'least-original' },
      ...best,
    }
  }
  return { traderIds, members, overlap, swap, quorums: podQuorums(traderIds) }
}
