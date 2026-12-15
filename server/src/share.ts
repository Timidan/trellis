import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { idOf, pickedSet, ReadError, setIds, thread } from './views.js'

const font = fileURLToPath(new URL('../assets/DejaVuSans.ttf', import.meta.url))
const origin = process.env.PUBLIC_ORIGIN ?? `http://localhost:${process.env.PORT ?? 3000}`
const disclosure = 'Data by Centaur. Informational only, not financial advice.'
const muted = '#a1a1a1'

function escape(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function text(x: number, y: number, size: number, label: string, color = '#fafafa', width = 1080) {
  const fit = Math.min(size, Math.floor(width / (0.66 * label.length)))
  return `<text x="${x}" y="${y}" fill="${color}" font-size="${fit}">${escape(label)}</text>`
}

function threadCard(id: number) {
  const t = thread(id)
  const direction = t.direction === 1 ? 'Long' : 'Short'
  const first = t.first.map(m => m.name).join(' + ')
  const last = t.joined.at(-1)!
  const minutes = Math.floor(last.lagMs / 60000)
  const lag = minutes < 1 ? '<1 min' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  const gap = last.gapPct
  const diff = gap === null ? 'Unavailable' : `${Math.abs(gap).toFixed(2)}%`
  const label = gap === null || gap === 0 ? 'Entry gap' : gap > 0 ? 'Worse entry' : 'Better entry'
  return {
    path: `/t/${t.id}`, title: `${t.assetName} · ${direction} | Trellis`,
    description: `${first} → ${last.name}, ${lag} later. ${label} · ${diff}. ${disclosure}`,
    content: text(60, 174, 76, t.assetName, '#fafafa', 870)
      + text(960, 172, 49, direction, t.direction === 1 ? '#20e98b' : '#ff6568', 180)
      + text(60, 264, 26, t.first.length > 1 ? 'Tied first' : 'First', muted)
      + text(625, 264, 26, t.joined.length > 1 ? `Latest of ${t.joined.length} joins` : 'Joined', muted)
      + text(60, 328, 50, first, '#fafafa', 510) + text(625, 328, 50, last.name, '#fafafa', 510)
      + text(60, 425, 26, 'Time between calls', muted) + text(625, 425, 26, label, muted)
      + text(60, 504, 70, lag) + text(625, 504, 70, diff, '#fafafa', 510),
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
    content: text(60, 168, 64, title)
      + text(60, 224, 30, repeatPct === null ? 'No eligible calls' : `${repeatPct.toFixed(1)}% repeated within 24 hours`, muted)
      + members.map((m, i) => text(i < columns ? 60 : 625, 306 + 52 * (i % columns), 36,
        m.name, '#fafafa', 510)).join(''),
  }
}

export function card(kind: string, input: string) {
  if (kind === 't') return threadCard(idOf(input))
  if (kind === 's') return setCard(input)
  throw new ReadError(404, 'NOT_FOUND', 'Page not found.')
}

type Card = ReturnType<typeof card>

export function png({ content }: Card) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="DejaVu Sans">
    <rect width="1200" height="630" fill="#060606"/>
    <rect x="60" y="42" width="10" height="31" fill="#335af7"/>
    ${text(86, 70, 32, 'Trellis')}${content}
    ${text(60, 588, 25, disclosure, muted)}
  </svg>`
  return new Resvg(svg, { font: { loadSystemFonts: false, fontFiles: [font] } }).render().asPng()
}

export function indexPage() {
  const file = 'web/dist/index.html'
  if (!existsSync(file)) throw new ReadError(503, 'NOT_READY', 'Web build unavailable.')
  return readFileSync(file, 'utf8')
}

export function sharePage({ path, title, description }: Card) {
  const url = escape(new URL(path, origin).href)
  const image = escape(new URL(`/og${path}.png`, origin).href)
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
