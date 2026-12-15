import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { idOf, pairs, pickedSet, ReadError, setIds, thread } from './views.js'

const fonts = ['RedditSans-Medium.ttf', 'RedditSans-Bold.ttf', 'RedditMono-Medium.ttf', 'DejaVuSans.ttf']
  .map(f => fileURLToPath(new URL(`../assets/${f}`, import.meta.url)))
const origin = process.env.PUBLIC_ORIGIN ?? `http://localhost:${process.env.PORT ?? 3000}`
const disclosure = 'Data by Centaur. Informational only, not financial advice.'
// The site's ice palette.
const C = { bg: '#e9eeff', ink: '#0e1a45', muted: '#4f5b85', line: '#cdd4ec', blue: '#335af7', long: '#08794a', short: '#c4314a', dot: '#5f6890' }

function escape(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

type Opts = { color?: string; width?: number; weight?: number; mono?: boolean; anchor?: 'start' | 'end' | 'middle' }
function text(x: number, y: number, size: number, label: string, o: Opts = {}) {
  const fit = Math.min(size, Math.floor((o.width ?? 1080) / ((o.mono ? 0.62 : 0.56) * Math.max(label.length, 1))))
  return `<text x="${x}" y="${y}" fill="${o.color ?? C.ink}" font-size="${fit}" font-weight="${o.weight ?? 500}"`
    + ` font-family="${o.mono ? 'Reddit Mono' : 'Reddit Sans'}, DejaVu Sans" text-anchor="${o.anchor ?? 'start'}">${escape(label)}</text>`
}

// The site's drifting field, frozen: small blue squares thinning out from the top right corner.
function field() {
  let out = ''
  for (let y = 0; y < 230; y += 7) for (let x = 700; x < 1200; x += 7) {
    const d = Math.hypot((1200 - x) / 500, y / 230)
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
    if (n - Math.floor(n) < 0.9 - d) out += `<rect x="${x}" y="${y}" width="5" height="5" fill="${C.blue}" opacity="0.55"/>`
  }
  return out
}

const HOUR = 3_600_000
const STEPS = [2, 5, 10, 20, 50, 100]

function threadCard(id: number) {
  const t = thread(id)
  const direction = t.direction === 1 ? 'Long' : 'Short'
  const first = t.first.map(m => m.name).join(' + ')
  const priced = t.joined.filter(j => j.gapPct !== null)
  const worse = priced.filter(j => (j.gapPct ?? 0) > 0.005).length
  const later = t.joined.length
  const summary = `${first} posted the earliest ${t.symbol} ${direction.toLowerCase()} in the 24 hours before ${later} later call${later === 1 ? '' : 's'}. ${priced.length ? `${worse} of ${priced.length} got a worse entry.` : 'None could be compared.'}`
  // Plot: time after the first call across, entry gap up (worse) and down (better), as on the call page.
  const X0 = 520, X1 = 1040, MID = 380, HALF = 130
  const m = STEPS.find(s => s >= Math.max(...priced.map(j => Math.abs(j.gapPct ?? 0)), 0.01)) ?? 100
  const px = (lag: number) => X0 + Math.min(lag / (24 * HOUR), 1) * (X1 - X0)
  const py = (g: number) => MID - (Math.max(-m, Math.min(m, g)) / m) * HALF
  const plot = [m, -m].map(v => `<line x1="${X0 - 20}" x2="${X1 + 10}" y1="${py(v)}" y2="${py(v)}" stroke="${C.line}"/>`
      + text(1140, py(v) + 7, 20, `${v > 0 ? '+' : '−'}${m}% ${v > 0 ? 'worse' : 'better'}`, { color: C.muted, mono: true, anchor: 'end' })).join('')
    + `<line x1="${X0 - 20}" x2="${X1 + 10}" y1="${MID}" y2="${MID}" stroke="${C.ink}" stroke-width="2"/>`
    + [0, 6, 12, 18, 24].map(h => text(px(h * HOUR), 560, 20, h ? `${h}h` : 'Call', { color: C.muted, mono: true, anchor: h ? 'middle' : 'start' })).join('')
    + priced.map(j => `<line x1="${px(j.lagMs)}" x2="${px(j.lagMs)}" y1="${MID}" y2="${py(j.gapPct!)}" stroke="${C.ink}" stroke-opacity="0.45" stroke-width="2"/>`
      + `<circle cx="${px(j.lagMs)}" cy="${py(j.gapPct!)}" r="10" fill="${C.dot}"/>`).join('')
    + `<circle cx="${X0}" cy="${MID}" r="13" fill="${C.blue}"/>`
  return {
    path: `/t/${t.id}`, title: `${t.assetName} · ${direction} | Trellis`,
    description: `${summary} ${disclosure}`,
    content: text(60, 178, 64, t.assetName, { weight: 700, width: 700 })
      + text(60, 228, 30, `${t.symbol} · ${direction}`, { color: t.direction === 1 ? C.long : C.short, weight: 700 })
      + text(60, 420, 150, String(worse), { weight: 700, mono: true, width: 400 })
      + text(64, 470, 24, priced.length ? `of ${priced.length} ${priced.length === 1 ? 'join' : 'joins'} got a worse` : 'No join was compared', { color: C.muted, width: 400 })
      + (priced.length ? text(64, 502, 24, `entry than ${first}`, { color: C.muted, width: 400 }) : '')
      + plot,
  }
}

function setCard(input: string) {
  const { members, overlap, traderIds } = pickedSet(setIds(input).sort((a, b) => a - b))
  const { repeatedCalls, eligibleCalls, repeatPct } = overlap
  const title = `${members.length} traders · ${repeatedCalls} of ${eligibleCalls} calls repeated`
  const columns = Math.ceil(members.length / 2)
  return {
    path: `/s/${traderIds.join(',')}`, title: `${title} | Trellis`,
    description: `${members.map(m => m.name).join(', ')}. ${disclosure}`,
    content: text(60, 178, 58, title, { weight: 700 })
      + text(60, 230, 30, repeatPct === null ? 'No eligible calls' : `${repeatPct.toFixed(1)}% repeated within 24 hours`, { color: C.muted })
      + members.map((m, i) => text(i < columns ? 60 : 625, 312 + 52 * (i % columns), 36, m.name, { width: 510 })).join(''),
  }
}

// The home page's default view: every priced join outside the majors, worse entries above the first caller's line.
function homeCard() {
  const shown = pairs().pairs.filter(p => !p.major)
  const worse = shown.filter(p => p.gapPct > 0).length
  const LO = -10, HI = 16, BIN = 0.5, MID = 400, ROW = 6, CX = 880
  const rows = new Map<number, number>()
  const dots = shown.map(p => {
    const b = Math.floor(Math.min(HI - BIN / 2, Math.max(LO + BIN / 2, p.gapPct)) / BIN)
    const k = rows.get(b) ?? 0
    rows.set(b, k + 1)
    const x = CX + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 7
    const color = p.gapPct > 0 ? C.blue : C.dot, out = p.gapPct >= HI || p.gapPct <= LO
    return `<circle cx="${x}" cy="${MID - (b + 0.5) * ROW}" r="2.7" ${out ? `fill="none" stroke="${color}"` : `fill="${color}"`}/>`
  }).join('')
  return {
    path: '/', image: '/og/h/home.png', title: 'Trellis: who called it first',
    description: `${worse} of ${shown.length} joins got a worse entry than the first caller. For every trade X and Telegram traders post on Centaur: who called it first, who joined later, and what joining late cost.`,
    content: text(60, 178, 64, 'Who called it first', { weight: 700, width: 660 })
      + text(60, 228, 30, 'Every trade X and Telegram traders post on Centaur', { color: C.muted, width: 640 })
      + text(60, 420, 150, String(worse), { weight: 700, mono: true, width: 400 })
      + text(64, 470, 24, `of ${shown.length} joins got a worse`, { color: C.muted, width: 400 })
      + text(64, 502, 24, 'entry than the first caller', { color: C.muted, width: 400 })
      + `<line x1="700" x2="1140" y1="${MID}" y2="${MID}" stroke="${C.ink}" stroke-width="2"/>${dots}`
      + text(1140, MID - 14, 20, 'worse', { color: C.muted, mono: true, anchor: 'end' })
      + text(1140, MID + 30, 20, 'better', { color: C.muted, mono: true, anchor: 'end' }),
  }
}

export function card(kind: string, input: string) {
  if (kind === 'h') return homeCard()
  if (kind === 't') return threadCard(idOf(input))
  if (kind === 's') return setCard(input)
  throw new ReadError(404, 'NOT_FOUND', 'Page not found.')
}

type Card = ReturnType<typeof card>

export function png({ content }: Card) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="${C.bg}"/>
    ${field()}
    <g transform="translate(60 44) scale(1.5)" fill="none" stroke="${C.ink}" stroke-width="1.8" stroke-linejoin="round">
      <path d="M12 3 21 12 12 21 3 12Z M7.5 7.5 16.5 16.5 M16.5 7.5 7.5 16.5"/><circle cx="12" cy="3.2" r="2.6" fill="${C.blue}" stroke="none"/>
    </g>
    ${text(108, 80, 32, 'Trellis', { weight: 700 })}${content}
    ${text(60, 600, 20, disclosure, { color: C.muted })}
  </svg>`
  return new Resvg(svg, { font: { loadSystemFonts: false, fontFiles: fonts, defaultFontFamily: 'Reddit Sans' } }).render().asPng()
}

export function indexPage() {
  const file = 'web/dist/index.html'
  if (!existsSync(file)) throw new ReadError(503, 'NOT_READY', 'Web build unavailable.')
  return readFileSync(file, 'utf8')
}

export function sharePage({ path, title, description, image: card = `/og${path}.png` }: Card & { image?: string }) {
  const url = escape(new URL(path, origin).href)
  const image = escape(new URL(card, origin).href)
  const tags = `<title>${escape(title)}</title>
    <link rel="canonical" href="${url}">
    <meta name="description" content="${escape(description)}">
    <meta property="og:type" content="website">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${escape(title)}">
    <meta property="og:description" content="${escape(description)}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escape(title)}">
    <meta name="twitter:description" content="${escape(description)}">
    <meta name="twitter:image" content="${image}">`
  return indexPage()
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>|<meta\b[^>]*\b(?:name|property)=["'](?:description|og:[^"']+|twitter:[^"']+)["'][^>]*>|<link\b[^>]*\brel=["']canonical["'][^>]*>/gi, '')
    .replace(/<\/head>/i, () => tags + '</head>')
}
