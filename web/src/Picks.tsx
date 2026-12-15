import { useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'wouter'
import { Check, Plus, ShareNetwork, MagnifyingGlass } from '@phosphor-icons/react'
import { useApi, type SetResult, type TraderRow } from './api'
import { Face, Notice } from './components'
import { count, gapText, lagText, pct, setPicks, usePicks } from './format'
import { Failure, Loading } from './Home'

const idsParam = (ids: number[]) => [...ids].sort((a, b) => a - b).join(',')

function SetSummary({ ids, compact, actions }: { ids: number[]; compact?: boolean; actions?: (empty: boolean) => ReactNode }) {
  const { data, error } = useApi<SetResult>(ids.length >= 3 ? `/api/set?traderIds=${idsParam(ids)}` : null)
  if (ids.length < 3) return <><p className="muted small">Pick at least 3 traders to compare them.</p>{actions?.(true)}</>
  if (error) return <><p className="error small">{error}</p>{actions?.(true)}</>
  if (!data) return <p className="muted small">Loading…</p>
  const s = data.data
  const members = [...s.members].sort((a, b) => b.first - a.first || a.joined - b.joined)
  const empty = s.overlap.eligibleCalls === 0
  return (
    <>
      <ul className="set-list">
        <li className="set-head muted small" aria-hidden><span /><span>Against all traders</span></li>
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
        {empty
          ? 'None of these traders has a timed call yet, so there is nothing to compare. Pick traders with timed calls.'
          : s.overlap.repeatedCalls === 0
            ? `Within this set, none of their ${s.overlap.eligibleCalls} timed calls repeat another of these traders within 24 hours.`
            : `Within this set, ${count(s.overlap.repeatedCalls, 'call')} of ${s.overlap.eligibleCalls} (${pct(s.overlap.repeatPct)}) repeat another of these traders within 24 hours.`}
      </p>
      {!!s.repeats?.length && (
        <ul className="repeats">
          {s.repeats.slice(0, compact ? 2 : 5).map(r => (
            <li key={r.threadId + ':' + r.follower.traderId}>
              <Link href={`/t/${r.threadId}`}>
                {r.follower.name} joined {r.leader.name}&apos;s {r.symbol} {r.direction > 0 ? 'long' : 'short'} {lagText(r.lagMs)}
                {r.gapPct != null && <span className="muted">, {gapText(r.gapPct).replace('Entry ', '')}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {actions?.(empty)}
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
    const n = q.trim().replace(/^@/, '').toLowerCase()
    const timed = (t: TraderRow) => (t.eligibleCalls ?? 1) > 0 ? 1 : 0
    return (n ? all.filter(t => t.name.toLowerCase().includes(n) || t.handle?.toLowerCase().includes(n)) : all)
      .slice().sort((a, b) => +chosen.has(b.id) - +chosen.has(a.id) || timed(b) - timed(a) || (b.audienceCount ?? 0) - (a.audienceCount ?? 0))
      .slice(0, Math.max(80, chosen.size))
  }, [data, q, chosen])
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
                <span className="muted small ellipsis">{t.handle ? `@${t.handle} · ` : ''}{t.eligibleCalls === undefined ? count(t.callCount, 'call') : t.eligibleCalls ? count(t.eligibleCalls, 'timed call') : 'No timed calls'}</span>
              </span>
              {chosen.has(t.id) ? <Check size={16} weight="bold" /> : <Plus size={16} />}
            </button>
          </li>
        ))}
      </ul>
      {!rows.length && <p className="muted">No trader matches “{q.trim()}”.</p>}
      <Notice compact />
    </div>
  )
}

export function YourTraders({ shared }: { shared?: string }) {
  const { ids: mine, sample } = usePicks()
  const [, go] = useLocation()
  const ids = shared ? shared.split(',').map(Number).filter(Number.isInteger) : mine
  const [copied, setCopied] = useState(false)
  const shareUrl = `${location.origin}/s/${idsParam(ids)}`
  return (
    <div className="page narrow">
      <h1 className="page-title">{shared ? 'A shared set of traders' : sample ? 'Sample traders' : 'Your traders'}</h1>
      {!shared && sample && <p className="muted">A sample set until you pick your own.</p>}
      <SetSummary ids={ids} actions={empty => (
        <div className="actions">
          {shared
            ? <button type="button" className="btn" onClick={() => { setPicks(ids); go('/you') }}>Use these as my traders</button>
            : <Link href="/traders" className={`btn${empty ? '' : ' ghost'}`}>{sample ? 'Pick yours' : 'Change picks'}</Link>}
          {!empty && (
            <button type="button" className="btn ghost" onClick={() => navigator.clipboard.writeText(shareUrl).then(() => setCopied(true))}>
              <ShareNetwork size={16} /> {copied ? 'Link copied' : 'Copy share link'}
            </button>
          )}
        </div>
      )} />
      <Notice compact />
    </div>
  )
}
