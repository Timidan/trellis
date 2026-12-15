import { useState } from 'react'
import { Link } from 'wouter'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useApi, type Call, type Live, type Pair, type Pairs } from './api'
import { AssetMark, Face, Side, Term } from './components'
import { GapChart } from './Chart'
import { Backdrop } from './Backdrop'
import { LogoLoader } from './Logo'
import { Brand } from './Brands'
import { AvatarGroup, TraderCard, Track } from './smooth'
import { ago, count, day, gapText, pct, usePicks } from './format'
import { PicksRail } from './Picks'

export function Home() {
  const { data, error } = useApi<Live>('/api/live?limit=30', undefined, 120_000)
  const pairs = useApi<Pairs>('/api/pairs', undefined, 120_000)
  const { ids, sample } = usePicks()
  const picks = new Set(ids)
  const [assets, setAssets] = useState<'cohort' | 'all'>('cohort')
  const [who, setWho] = useState<'everyone' | 'mine'>('everyone')
  if (error || pairs.error) return <Failure message={(error ?? pairs.error)!} />
  if (!data || !pairs.data) return <Loading />
  const { items } = data.data
  const all = pairs.data.data.pairs
  const majors = [...new Set(all.filter(p => p.major).map(p => p.symbol))]
  const shown = all.filter(p => (assets === 'all' || !p.major) && (who === 'everyone' || picks.has(p.traderId)))
  const tally = (ps: Pair[]) => ({ worse: ps.filter(p => p.gapPct > 0).length, better: ps.filter(p => p.gapPct < 0).length })
  const t = tally(shown)
  const allWorse = Math.round(100 * tally(all).worse / Math.max(all.length, 1))
  const dotsAre = sample ? 'the sample traders' : 'your traders'
  return (
    <div className="page home">
      <Backdrop mode="dither" />
      <section className="lede">
        <h1>Trade calls from <Brand name="X" /> and <Brand name="Telegram" />, timed against whoever called it first.</h1>
        <div className="lede-controls">
          <Track label="Assets" value={assets} onChange={setAssets}
            options={[['cohort', `Without ${majors.join(', ')}`], ['all', 'All assets']]} />
          <Track label="Traders" value={who} onChange={setWho}
            options={[['everyone', 'Everyone'], ['mine', sample ? 'Sample traders' : 'Your traders']]} />
        </div>
      </section>

      {shown.length
        ? <GapChart pairs={shown} picks={picks} />
        : <p className="gc-empty muted">None of these traders joined a priced call in this window.</p>}
      <p className="source muted small">
        {t.worse} worse, {t.better} better and {shown.length - t.worse - t.better} the same, out of {count(shown.length, 'later call')} on the same asset and side within 24 hours of a first call, {day(data.from)} to {day(data.asOf)}.{' '}
        {assets === 'cohort' && <>Across all assets, {allWorse}% were worse. </>}
        Blue dots are {dotsAre}; each dot opens its call.{' '}
        {assets === 'cohort' && <><Term tip="These are called more than once a day on average, so nearly every call on them has someone before it and first means little.">{majors.join(', ')} left out</Term>. </>}
        Data by <a href="https://www.centaur.io" target="_blank" rel="noreferrer">Centaur</a>. Informational only, not financial advice.
      </p>

      <div className="split">
        <main>
          <h2 className="section-title">Latest calls, all assets and traders</h2>
          <div className="rows-head" aria-hidden><span>Asset</span><span>Side</span><span>First caller</span><span>Joined within 24h</span><span>Median gap</span><span>Last join</span></div>
          <ul className="rows">
            <AnimatePresence initial={false}>
              {items.map(c => <CallRow key={c.id} call={c} picks={picks} />)}
            </AnimatePresence>
          </ul>
        </main>
        <PicksRail />
      </div>
    </div>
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
