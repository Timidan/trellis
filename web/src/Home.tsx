import { useState } from 'react'
import { Link } from 'wouter'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useApi, type Call, type Envelope, type Live, type Pair, type Pairs, type Person } from './api'
import { AssetMark, Face, Side, Term } from './components'
import { GapChart } from './Chart'
import { Backdrop } from './Backdrop'
import { LogoLoader } from './Logo'
import { Brand } from './Brands'
import { AvatarGroup, TraderCard, Track } from './smooth'
import { ago, count, day, gapText, lagText, usePicks, useTitle } from './format'
import { PodRail } from './Pod'

type Example = { call: Call; first: Person; join: Person & { gapPct: number } }

// A recent call outside the majors whose first priced join paid a typical 1-10% more, to illustrate
// the three steps; any priced join when none did.
function example(items: Call[]): Example | undefined {
  const priced = items.filter(c => !c.major).flatMap(call => {
    const join = call.joined.find(j => j.gapPct != null)
    return join ? [{ call, first: call.first[0], join: join as Example['join'] }] : []
  })
  return priced.find(e => e.join.gapPct >= 1 && e.join.gapPct <= 10) ?? priced[0]
}

function How({ ex }: { ex?: Example }) {
  const side = ex && (ex.call.direction > 0 ? 'long' : 'short')
  return (
    <ol className="how">
      <li>
        <span className="how-fig">{ex && <><AssetMark call={ex.call} size={28} /><Face name={ex.first.name} src={ex.first.avatarUrl} size={28} /></>}</span>
        <b>A trader calls a trade</b>
        <span className="muted">{ex ? `${ex.first.name}, ${ex.call.symbol} ${side}, ${day(ex.first.at)}` : 'A long or short posted on X or Telegram'}</span>
      </li>
      <li>
        <span className="how-fig">{ex && <AvatarGroup people={ex.call.joined} picks={new Set()} max={4} />}</span>
        <b>Others join within 24 hours</b>
        <span className="muted">{ex ? `${count(ex.call.joined.length, 'trader')}, first ${lagText(ex.join.at - ex.first.at)}` : 'Same asset, same side'}</span>
      </li>
      <li>
        <span className="how-fig"><span className="how-gap">{ex && gapText(ex.join.gapPct).replace('Entry ', '')}</span></span>
        <b>Trellis compares entries</b>
        <span className="muted">{ex ? `${ex.join.name} against ${ex.first.name}` : 'Each join against the first price'}</span>
      </li>
    </ol>
  )
}

export function Home() {
  useTitle('Trellis: who called it first')
  const { data, error } = useApi<Live>('/api/live?limit=30', undefined, 120_000)
  const pairs = useApi<Pairs>('/api/pairs', undefined, 120_000)
  const ex = data && example(data.data.items)
  return (
    <div className="page home">
      <Backdrop mode="dither" />
      <section className="lede">
        <h1>Trade calls from <Brand name="X" /> and <Brand name="Telegram" />, timed against whoever called it first.</h1>
        <p className="lede-sub">See which traders call a trade first and which repeat it, across every long and short Centaur has recorded{data ? ` since ${day(data.from)}` : ''}.</p>
        <How ex={ex} />
        <div className="lede-actions">
          <Link className="btn" href="/traders">Build your pod</Link>
          {ex && <Link className="btn ghost" href={`/t/${ex.call.id}`}>Open this call</Link>}
        </div>
      </section>
      {error || pairs.error
        ? <p className="error">Could not load data: {error ?? pairs.error}. The last good copy will show once the server has one.</p>
        : data && pairs.data ? <Board live={data} pairs={pairs.data} /> : <LogoLoader label="Loading Centaur data…" />}
    </div>
  )
}

function Board({ live, pairs }: { live: Envelope<Live>; pairs: Envelope<Pairs> }) {
  const { ids, sample } = usePicks()
  const picks = new Set(ids)
  const [assets, setAssets] = useState<'cohort' | 'all'>('cohort')
  const [who, setWho] = useState<'everyone' | 'mine'>('everyone')
  const all = pairs.data.pairs
  const majors = [...new Set(all.filter(p => p.major).map(p => p.symbol))]
  const shown = all.filter(p => (assets === 'all' || !p.major) && (who === 'everyone' || picks.has(p.traderId)))
  const worse = (ps: Pair[]) => ps.filter(p => p.gapPct > 0).length
  const allWorse = Math.round(100 * worse(all) / Math.max(all.length, 1))
  const pod = sample ? 'sample pod' : 'your pod'
  return (
    <>
      <div className="board-head">
        <h2 className="section-title">All joins, {day(live.from)} to {day(live.asOf)}</h2>
        <div className="lede-controls">
          <Track label="Assets" value={assets} onChange={setAssets}
            options={[['cohort', `Without ${majors.join(', ')}`], ['all', 'All assets']]} />
          <Track label="Traders" value={who} onChange={setWho}
            options={[['everyone', 'Everyone'], ['mine', sample ? 'Sample pod' : 'Your pod']]} />
        </div>
      </div>
      {shown.length
        ? <GapChart pairs={shown} picks={picks} />
        : <p className="gc-empty muted">None of these traders joined a priced call in this window.</p>}
      <p className="source muted small">
        {count(shown.length, 'join')} shown.{' '}
        {assets === 'cohort' && <>All assets: {allWorse}% worse. <Term tip="Called more than once a day on average, so nearly every call has someone before it and first means little.">Why {majors.join(', ')} are out</Term>. </>}
        Blue dots: {pod}. Each dot opens its call.
      </p>
      <div className="split">
        <main id="latest">
          <h2 className="section-title">Latest calls</h2>
          <div className="rows-head" aria-hidden><span>Asset</span><span>Side</span><span>First caller</span><span>Joined within 24h</span><span>Median gap</span><span>Last join</span></div>
          <ul className="rows">
            <AnimatePresence initial={false}>
              {live.data.items.filter(c => assets === 'all' || !c.major).slice(0, 10).map(c => <CallRow key={c.id} call={c} picks={picks} />)}
            </AnimatePresence>
          </ul>
        </main>
        <PodRail />
      </div>
    </>
  )
}

export function CallRow({ call, picks }: { call: Call; picks: Set<number> }) {
  const first = call.first[0]
  const gaps = call.joined.map(j => j.gapPct).filter((g): g is number => g != null).sort((a, b) => a - b)
  const median = gaps.length ? (gaps[(gaps.length - 1) >> 1] + gaps[gaps.length >> 1]) / 2 : null
  const mine = [first, ...call.joined].some(p => picks.has(p.traderId))
  const reduce = useReducedMotion()
  return (
    <motion.li layout={!reduce} initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
      transition={reduce ? { duration: 0 } : { type: 'spring', bounce: 0.15, duration: 0.45 }}>
      <Link href={`/t/${call.id}`} className={`row${mine ? ' mine' : ''}`}>
        <AssetMark call={call} size={26} />
        <span className="row-asset">{call.symbol}</span>
        <Side d={call.direction} />
        <span className="row-first">
          <Face name={first.name} src={first.avatarUrl} size={22} picked={picks.has(first.traderId)} />
          <TraderCard id={first.traderId} name={first.name} focusable={false}><span className="ellipsis">{first.name}</span></TraderCard>
        </span>
        <span className="row-joined">
          <AvatarGroup people={call.joined} picks={picks} max={4} />
          <span className="muted"><span className="phone-only">+</span>{call.joined.length}<span className="desk-only"> joined</span></span>
        </span>
        <span className="row-gap">{median == null ? '–' : gapText(median).replace('Entry ', '')}</span>
        <span className="row-time">{ago(call.lastJoinAt)}</span>
      </Link>
    </motion.li>
  )
}

export const Loading = () => <div className="page"><LogoLoader label="Loading Centaur data…" /></div>
export const Failure = ({ message }: { message: string }) => (
  <div className="page"><p className="error">Could not load data: {message}. The last good copy will show once the server has one.</p></div>
)
