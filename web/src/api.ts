import { useEffect, useState } from 'react'

export type Envelope<T> = { from: number; asOf: number; stale: boolean; data: T }

export type Person = {
  eventId: number
  traderId: number
  name: string
  at: number
  price: number | null
  priceStatus: string | null
  quoteSymbol: string | null
  platform: string | null
  handle?: string | null
  profileUrl?: string | null
  avatarUrl?: string | null
  sourceState: 'available' | 'checking' | 'unavailable'
  postUrl: string | null
  lagMs?: number
  earlier?: { threadId: number; name: string; traderId: number; lagMs: number } | null
  gapPct?: number | null
}

export type Call = {
  id: number
  assetId: number
  symbol: string
  assetName: string
  assetClass: string
  logoUrl?: string | null
  major: boolean
  direction: 1 | -1
  lastJoinAt: number
  partial: boolean
  first: Person[]
  joined: Person[]
}

export type Headline = {
  excludedAssetIds: number[]
  joins: number
  pricedPairs: number
  worsePairs: number
  worsePct: number
  medianGapPct: number | null
  first7D: { scored: number; winRate: number | null }
  joined7D: { scored: number; winRate: number | null }
  all?: { pricedPairs: number; worsePct: number }
  excludedAssets?: { id: number; symbol: string; name: string }[]
}

export type Pair = {
  anchorEventId: number; eventId: number; at: number
  firstTraderId: number; firstName: string
  traderId: number; name: string; avatarUrl: string | null
  assetId: number; symbol: string; direction: 1 | -1; major: boolean
  lagMs: number; gapPct: number
}
export type Pairs = { headline: Headline; pairs: Pair[] }

export type Live = { headline: Headline; items: Call[]; nextCursor: string | null }

export type TraderRow = {
  id: number
  name: string
  callCount: number
  platform?: string | null
  handle?: string | null
  profileUrl?: string | null
  avatarUrl?: string | null
  audienceCount?: number | null
  eligibleCalls?: number
}

export type Role = 'first' | 'joined' | 'alone' | 'pending' | 'tied' | 'partial' | 'untimed'

export type TraderCall = {
  eventId: number
  at: number
  assetId: number
  symbol: string
  assetName: string
  assetClass: string
  logoUrl?: string | null
  major: boolean
  direction: 1 | -1
  assumed: boolean
  retrospective: boolean
  role: Role
  threadIds: number[]
  lagMs: number | null
  gapPct: number | null
  price: number | null
  priceStatus: string | null
  quoteSymbol: string | null
  status7D: string | null
  return7D: number | null
}

export type TraderRecord = {
  trader: TraderRow
  stats: {
    first: number; joined: number; alone: number; pending: number; tied: number
    partial: number; untimed: number; pricedJoins: number; medianGapPct: number | null
    scored7D: number; winRate7D: number | null; meanReturn7D: number | null
  }
  calls: TraderCall[]
  nextCursor: string | null
}

export type SetMember = TraderRow & { first: number; joined: number; alone: number; pending: number; joinedInSet?: number }
export type Repeat = {
  threadId: number; symbol: string; direction: 1 | -1; at: number; lagMs: number; gapPct: number | null
  leader: { traderId: number; name: string }; follower: { traderId: number; name: string }
}
export type SetResult = {
  traderIds: number[]
  members: SetMember[]
  overlap: { eligibleCalls: number; repeatedCalls: number; repeatPct: number | null }
  repeats?: Repeat[]
}

export async function get<T>(path: string): Promise<Envelope<T>> {
  const res = await fetch(path)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.message ?? `Request failed (${res.status})`)
  }
  return res.json()
}

type State<T> = { data?: Envelope<T>; error?: string; loading: boolean; gaveUp?: boolean }

// `again`: re-read every 4 s while it holds, up to 10 times; `gaveUp` says the page stopped waiting.
export function useApi<T>(path: string | null, again?: (data: T) => boolean, every?: number): State<T> {
  const [state, setState] = useState<State<T>>({ loading: !!path })
  const [tick, setTick] = useState(0)
  const [beat, setBeat] = useState(0)
  useEffect(() => {
    if (!every) return
    const t = setInterval(() => { if (!document.hidden) setBeat(n => n + 1) }, every)
    return () => clearInterval(t)
  }, [every])
  useEffect(() => {
    if (!path) { setState({ loading: false }); return }
    let live = true
    setState(s => ({ data: s.data, loading: true }))
    get<T>(path)
      .then(data => live && setState({ data, loading: false }))
      .catch(e => live && setState(s => s.data && beat ? { data: s.data, loading: false } : { error: String(e.message ?? e), loading: false }))
    return () => { live = false }
  }, [path, tick, beat])
  const pending = !!state.data && !!again?.(state.data.data)
  useEffect(() => {
    // Posts are checked within seconds of a visit, or up to 15 s later when Centaur reads are spaced out.
    if (!pending || tick >= 10) return
    const t = setTimeout(() => setTick(n => n + 1), 4_000)
    return () => clearTimeout(t)
  }, [pending, tick])
  return { ...state, gaveUp: pending && tick >= 10 }
}

export type PodMember = SetMember & {
  eligibleCalls: number; joinedInSet: number; firstOut: number; shared: number
  originality: number | null; redundancy: number | null
}
export type QuorumMember = { traderId: number; name: string; avatarUrl?: string | null; eventId: number; at: number; price: number | null; quoteSymbol: string | null }
export type Quorum = {
  id: number; threadId: number | null; assetId: number; symbol: string; assetName: string; logoUrl?: string | null
  direction: 1 | -1; major: boolean; formedAt: number; members: QuorumMember[]
  entry: { price: number | null; quoteSymbol: string | null; priceStatus: string | null }
  return1D: number | null; status1D: string | null; return7D: number | null; status7D: string | null
}
export type Pod = {
  traderIds: number[]
  members: PodMember[]
  overlap: SetResult['overlap']
  swap: null | {
    drop: { traderId: number; name: string; avatarUrl?: string | null; reason: 'repeats' | 'least-original' }
    add: { traderId: number; name: string; avatarUrl?: string | null; handle?: string | null; platform?: string | null; firstOut: number; shared: number; eligibleCalls: number; originality: number }
    after: { traderIds: number[]; eligibleCalls: number; repeatedCalls: number; repeatPct: number | null }
  }
  quorums: Quorum[]
}
