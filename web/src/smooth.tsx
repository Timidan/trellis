// Adapted from SmoothUI (smoothui.dev): Animated Avatar Group, Social Hover Card, Button Copy and its
// sliding tabs. Same motion and timings; Tailwind classes moved to styles.css, Lucide swapped for Phosphor.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'wouter'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import NumberFlow from '@number-flow/react'
import { Check, LinkSimple } from '@phosphor-icons/react'
import { get, type TraderRecord } from './api'
import { Face, Platform } from './components'

const spring = { type: 'spring' as const, bounce: 0.1, duration: 0.25 }

/** Grey track with a lighter block that slides to the chosen option. */
export function Track<T extends string>({ value, options, onChange, label }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; label: string
}) {
  const id = useId()
  const reduce = useReducedMotion()
  return (
    <div className="track" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value}
          className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {v === value && <motion.span layoutId={id} className="track-on" transition={reduce ? { duration: 0 } : spring} />}
          <span className="track-text">{text}</span>
        </button>
      ))}
    </div>
  )
}

type Person = { traderId: number; name: string; avatarUrl?: string | null }

/** Overlapping faces that spread apart on hover. */
export function AvatarGroup({ people, picks, max = 4, size = 22 }: { people: Person[]; picks: Set<number>; max?: number; size?: number }) {
  const [open, setOpen] = useState(false)
  const reduce = useReducedMotion()
  const shown = people.slice(0, max)
  return (
    <span className="avatar-group" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      aria-label={people.map(p => p.name).join(', ')}>
      {shown.map((p, i) => (
        <motion.span key={`${p.traderId}-${i}`} style={{ zIndex: shown.length - i, display: 'inline-flex' }}
          animate={{ marginLeft: i === 0 ? 0 : open ? 3 : -size * 0.3, scale: open && !reduce ? 1.06 : 1 }}
          transition={reduce ? { duration: 0 } : { ...spring, delay: i * 0.03 }}>
          <Face name={p.name} src={p.avatarUrl} size={size} picked={picks.has(p.traderId)} />
        </motion.span>
      ))}
      {people.length > max && <span className="avatar-more">+{people.length - max}</span>}
    </span>
  )
}

const records = new Map<number, Promise<TraderRecord>>()
function record(id: number) {
  if (!records.has(id)) records.set(id, get<TraderRecord>(`/api/traders/${id}?limit=1`).then(r => r.data))
  return records.get(id)!
}

/** A trader's name that opens their record on hover or focus. */
export function TraderCard({ id, name, children, focusable = true }: { id: number; name: string; children: ReactNode; focusable?: boolean }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<TraderRecord | null>(null)
  const [at, setAt] = useState({ x: 0, y: 0, up: false })
  const anchor = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const reduce = useReducedMotion()

  function show(delay: number) {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const up = window.innerHeight - r.bottom < 260
      setAt({ x: Math.min(r.left, window.innerWidth - 300), y: up ? r.top - 8 : r.bottom + 8, up })
      setOpen(true)
      record(id).then(setData).catch(() => setOpen(false))
    }, delay)
  }
  function hide() { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 150) }
  useEffect(() => () => clearTimeout(timer.current), [])

  const s = data?.stats
  return (
    <span ref={anchor} className="trader-card-anchor" tabIndex={focusable ? 0 : undefined}
      onMouseEnter={() => show(350)} onMouseLeave={hide} onFocus={() => show(0)} onBlur={hide}>
      {children}
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div className="trader-card" role="dialog" aria-label={`${name}'s record`}
              style={{ left: at.x, top: at.y, translateY: at.up ? '-100%' : 0 }}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: at.up ? 6 : -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: reduce ? 0 : at.up ? 6 : -6 }}
              transition={reduce ? { duration: 0 } : spring}
              onMouseEnter={() => clearTimeout(timer.current)} onMouseLeave={hide}
              onClick={e => e.stopPropagation()}>
              <div className="tc-head">
                <Face name={name} src={data?.trader.avatarUrl} size={44} />
                <div>
                  <strong>{name}</strong>
                  {data?.trader.handle && (
                    <a className="muted small" href={data.trader.profileUrl ?? '#'} target="_blank" rel="noreferrer">
                      <Platform p={data.trader.platform} /> @{data.trader.handle}
                    </a>
                  )}
                </div>
              </div>
              {s ? (
                <dl className="tc-stats">
                  <div><dt>First</dt><dd><NumberFlow value={s.first + s.tied} /></dd></div>
                  <div><dt>Joined</dt><dd><NumberFlow value={s.joined} /></dd></div>
                  <div><dt>Alone</dt><dd><NumberFlow value={s.alone} /></dd></div>
                </dl>
              ) : <div className="tc-stats muted small">Loading record</div>}
              <Link href={`/traders/${id}`} className="tc-link" onClick={() => setOpen(false)}>Open record</Link>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </span>
  )
}

/** Copy button whose icon swaps to a check once the link is on the clipboard. */
export function CopyButton({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  const reduce = useReducedMotion()
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(false), 2000)
    return () => clearTimeout(t)
  }, [done])
  return (
    <button type="button" className="btn ghost copy" aria-live="polite"
      onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true))}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={done ? 'done' : 'idle'} className="copy-icon"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: -14, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 14, filter: 'blur(6px)' }}
          transition={reduce ? { duration: 0 } : { type: 'spring', bounce: 0, duration: 0.25 }}>
          {done ? <Check size={16} weight="bold" /> : <LinkSimple size={16} />}
        </motion.span>
      </AnimatePresence>
      {done ? 'Copied' : label}
    </button>
  )
}
