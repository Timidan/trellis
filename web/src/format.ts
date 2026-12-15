import { useEffect, useSyncExternalStore } from 'react'

// Client-side navigation keeps the first page's <title>, so each page sets its own once it knows it.
export function useTitle(title: string | undefined) {
  useEffect(() => { if (title) document.title = title }, [title])
}

const H = 3_600_000

export function lagText(ms: number) {
  if (ms < H) return `${Math.max(1, Math.round(ms / 60_000))}m later`
  const h = ms / H
  return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)}h later`
}

export function gapText(gap: number | null | undefined) {
  if (gap == null) return 'Entry not compared'
  const v = Math.abs(gap)
  if (v < 0.005) return 'Same entry'
  return `Entry ${v < 10 ? v.toFixed(2) : v.toFixed(1)}% ${gap > 0 ? 'worse' : 'better'}`
}

export function pct(v: number | null | undefined, digits = 0) {
  return v == null ? '–' : `${v.toFixed(digits)}%`
}

export function signed(v: number | null | undefined, digits = 2) {
  if (v == null) return '–'
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`
}

export function price(v: number | null | undefined, quote?: string | null) {
  if (v == null) return '–'
  const digits = v >= 1000 ? 0 : v >= 1 ? 2 : Math.min(8, 2 - Math.floor(Math.log10(v)) + 2)
  const s = v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: v >= 1000 ? 0 : Math.min(2, digits) })
  return quote === 'USD' || quote === 'USDT' || quote === 'USDC' ? `$${s}` : `${s}${quote ? ` ${quote}` : ''}`
}

export function ago(t: number, now = Date.now()) {
  const m = Math.round((now - t) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const day = (t: number) => dayFmt.format(t)
const timeFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
export const stamp = (t: number) => `${timeFmt.format(t)} UTC`

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

// Picked traders live in this browser only.
const KEY = 'trellis.picks'
const SINCE = 'trellis.podSince'
// ponytail: sample set ids fixed by hand from the live directory; revisit if Centaur drops one.
export const SAMPLE_IDS: number[] = [578, 69, 3205, 19, 370]
let listeners: (() => void)[] = []
function read(): { ids: number[]; sample: boolean; since: number | null } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    // The pod's record starts when its picks were last set; older browsers get it now.
    if (Array.isArray(v) && v.every(Number.isInteger)) {
      if (!localStorage.getItem(SINCE)) localStorage.setItem(SINCE, String(Date.now()))
      return { ids: v, sample: false, since: Number(localStorage.getItem(SINCE)) }
    }
  } catch { /* fall through */ }
  return { ids: SAMPLE_IDS, sample: true, since: null }
}
let snapshot = read()
export function setPicks(ids: number[]) {
  localStorage.setItem(KEY, JSON.stringify(ids))
  localStorage.setItem(SINCE, String(Date.now()))
  snapshot = read()
  listeners.forEach(l => l())
}
export function usePicks() {
  return useSyncExternalStore(cb => {
    listeners.push(cb)
    return () => { listeners = listeners.filter(l => l !== cb) }
  }, () => snapshot)
}
