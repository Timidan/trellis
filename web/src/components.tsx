import { useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import { ArrowSquareOut, Info, XLogo, TelegramLogo } from '@phosphor-icons/react'
import type { Call, Person } from './api'
import { gapText, lagText, price, stamp } from './format'

export function Face({ name, src, size = 32, picked }: { name: string; src?: string | null; size?: number; picked?: boolean }) {
  const [broken, setBroken] = useState(false)
  const initials = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
  return (
    <span className={`face${picked ? ' picked' : ''}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {src && !broken
        ? <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} />
        : <span aria-hidden>{initials}</span>}
    </span>
  )
}

export function AssetMark({ call, size = 28 }: { call: Pick<Call, 'symbol' | 'logoUrl'>; size?: number }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className="asset-mark" style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {call.logoUrl && !broken
        ? <img src={call.logoUrl} alt="" loading="lazy" onError={() => setBroken(true)} />
        : <span aria-hidden>{call.symbol.slice(0, 3)}</span>}
    </span>
  )
}

export const Side = ({ d }: { d: 1 | -1 }) => <span className={`side ${d > 0 ? 'long' : 'short'}`}>{d > 0 ? 'Long' : 'Short'}</span>

export function Platform({ p }: { p?: string | null }) {
  if (p === 'X') return <XLogo size={13} weight="bold" aria-label="X" />
  if (p === 'TELEGRAM') return <TelegramLogo size={13} weight="fill" aria-label="Telegram" />
  return null
}

export function PostLink({ person }: { person: Person }) {
  if (person.postUrl) {
    return (
      <a className="post-link" href={person.postUrl} target="_blank" rel="noreferrer noopener">
        <Platform p={person.platform} /> Post <ArrowSquareOut size={12} />
      </a>
    )
  }
  return <span className="post-link off">{person.sourceState === 'checking' ? 'Post link loading' : 'Post unavailable'}</span>
}

/** A term with a short explanation on hover and keyboard focus. */
export function Term({ children, tip }: { children: ReactNode; tip: string }) {
  return <span className="term" tabIndex={0} data-tip={tip}>{children}</span>
}

export function Notice({ compact }: { compact?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <aside className={`notice${compact ? ' compact' : ''}`} aria-label="About this data">
      <Info size={16} weight="bold" />
      <div>
        <p>
          Data by <a href="https://www.centaur.io" target="_blank" rel="noreferrer">Centaur</a>. Informational only, not financial advice.{' '}
          <button type="button" className="link" onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? 'Less' : 'More'}</button>
        </p>
        {open && (
          <p>
            Trades, positions and returns are automated estimates. They are not audited, not confirmed with the traders, and may be incomplete or wrong.
            Returns are 7-day fixed-window snapshots and leave out fees, slippage and funding. Past results do not predict future ones.
            Traders are not employees or agents of Centaur or Trellis, and showing them is not an endorsement.
          </p>
        )}
      </div>
    </aside>
  )
}

type Placed = { p: Person; x: number; lane: number }

/** Joiners placed along the first 24 hours; overlapping faces move to the next lane. */
function place(joined: Person[], minGap: number): { placed: Placed[]; lanes: number } {
  const lanesEnd: number[] = []
  const placed = [...joined].sort((a, b) => (a.lagMs ?? 0) - (b.lagMs ?? 0)).map(p => {
    const x = Math.min(1, Math.max(0, (p.lagMs ?? 0) / 86_400_000))
    let lane = lanesEnd.findIndex(end => x - end >= minGap)
    if (lane < 0) { lane = lanesEnd.length; lanesEnd.push(x) } else lanesEnd[lane] = x
    return { p, x, lane }
  })
  return { placed, lanes: Math.max(1, lanesEnd.length) }
}

const TICKS = [0, 6, 12, 18, 24]

/** The call drawn as a line: first caller at zero, everyone who joined at their delay. */
export function CallLine({ call, picks, max = 8 }: { call: Call; picks: Set<number>; max?: number }) {
  const first = call.first[0]
  const shown = call.joined.slice(0, max)
  const { placed, lanes } = place(shown, 0.16)
  const lane = 92
  return (
    <div className="callline" style={{ ['--lanes' as string]: lanes, ['--lane' as string]: `${lane}px` }}>
      <div className="cl-first">
        <a href={first.postUrl ?? undefined} target="_blank" rel="noreferrer noopener" className="cl-node first" aria-label={`${first.name}, first, post`}>
          <Face name={first.name} src={first.avatarUrl} size={52} picked={picks.has(first.traderId)} />
        </a>
        <div className="cl-label">
          <Link href={`/traders/${first.traderId}`} className="cl-name">{first.name}</Link>
          <span className="cl-role">First{call.first.length > 1 ? ` (with ${call.first.length - 1} more)` : ''}</span>
          <span className="cl-meta">{price(first.price, first.quoteSymbol)} · {stamp(first.at)}</span>
        </div>
      </div>
      <div className="cl-track">
        <div className="cl-axis" aria-hidden>
          {TICKS.map(h => <span key={h} style={{ left: `${(h / 24) * 100}%` }}>{h === 0 ? 'Call' : `${h}h`}</span>)}
        </div>
        <ol className="cl-joins">
          {placed.map(({ p, x, lane: l }, i) => (
            <li key={p.eventId} className={`cl-join${x > 0.78 ? ' flip' : ''}`} style={{ left: `${x * 100}%`, top: `${l * lane}px`, ['--i' as string]: i, ['--drop' as string]: `${l * lane}px` }}>
              <a href={p.postUrl ?? undefined} target="_blank" rel="noreferrer noopener" className="cl-node" aria-label={`${p.name}, post`}>
                <Face name={p.name} src={p.avatarUrl} size={36} picked={picks.has(p.traderId)} />
              </a>
              <div className="cl-label">
                <Link href={`/traders/${p.traderId}`} className="cl-name">{p.name}</Link>
                <span className="cl-role">Joined {lagText(p.lagMs ?? 0)}</span>
                <span className={`cl-gap${p.gapPct != null && p.gapPct > 0.005 ? ' worse' : ''}`}>{gapText(p.gapPct)}</span>
              </div>
            </li>
          ))}
        </ol>
      </div>
      {call.joined.length > max && <p className="cl-more">and {call.joined.length - max} more joined</p>}
    </div>
  )
}

/** Phone version: the same line drawn top to bottom. */
export function CallLineVertical({ call, picks }: { call: Call; picks: Set<number> }) {
  const rows = [{ p: call.first[0], first: true }, ...call.joined.map(p => ({ p, first: false }))]
  return (
    <ol className="cl-vertical">
      {rows.map(({ p, first }) => (
        <li key={p.eventId} className={first ? 'first' : ''}>
          <span className="clv-time">{first ? 'Call' : lagText(p.lagMs ?? 0).replace(' later', '')}</span>
          <Face name={p.name} src={p.avatarUrl} size={first ? 40 : 32} picked={picks.has(p.traderId)} />
          <div className="clv-body">
            <Link href={`/traders/${p.traderId}`} className="cl-name">{p.name}</Link>
            <span className="cl-meta">
              {first ? `First · ${price(p.price, p.quoteSymbol)}` : gapText(p.gapPct)}
            </span>
          </div>
          <PostLink person={p} />
        </li>
      ))}
    </ol>
  )
}
