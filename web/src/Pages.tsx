import { Link } from 'wouter'
import { ArrowSquareOut, XLogo } from '@phosphor-icons/react'
import { useApi, type Call, type TraderCall, type TraderRecord } from './api'
import { AssetMark, Face, Notice, Platform, PostLink, Side, Term } from './components'
import { count, gapText, lagText, pct, price, setPicks, signed, stamp, usePicks, useTitle } from './format'
import { Failure, Loading } from './Home'
import { CopyButton, TraderCard } from './smooth'
import { CallPlot } from './Chart'
import NumberFlow from '@number-flow/react'

export function CallPage({ id }: { id: string }) {
  const { data, error, gaveUp } = useApi<Call>(`/api/threads/${encodeURIComponent(id)}`,
    c => [...c.first, ...c.joined].some(m => m.sourceState === 'checking'))
  const picks = new Set(usePicks().ids)
  useTitle(data && `${data.data.assetName} · ${data.data.direction > 0 ? 'Long' : 'Short'} | Trellis`)
  if (error) return <Failure message={error} />
  if (!data) return <Loading />
  const c = data.data
  const first = c.first[0]
  const url = `${location.origin}/t/${c.id}`
  const worse = c.joined.filter(j => j.gapPct != null && j.gapPct > 0.005).length
  const priced = c.joined.filter(j => j.gapPct != null).length
  const text = `${first.name} called ${c.direction > 0 ? 'long' : 'short'} ${c.symbol} first. ${c.joined.length} joined within 24h; ${worse} of ${priced} got a worse entry.`
  return (
    <div className="page">
      <section className="call-lede">
        <div className="call-title">
          <AssetMark call={c} size={40} />
          <h1>{c.assetName} <span className="muted">{c.symbol}</span></h1>
          <Side d={c.direction} />
        </div>
        <p className="muted">
          {first.name} called first: the earliest {c.symbol} {c.direction > 0 ? 'long' : 'short'} in the 24 hours before {c.joined.length === 1 ? 'the next call' : `these ${c.joined.length} joins`}.
          {first.earlier && <> Earlier: <Link href={`/t/${first.earlier.threadId}`}>{first.earlier.name}&apos;s {c.symbol} {c.direction > 0 ? 'long' : 'short'}, {lagText(first.earlier.lagMs).replace(' later', '')} before</Link>.</>}
          {c.major ? ` ${c.symbol} is left out of the home headline: it is called too often for first to mean much.` : ''}
        </p>
      </section>
      <div className="call-grid">
        <div className="call-count">
          <NumberFlow className="gc-count" value={worse} />
          <span className="call-count-label">{priced ? `of ${priced} ${priced < c.joined.length ? 'compared joins' : priced === 1 ? 'join' : 'joins'} got a worse entry than ${first.name}` : 'No join was compared'}</span>
          <div className="actions">
            <a className="btn" href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">
              <XLogo size={16} weight="bold" /> Post on X
            </a>
            <CopyButton text={url} />
          </div>
        </div>
        <CallPlot call={c} picks={picks} />
      </div>

      <h2 className="section-title">Check each entry against its post</h2>
      <div className="table-wrap">
        <table className="people">
          <thead>
            <tr><th>Trader</th><th>When</th><th className="num">Entry</th><th className="num">Against first</th><th className="desk-only">Post</th></tr>
          </thead>
          <tbody>
            {[{ p: first, isFirst: true }, ...c.joined.map(p => ({ p, isFirst: false }))].map(({ p, isFirst }) => (
              <tr key={p.eventId} className={picks.has(p.traderId) ? 'mine' : ''}>
                <td>
                  <Link href={`/traders/${p.traderId}`} className="who">
                    <Face name={p.name} src={p.avatarUrl} size={26} /> <TraderCard id={p.traderId} name={p.name}><span className="ellipsis">{p.name}</span></TraderCard>
                  </Link>
                  <span className="phone-only block"><PostLink person={p} gaveUp={gaveUp} /></span>
                </td>
                <td>{isFirst ? 'First' : `Joined ${lagText(p.lagMs ?? 0)}`}<span className="muted small block">{stamp(p.at)}</span></td>
                <td className="num">
                  {price(p.price, p.quoteSymbol)}
                  {p.priceStatus !== 'final' && <span className="muted small block">price not final</span>}
                </td>
                <td className="num">{isFirst ? '–' : gapText(p.gapPct).replace('Entry ', '')}</td>
                <td className="desk-only"><PostLink person={p} gaveUp={gaveUp} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Entry prices are Centaur&apos;s quote at the time of each post. <Term tip="For a short, a lower entry than the first caller is worse; for a long, a higher one is.">Worse</Term> means
        a higher price on a long or a lower one on a short.
      </p>
      <Notice compact />
    </div>
  )
}

const ROLE: Record<TraderCall['role'], string> = {
  first: 'First', joined: 'Joined', alone: 'Alone', pending: 'Too recent', tied: 'Same time', partial: 'Near the data start', untimed: 'Not timed',
}

export function TraderPage({ id }: { id: string }) {
  const { data, error } = useApi<TraderRecord>(`/api/traders/${encodeURIComponent(id)}?limit=50`)
  const mine = usePicks()
  useTitle(data && `${data.data.trader.name} | Trellis`)
  if (error) return <Failure message={error} />
  if (!data) return <Loading />
  const { trader: t, stats: s, calls } = data.data
  const timed = s.first + s.joined + s.alone
  return (
    <div className="page">
      <header className="trader-head">
        <Face name={t.name} src={t.avatarUrl} size={64} />
        <div>
          <h1>{t.name}</h1>
          {t.profileUrl && (
            <a href={t.profileUrl} target="_blank" rel="noreferrer noopener" className="muted">
              <Platform p={t.platform} /> {t.handle ? `@${t.handle}` : 'Profile'} <ArrowSquareOut size={12} />
            </a>
          )}
        </div>
        <PodToggle id={t.id} mine={mine} />
      </header>
      <p className="trader-line">
        {count(timed, 'timed call')} in 90 days: <b>{s.first}</b> first, <b>{s.joined}</b> joined, <b>{s.alone}</b> alone.
        {s.pricedJoins > 0 && <> Median join entry: {gapText(s.medianGapPct).replace('Entry ', '')} than the first caller.</>}
      </p>
      <p className="trader-line muted">
        {s.scored7D > 0
          ? <>After 7 days: {pct(s.winRate7D)} of {count(s.scored7D, 'call')} up, average {signed(s.meanReturn7D)}.</>
          : 'No calls old enough for a 7-day result yet.'}
        {s.untimed > 0 && <> {count(s.untimed, 'more call')} <Term tip="Inferred by Centaur from later posts, or posted after the fact, so the time of entry is not known.">not timed</Term>.</>}
      </p>
      <Notice compact />
      <h2 className="section-title">{calls.length >= 50 ? `Latest ${calls.length} calls` : 'Calls'}</h2>
      <ul className="rows">
        {calls.map(c => (
          <li key={c.eventId}>
            <Link href={c.threadIds[0] ? `/t/${c.threadIds[0]}` : '#'} className={`row trader-row${c.threadIds[0] ? '' : ' static'}`}>
              <AssetMark call={c} size={24} />
              <span className="row-asset">{c.symbol}</span>
              <Side d={c.direction} />
              <span className={`role role-${c.role}`}>{ROLE[c.role]}{c.role === 'joined' && c.lagMs != null ? ` ${lagText(c.lagMs)}` : ''}
                <span className="row-sub">{stamp(c.at).replace(' UTC', '')}{c.return7D == null ? '' : ` · 7d ${signed(c.return7D, 1)}`}</span></span>
              <span className="row-gap">{c.role === 'joined' ? gapText(c.gapPct).replace('Entry ', '') : ''}</span>
              <span className="row-ret">{c.return7D == null ? '' : `7d ${signed(c.return7D, 1)}`}</span>
              <span className="row-time">{stamp(c.at).replace(' UTC', '')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function PodToggle({ id, mine }: { id: number; mine: ReturnType<typeof usePicks> }) {
  const ids = mine.sample ? [] : mine.ids
  const inPod = ids.includes(id)
  if (!inPod && ids.length >= 10) return <span className="muted small pod-toggle">Pod is full (10)</span>
  return (
    <button type="button" className={`btn${inPod ? ' ghost' : ''} small pod-toggle`} aria-pressed={inPod}
      onClick={() => setPicks(inPod ? ids.filter(x => x !== id) : [...ids, id])}>
      {inPod ? 'In your pod' : 'Add to your pod'}
    </button>
  )
}
