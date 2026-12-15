import { useEffect, useState } from 'react'

// The first caller (the blue dot) lands on the top corner, and the trellis grows down from it.
function Mark({ size }: { size: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <g fill="none" className="mark-lattice" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <path className="edge" pathLength={1} d="M12 3 21 12 12 21" />
        <path className="edge" pathLength={1} d="M12 3 3 12 12 21" />
        <path className="rib a" pathLength={1} d="M7.5 7.5 16.5 16.5" />
        <path className="rib b" pathLength={1} d="M16.5 7.5 7.5 16.5" />
      </g>
      <circle className="mark-dot dot" cx="12" cy="3.2" r="2.6" />
    </svg>
  )
}

const firstVisit = !sessionStorage.getItem('trellis-seen')
sessionStorage.setItem('trellis-seen', '1')

/** Header lockup: plays on the first page of a visit and again on hover. */
export function Logo() {
  const [take, setTake] = useState(firstVisit ? 1 : 0)
  return (
    <span className={`logo${take ? ' logo-play' : ''}`} key={take} onMouseEnter={() => setTake(n => n + 1)}>
      <Mark size={22} />
      <span className="word">{[...'Trellis'].map((c, i) => <span key={i} style={{ '--i': i } as React.CSSProperties}>{c}</span>)}</span>
    </span>
  )
}

/** The mark drawing itself on repeat while data loads. */
export function LogoLoader({ label }: { label: string }) {
  const [take, setTake] = useState(1)
  useEffect(() => {
    const t = setInterval(() => setTake(n => n + 1), 1700)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="logo-loader" role="status">
      <span className="logo-play" key={take}><Mark size={56} /></span>
      <span className="muted">{label}</span>
    </div>
  )
}
