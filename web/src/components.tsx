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
        <Platform p={person.platform} /> {person.postUrl.startsWith('https://t.me/c/') ? 'Private Telegram' : 'Post'} <ArrowSquareOut size={12} />
      </a>
    )
  }
  return <span className="post-link off">{person.sourceState === 'checking' ? 'Checking the original post…' : 'Post unavailable'}</span>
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
