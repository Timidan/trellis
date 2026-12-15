import { useMemo, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { Check, Plus, ShareNetwork, MagnifyingGlass } from '@phosphor-icons/react'
import { useApi, type SetResult, type TraderRow } from './api'
import { Face, Notice } from './components'
import { count, pct, setPicks, usePicks } from './format'
import { Failure, Loading } from './Home'

const idsParam = (ids: number[]) => [...ids].sort((a, b) => a - b).join(',')

function SetSummary({ ids, compact }: { ids: number[]; compact?: boolean }) {
  const { data, error } = useApi<SetResult>(ids.length >= 3 ? `/api/set?traderIds=${idsParam(ids)}` : null)
  if (ids.length < 3) return <p className="muted small">Pick at least 3 traders to compare them.</p>
  if (error) return <p className="error small">{error}</p>
  if (!data) return <p className="muted small">Loading…</p>
  const s = data.data
  const members = [...s.members].sort((a, b) => b.first - a.first || a.joined - b.joined)
  return (
    <>
      <ul className="set-list">
        {members.map(m => (
          <li key={m.id}>
            <Link href={`/traders/${m.id}`} className="set-row">
              <Face name={m.name} src={m.avatarUrl} size={compact ? 24 : 30} />
              <span className="ellipsis">{m.name}</span>
              <span className="set-counts"><b>{m.first}</b> first <b>{m.joined}</b> joined</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="small muted">
        {s.overlap.repeatedCalls === 0
          ? `None of their ${s.overlap.eligibleCalls} calls repeat another of these traders within 24 hours.`
          : `${count(s.overlap.repeatedCalls, 'call')} of ${s.overlap.eligibleCalls} (${pct(s.overlap.repeatPct)}) repeat another of these traders within 24 hours.`}
      </p>
    </>
  )
}

export function PicksRail() {
  const { ids, sample } = usePicks()
  return (
    <aside className="rail">
      <div className="rail-head">
        <h2>Your traders</h2>
        <Link href="/traders" className="btn ghost small">{sample ? 'Pick yours' : 'Edit'}</Link>
      </div>
      {sample && <p className="small muted">A sample set until you pick your own. Your picks stay in this browser.</p>}
      <SetSummary ids={ids} compact />
    </aside>
  )
}

export function Traders() {
  const { data, error } = useApi<TraderRow[]>('/api/traders')
  const { ids, sample } = usePicks()
  const [q, setQ] = useState('')
  const chosen = useMemo(() => new Set(sample ? [] : ids), [ids, sample])
  const rows = useMemo(() => {
    const all = data?.data ?? []
    const n = q.trim().toLowerCase()
    return (n ? all.filter(t => t.name.toLowerCase().includes(n) || t.handle?.toLowerCase().includes(n)) : all)
      .slice().sort((a, b) => (b.audienceCount ?? 0) - (a.audienceCount ?? 0)).slice(0, 80)
  }, [data, q])
  if (error) return <Failure message={error} />
  if (!data) return <Loading />
  const toggle = (id: number) => {
    const next = chosen.has(id) ? [...chosen].filter(x => x !== id) : [...chosen, id]
    if (next.length <= 10) setPicks(next)
  }
  return (
    <div className="page narrow">
      <h1 className="page-title">Pick the traders you follow</h1>
      <p className="muted">Choose 3 to 10. Trellis shows who among them tends to call first and who joins. Picks stay in this browser.</p>
      <div className="picker">
        <label className="search">
          <MagnifyingGlass size={16} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name or handle" aria-label="Search traders" />
        </label>
        <span className="muted small">{chosen.size} of 10 picked</span>
        {chosen.size >= 3 && <Link href="/you" className="btn">See your traders</Link>}
      </div>
      <ul className="pick-list">
        {rows.map(t => (
          <li key={t.id}>
            <button type="button" className={`pick${chosen.has(t.id) ? ' on' : ''}`} onClick={() => toggle(t.id)} aria-pressed={chosen.has(t.id)}>
              <Face name={t.name} src={t.avatarUrl} size={30} />
              <span className="pick-name">
                <span className="ellipsis">{t.name}</span>
                <span className="muted small ellipsis">{t.handle ? `@${t.handle}` : ''} · {count(t.callCount, 'call')}</span>
              </span>
              {chosen.has(t.id) ? <Check size={16} weight="bold" /> : <Plus size={16} />}
            </button>
          </li>
        ))}
      </ul>
      <Notice compact />
    </div>
  )
}

export function YourTraders({ shared }: { shared?: string }) {
  const { ids: mine } = usePicks()
  const [, go] = useLocation()
  const ids = shared ? shared.split(',').map(Number).filter(Number.isInteger) : mine
  const [copied, setCopied] = useState(false)
  const shareUrl = `${location.origin}/s/${idsParam(ids)}`
  return (
    <div className="page narrow">
      <h1 className="page-title">{shared ? 'A shared set of traders' : 'Your traders'}</h1>
      <SetSummary ids={ids} />
      <div className="actions">
        {shared
          ? <button type="button" className="btn" onClick={() => { setPicks(ids); go('/you') }}>Use these as my traders</button>
          : <Link href="/traders" className="btn ghost">Change picks</Link>}
        {ids.length >= 3 && (
          <button type="button" className="btn ghost" onClick={() => navigator.clipboard.writeText(shareUrl).then(() => setCopied(true))}>
            <ShareNetwork size={16} /> {copied ? 'Link copied' : 'Copy share link'}
          </button>
        )}
      </div>
      <Notice compact />
    </div>
  )
}
