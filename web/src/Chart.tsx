import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { motion, useReducedMotion } from 'motion/react'
import type { Call, Pair, Person } from './api'
import NumberFlow from '@number-flow/react'
import { Face } from './components'
import { gapText, lagText } from './format'

const LO = -10, HI = 16, BIN = 0.5 // ponytail: clamped linear scale; outliers sit hollow on the edge rows

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

function median(values: number[]) {
  const v = [...values].sort((a, b) => a - b)
  return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null
}

/** Every priced join as one dot: up is a worse entry than the first caller, down a better one. */
export function GapChart({ pairs, picks }: { pairs: Pair[]; picks: Set<number> }) {
  const [box, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const [, go] = useLocation()
  const phone = width > 0 && width < 640
  const height = phone ? 380 : 500
  const pad = { top: 18, bottom: 18 }
  const y = (g: number) => pad.top + (HI - g) / (HI - LO) * (height - pad.top - pad.bottom)
  const cx = phone ? width * 0.62 : width * 0.6
  const bins = useMemo(() => {
    const bins = new Map<number, Pair[]>()
    for (const p of pairs) {
      const g = Math.min(HI - BIN / 2, Math.max(LO + BIN / 2, p.gapPct))
      const b = Math.floor(g / BIN)
      bins.set(b, [...(bins.get(b) ?? []), p])
    }
    return bins
  }, [pairs])
  // Shrink the spacing until the widest row fits between the counts on the left and the right edge.
  const widest = Math.max(1, ...[...bins.values()].map(l => Math.ceil((l.length - 1) / 2)))
  const room = Math.min(width - cx - 6, cx - (phone ? 120 : 290))
  const step = Math.max(2, Math.min(phone ? 6 : 8.5, room / widest))
  const r = step * 0.39

  const dots = useMemo(() => [...bins].flatMap(([b, list]) => [...list]
    .sort((p, q) => q.at - p.at)
    .map((p, k) => ({
      p, x: cx + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step,
      y: y((b + 0.5) * BIN), out: p.gapPct >= HI || p.gapPct <= LO,
    }))), [bins, cx, step, height]) // eslint-disable-line react-hooks/exhaustive-deps

  const worse = pairs.filter(p => p.gapPct > 0).length
  const better = pairs.filter(p => p.gapPct < 0).length
  const mid = median(pairs.map(p => p.gapPct))
  const zero = y(0)
  const h = hover == null ? null : dots[hover]

  function near(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const mx = e.clientX - rect.left, my = e.clientY - rect.top
    let best = -1, dist = 14 * 14
    dots.forEach((d, i) => {
      const dd = (d.x - mx) ** 2 + (d.y - my) ** 2
      if (dd < dist) { dist = dd; best = i }
    })
    return best < 0 ? null : best
  }

  return (
    <div className="gap-chart" ref={box}>
      {width > 0 && (
        <svg width={width} height={height} role="img"
          aria-label={`${worse} of ${pairs.length} later entries were worse than the first caller's, ${better} were better.`}
          onPointerMove={phone ? undefined : e => setHover(near(e))}
          onPointerLeave={() => setHover(null)}
          onClick={e => { const i = near(e); if (i != null) go(`/t/${dots[i].p.anchorEventId}`) }}
          style={{ cursor: h ? 'pointer' : 'default' }}>
          {([[HI - BIN / 2, `+${HI}% or more`], [10, '+10%'], [5, '+5%'], [-5, '−5%'], [LO + BIN / 2, `−${-LO}% or less`]] as const).map(([t, label]) => (
            <g key={label} className="gc-tick">
              <line x1={0} x2={width} y1={y(t)} y2={y(t)} />
              <text x={width} y={y(t) - 6} textAnchor="end">{label}</text>
            </g>
          ))}
          <line className="gc-zero" x1={0} x2={width} y1={zero} y2={zero} />
          {mid != null && Math.abs(y(mid) - zero) > 3 && (
            <g className="gc-median">
              <line x1={phone ? 0 : width * 0.3} x2={width} y1={y(mid)} y2={y(mid)} />
              {!phone && <text x={width} y={y(mid) - 6} textAnchor="end">Median {mid > 0 ? '+' : '−'}{Math.abs(mid).toFixed(2)}%</text>}
            </g>
          )}
          {dots.map((d, i) => (
            <circle key={d.p.eventId} cx={d.x} cy={d.y} r={i === hover ? r + 1.6 : r}
              className={`gc-dot${picks.has(d.p.traderId) ? ' mine' : ''}${d.out ? ' out' : ''}${i === hover ? ' on' : ''}`} />
          ))}
        </svg>
      )}
      <div className="gc-label worse" style={{ bottom: height - zero + 14 }}>
        <NumberFlow className="gc-count" value={worse} />
        <span>joined at a worse entry than the first caller</span>
      </div>
      <div className="gc-label better" style={{ top: zero + 14 }}>
        <NumberFlow className="gc-count" value={better} />
        <span>got a better one</span>
      </div>
      <span className="gc-base" style={{ top: zero - 9 }}>First caller's entry</span>
      {h && (
        <div className="gc-tip" style={{ left: Math.min(h.x + 14, width - 260), top: Math.max(0, h.y - 70) }}>
          <Face name={h.p.name} src={h.p.avatarUrl} size={34} picked={picks.has(h.p.traderId)} />
          <div>
            <strong>{h.p.name}</strong>
            <span>{h.p.direction > 0 ? 'Long' : 'Short'} {h.p.symbol}, {lagText(h.p.lagMs)} than {h.p.firstName}</span>
            <span className="gc-gap">{gapText(h.p.gapPct)}</span>
          </div>
        </div>
      )}
    </div>
  )
}

const HOUR = 3_600_000
const STEPS = [2, 5, 10, 20, 50, 100]

/** One call: time after the first call across, entry gap up (worse) and down (better). */
export function CallPlot({ call, picks }: { call: Call; picks: Set<number> }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const [tip, setTip] = useState<Person | null>(null)
  const reduce = useReducedMotion()
  const phone = w > 0 && w < 560
  const F = phone ? 22 : 30
  const H = phone ? 300 : 380
  const first = call.first[0]
  const gaps = call.joined.map(j => Math.abs(j.gapPct ?? 0))
  const m = STEPS.find(s => s >= Math.max(...gaps, 0.01)) ?? 100
  const x0 = F / 2 + 2, x1 = w - (phone ? 46 : 64), mid = (H - 18) / 2, half = mid - F / 2 - 4
  const x = (lag = 0) => x0 + Math.min(lag / (24 * HOUR), 1) * (x1 - x0)
  const y = (g: number | null | undefined) => mid - (Math.max(-m, Math.min(m, g ?? 0)) / m) * half
  const fmt = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%`
  const order = [...call.joined].sort((a, b) => (a.lagMs ?? 0) - (b.lagMs ?? 0))
  return (
    <div className="call-plot" ref={box} style={{ height: H }}>
      {w > 0 && (
        <>
          <svg width={w} height={H} aria-hidden>
            {[m, m / 2, -m / 2, -m].map(v => (
              <g key={v} className="gc-tick">
                <line x1={0} x2={x1} y1={y(v)} y2={y(v)} />
                <text x={w} y={y(v) + 4} textAnchor="end">{fmt(v)}{v === m ? ' worse' : v === -m ? ' better' : ''}</text>
              </g>
            ))}
            <line className="gc-zero" x1={0} x2={x1} y1={mid} y2={mid} />
            {[0, 6, 12, 18, 24].map(h => (
              <text key={h} className="cp-hour" x={x(h * HOUR)} y={H - 2} textAnchor={h ? 'middle' : 'start'}>{h ? `${h}h` : 'Call'}</text>
            ))}
            {order.map((j, i) => j.gapPct != null && (
              <motion.line key={j.eventId} className={`cp-stem ${j.gapPct > 0 ? 'worse' : 'better'}`}
                x1={x(j.lagMs)} x2={x(j.lagMs)} y1={mid}
                initial={{ y2: reduce ? y(j.gapPct) : mid }} animate={{ y2: y(j.gapPct) }}
                transition={reduce ? { duration: 0 } : { type: 'spring', bounce: 0.2, duration: 0.7, delay: 0.15 + i * 0.06 }} />
            ))}
          </svg>
          <span className="cp-zero-label" style={{ top: mid + 4, right: w - x1 }}>{first.name}&apos;s entry</span>
          <Link href={`/traders/${first.traderId}`} className="cp-face first" style={{ left: x0, top: mid }}
            onMouseEnter={() => setTip(first)} onMouseLeave={() => setTip(null)}>
            <Face name={first.name} src={first.avatarUrl} size={F + 4} picked={picks.has(first.traderId)} />
          </Link>
          {order.map((j, i) => (
            <motion.div key={j.eventId} className={`cp-face${j.gapPct == null ? ' unpriced' : ''}`} style={{ left: x(j.lagMs), zIndex: 2 + i }}
              initial={{ top: reduce ? y(j.gapPct) : mid, opacity: reduce ? 1 : 0 }} animate={{ top: y(j.gapPct), opacity: 1 }}
              transition={reduce ? { duration: 0 } : { type: 'spring', bounce: 0.2, duration: 0.7, delay: 0.15 + i * 0.06 }}
              onMouseEnter={() => setTip(j)} onMouseLeave={() => setTip(null)}>
              <Link href={`/traders/${j.traderId}`} aria-label={`${j.name}, ${lagText(j.lagMs ?? 0)}, ${gapText(j.gapPct)}`}>
                <Face name={j.name} src={j.avatarUrl} size={F} picked={picks.has(j.traderId)} />
              </Link>
            </motion.div>
          ))}
          {tip && !phone && (
            <div className="gc-tip" style={{ left: x(tip.lagMs) + 268 > w ? x(tip.lagMs) - 268 : x(tip.lagMs) + 18, top: Math.max(0, y(tip === first ? 0 : tip.gapPct) - 30) }}>
              <Face name={tip.name} src={tip.avatarUrl} size={30} />
              <div>
                <strong>{tip.name}</strong>
                <span>{tip === first ? 'Called it first' : lagText(tip.lagMs ?? 0)}</span>
                {tip !== first && <span className="gc-gap">{gapText(tip.gapPct)}</span>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
