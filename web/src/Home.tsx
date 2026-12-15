import { Link } from 'wouter'
import { CaretRight } from '@phosphor-icons/react'
import { useApi, type Call, type Live } from './api'
import { AssetMark, CallLine, CallLineVertical, Face, Notice, Side, Term } from './components'
import { ago, count, day, gapText, pct, usePicks } from './format'
import { PicksRail } from './Picks'

/** The call a visitor sees drawn large: outside the busiest assets, most priced joiners. */
function feature(items: Call[]) {
  const score = (c: Call) => (c.major ? 0 : 100) + c.joined.filter(j => j.gapPct != null).length
  return [...items].sort((a, b) => score(b) - score(a))[0]
}

export function Home() {
  const { data, error } = useApi<Live>('/api/live?limit=30')
  const picks = new Set(usePicks().ids)
  if (error) return <Failure message={error} />
  if (!data) return <Loading />
  const { headline: h, items } = data.data
  const lead = feature(items)
  const excluded = h.excludedAssets?.map(a => a.symbol).join(', ') ?? 'Bitcoin, Ethereum and Solana'
  return (
    <div className="page home">
      <section className="hero">
        <h1>Joining a trade late meant a worse entry <em>{Math.round(h.worsePct)}%</em> of the time.</h1>
        <p className="hero-sub">
          {count(h.pricedPairs, 'priced pair')} of a first call and a later one, {day(data.from)} to {day(data.asOf)}, outside{' '}
          <Term tip="The most-called assets are left out: on them, nearly every call has someone before it, so first means little.">{excluded}</Term>.
          {h.all ? ` Across all assets: ${pct(h.all.worsePct)} of ${h.all.pricedPairs}.` : ''}{' '}
          After 7 days, {pct(h.first7D.winRate)} of first calls were up, against {pct(h.joined7D.winRate)} of the calls that joined them.
        </p>
        <Notice />
      </section>

      <div className="split">
        <main>
          {lead && <Featured call={lead} picks={picks} />}
          <h2 className="section-title">Latest calls with joiners</h2>
          <ul className="rows">
            {items.map(c => <CallRow key={c.id} call={c} picks={picks} />)}
          </ul>
        </main>
        <PicksRail />
      </div>
    </div>
  )
}

function Featured({ call, picks }: { call: Call; picks: Set<number> }) {
  return (
    <article className="featured">
      <header>
        <AssetMark call={call} size={36} />
        <div>
          <h2>{call.assetName} <span className="muted">{call.symbol}</span></h2>
          <span className="muted small">{count(call.joined.length, 'trader')} joined within 24 hours</span>
        </div>
        <Side d={call.direction} />
        <Link href={`/t/${call.id}`} className="btn ghost">Open <CaretRight size={14} weight="bold" /></Link>
      </header>
      <div className="wide-only"><CallLine call={call} picks={picks} /></div>
      <div className="narrow-only"><CallLineVertical call={call} picks={picks} /></div>
    </article>
  )
}

export function CallRow({ call, picks }: { call: Call; picks: Set<number> }) {
  const first = call.first[0]
  const gaps = call.joined.map(j => j.gapPct).filter((g): g is number => g != null).sort((a, b) => a - b)
  const median = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null
  const mine = [first, ...call.joined].some(p => picks.has(p.traderId))
  return (
    <li>
      <Link href={`/t/${call.id}`} className={`row${mine ? ' mine' : ''}`}>
        <AssetMark call={call} size={26} />
        <span className="row-asset">{call.symbol}</span>
        <Side d={call.direction} />
        <span className="row-first">
          <Face name={first.name} src={first.avatarUrl} size={22} picked={picks.has(first.traderId)} />
          <span className="ellipsis">{first.name}</span>
        </span>
        <span className="row-joined">
          <span className="stack">
            {call.joined.slice(0, 4).map(j => <Face key={j.eventId} name={j.name} src={j.avatarUrl} size={22} picked={picks.has(j.traderId)} />)}
          </span>
          +{call.joined.length}
        </span>
        <span className="row-gap">{median == null ? '–' : gapText(median).replace('Entry ', '')}</span>
        <span className="row-time">{ago(call.lastJoinAt)}</span>
      </Link>
    </li>
  )
}

export const Loading = () => <div className="page"><p className="muted">Loading Centaur data…</p></div>
export const Failure = ({ message }: { message: string }) => (
  <div className="page"><p className="error">Could not load data: {message}. The last good copy will show once the server has one.</p></div>
)
