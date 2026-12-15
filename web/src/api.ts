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

export type SetMember = TraderRow & { first: number; joined: number; alone: number; pending: number }
export type SetResult = {
  traderIds: number[]
  members: SetMember[]
  overlap: { eligibleCalls: number; repeatedCalls: number; repeatPct: number | null }
}

export async function get<T>(path: string): Promise<Envelope<T>> {
  const res = await fetch(path)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.message ?? `Request failed (${res.status})`)
  }
  return res.json()
}

type State<T> = { data?: Envelope<T>; error?: string; loading: boolean }

export function useApi<T>(path: string | null): State<T> {
  const [state, setState] = useState<State<T>>({ loading: !!path })
  useEffect(() => {
    if (!path) { setState({ loading: false }); return }
    let live = true
    setState(s => ({ data: s.data, loading: true }))
    get<T>(path)
      .then(data => live && setState({ data, loading: false }))
      .catch(e => live && setState({ error: String(e.message ?? e), loading: false }))
    return () => { live = false }
  }, [path])
  return state
}
