import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import type { Pair } from './api'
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
  const step = phone ? 6 : 8.5
  const r = phone ? 2.4 : 3.3
  const cx = phone ? width * 0.62 : width * 0.6

  const dots = useMemo(() => {
    const bins = new Map<number, Pair[]>()
    for (const p of pairs) {
      const g = Math.min(HI - BIN / 2, Math.max(LO + BIN / 2, p.gapPct))
      const b = Math.floor(g / BIN)
      bins.set(b, [...(bins.get(b) ?? []), p])
    }
    return [...bins].flatMap(([b, list]) => list
      .sort((p, q) => q.at - p.at)
      .map((p, k) => ({
        p, x: cx + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step,
        y: y((b + 0.5) * BIN), out: p.gapPct >= HI || p.gapPct <= LO,
      })))
  }, [pairs, cx, step, height]) // eslint-disable-line react-hooks/exhaustive-deps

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
