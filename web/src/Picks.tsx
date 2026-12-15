import { useMemo, useState } from 'react'
import { Link } from 'wouter'
import { Check, Plus, MagnifyingGlass } from '@phosphor-icons/react'
import { useApi, type TraderRow } from './api'
import { Face, Notice } from './components'
import { count, setPicks, usePicks, useTitle } from './format'
import { Failure, Loading } from './Home'

export function Traders() {
  const { data, error } = useApi<TraderRow[]>('/api/traders')
  useTitle('Build your pod | Trellis')
  const { ids, sample } = usePicks()
  const [q, setQ] = useState('')
  const chosen = useMemo(() => new Set(sample ? [] : ids), [ids, sample])
  const rows = useMemo(() => {
    const all = data?.data ?? []
    const n = q.trim().replace(/^@/, '').toLowerCase()
    // Most timed calls first: famous names with few calls rarely overlap, so their pods stay empty.
    return (n ? all.filter(t => t.name.toLowerCase().includes(n) || t.handle?.toLowerCase().includes(n)) : all)
      .slice().sort((a, b) => +chosen.has(b.id) - +chosen.has(a.id) || (b.eligibleCalls ?? 0) - (a.eligibleCalls ?? 0) || (b.audienceCount ?? 0) - (a.audienceCount ?? 0))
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
      <h1 className="page-title">Build your pod</h1>
      <p className="muted">Pick 3 to 10 traders. Busiest first. Saved in this browser.</p>
      <div className="picker">
        <label className="search">
          <MagnifyingGlass size={16} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name or handle" aria-label="Search traders" />
        </label>
        <span className="muted small">{chosen.size} of 10 picked</span>
        {chosen.size >= 3 && <Link href="/you" className="btn">Open your pod</Link>}
      </div>
      <ul className="pick-list">
        {rows.map(t => (
          <li key={t.id}>
            <button type="button" className={`pick${chosen.has(t.id) ? ' on' : ''}`} onClick={() => toggle(t.id)} aria-pressed={chosen.has(t.id)}>
              <Face name={t.name} src={t.avatarUrl} size={30} />
              <span className="pick-name">
                <span className="ellipsis">{t.name}</span>
                <span className="muted small ellipsis">{t.handle && t.name !== `@${t.handle}` ? `@${t.handle} · ` : ''}{t.eligibleCalls === undefined ? count(t.callCount, 'call') : t.eligibleCalls ? count(t.eligibleCalls, 'timed call') : 'No timed calls'}</span>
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
