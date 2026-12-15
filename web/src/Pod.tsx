import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { ArrowRight, ShareNetwork } from '@phosphor-icons/react'
import { useApi, type Person, type Pod, type Quorum } from './api'
import { AssetMark, Face, Notice, Side, Term } from './components'
import { ago, count, day, pct, price, setPicks, signed, usePicks } from './format'
import { Failure, Loading } from './Home'
import { AvatarGroup, Track } from './smooth'

const DAY = 86_400_000
const idsParam = (ids: number[]) => [...ids].sort((a, b) => a - b).join(',')
const QUORUM = 'Two or more of these traders opening the same asset and side within 24 hours.'
const OUTSIDE = 'Counted outside BTC, ETH and ZEC, where almost every call has someone before it.'

export function PodPage({ shared }: { shared?: string }) {
  const mine = usePicks()
  const [, go] = useLocation()
  const ids = shared ? shared.split(',').map(Number).filter(Number.isInteger) : mine.ids
  const { data, error } = useApi<Pod>(ids.length >= 3 ? `/api/pod?traderIds=${idsParam(ids)}` : null, undefined, 120_000)
  const [copied, setCopied] = useState(false)
  const title = shared ? 'A shared pod' : mine.sample ? 'Sample pod' : 'Your pod'
  const actions = (empty: boolean) => (
    <div className="actions">
      {shared
        ? <button type="button" className="btn" onClick={() => { setPicks(ids); go('/you') }}>Make this my pod</button>
        : <Link href="/traders" className={`btn${empty ? '' : ' ghost'}`}>{mine.sample ? 'Pick your traders' : 'Change picks'}</Link>}
      {!empty && (
        <button type="button" className="btn ghost" onClick={() => navigator.clipboard.writeText(`${location.origin}/s/${idsParam(ids)}`).then(() => setCopied(true))}>
          <ShareNetwork size={16} /> {copied ? 'Link copied' : 'Copy share link'}
        </button>
      )}
    </div>
  )
  if (ids.length < 3) return <div className="page narrow"><h1 className="page-title">{title}</h1><p className="muted">Pick at least 3 traders.</p>{actions(true)}</div>
  if (error) return <Failure message={error} />
  if (!data) return <Loading />
  const pod = data.data
  const empty = pod.overlap.eligibleCalls === 0
  return (
    <div className="page narrow pod">
      <h1 className="page-title">{title}</h1>
      {!shared && mine.sample && <p className="muted">A sample pod until you pick your own traders.</p>}

      <div className="pod-members">
        <div className="pod-row pod-head muted small" aria-hidden>
          <span /><span><Term tip={OUTSIDE}>Called first</Term></span><span>Repeated the pod</span>
        </div>
        {pod.members.map(m => (
          <Link key={m.id} href={`/traders/${m.id}`} className={`pod-row${!shared && pod.swap?.drop.traderId === m.id ? ' drop' : ''}`}>
            <span className="pod-who"><Face name={m.name} src={m.avatarUrl} size={30} /><span className="ellipsis">{m.name}</span></span>
            <span className="num">{m.shared ? `${m.firstOut} of ${m.shared}` : '–'}</span>
            <span className="num">{m.eligibleCalls ? `${m.joinedInSet} of ${m.eligibleCalls}` : 'No timed calls'}</span>
          </Link>
        ))}
      </div>
      <p className="small muted">
        {empty
          ? 'None of these traders has a timed call yet, so there is nothing to compare.'
          : `${count(pod.overlap.repeatedCalls, 'call')} of ${pod.overlap.eligibleCalls} (${pct(pod.overlap.repeatPct)}) repeat another member within 24 hours.`}
      </p>

      {pod.swap && !shared && <Swap pod={pod} />}
      {actions(empty)}

      <Quorums quorums={pod.quorums} since={shared ? null : mine.since} sample={!shared && mine.sample} shared={!!shared} />
      <Notice compact />
    </div>
  )
}

function Swap({ pod }: { pod: Pod }) {
  const { drop, add, after } = pod.swap!
  const out = pod.members.find(m => m.id === drop.traderId)
  return (
    <section className="swap">
      <div className="swap-pair">
        <span className="pod-who"><Face name={drop.name} src={drop.avatarUrl} size={34} /><span>{drop.name}</span></span>
        <ArrowRight size={18} aria-label="for" />
        <span className="pod-who"><Face name={add.name} src={add.avatarUrl} size={34} /><span>{add.name}</span></span>
      </div>
      <p className="swap-math">
        Repeats in the pod go from {pod.overlap.repeatedCalls} of {pod.overlap.eligibleCalls} calls ({pct(pod.overlap.repeatPct)})
        to {after.repeatedCalls} of {after.eligibleCalls} ({pct(after.repeatPct)}).{' '}
        {add.name} <Term tip={OUTSIDE}>called first</Term> {add.firstOut} of {add.shared} times; {drop.name}, {out?.shared ? `${out.firstOut} of ${out.shared}` : 'never'}.
      </p>
      <button type="button" className="btn" onClick={() => setPicks(after.traderIds)}>Swap {drop.name} for {add.name}</button>
    </section>
  )
}

function Quorums({ quorums, since, sample, shared }: { quorums: Quorum[]; since: number | null; sample: boolean; shared: boolean }) {
  const majors = [...new Set(quorums.filter(q => q.major).map(q => q.symbol))]
  const [assets, setAssets] = useState<'cohort' | 'all'>('cohort')
  const shown = quorums.filter(q => assets === 'all' || !q.major)
  const record = since == null ? [] : shown.filter(q => q.formedAt >= since)
  const earlier = since == null ? shown : shown.filter(q => q.formedAt < since)
  const scored = record.filter(q => q.status7D === 'ready' && q.return7D != null)
  return (
    <section className="quorums">
      <div className="quorums-head">
        <h2 className="section-title"><Term tip={QUORUM}>Quorums</Term></h2>
        {majors.length > 0 && (
          <Track label="Assets" value={assets} onChange={setAssets}
            options={[['cohort', `Without ${majors.join(', ')}`], ['all', 'All assets']]} />
        )}
      </div>

      {!shared && <h3 className="quorum-group">{since == null ? 'Record' : `Since you made this pod on ${day(since)}`}</h3>}
      {shared ? null : sample
        ? <p className="muted small">Pick your own traders to start a record from that moment.</p>
        : record.length === 0
          ? <p className="muted small">No quorum yet. New ones appear here with Centaur&apos;s price when they form.</p>
          : <>
            <QuorumList items={record} />
            <p className="muted small">
              {count(record.length, 'quorum')}, {scored.length} with a 7-day result
              {scored.length > 0 && `: ${scored.filter(q => q.return7D! > 0).length} gained, average ${signed(scored.reduce((a, q) => a + q.return7D!, 0) / scored.length, 1)}`}.
            </p>
          </>}

      <h3 className="quorum-group">{since == null ? 'Last 90 days' : 'Before you made this pod'}</h3>
      {earlier.length ? <QuorumList items={earlier} /> : <p className="muted small">None.</p>}
      <p className="muted small">Returns are Centaur&apos;s 1 and 7 day results for the call that formed each quorum. Past results do not predict future ones.</p>
    </section>
  )
}

function QuorumList({ items }: { items: Quorum[] }) {
  const now = Date.now()
  return (
    <ul className="rows quorum-list">
      {items.map(q => {
        const live = now - q.formedAt < DAY
        const body = <>
          <AssetMark call={q} size={24} />
          <span className="row-asset">{q.symbol}</span>
          <Side d={q.direction} />
          <span className="quorum-who">
            <AvatarGroup people={q.members as unknown as Person[]} picks={new Set()} max={4} />
            <span className="ellipsis">{q.members.map(m => m.name).join(', ')}</span>
          </span>
          <span className="row-ret d1 entry">{price(q.entry.price, q.entry.quoteSymbol)}</span>
          <span className="row-ret d1">{q.status1D === 'ready' ? `1d ${signed(q.return1D, 1)}` : ''}</span>
          <span className="row-ret">{q.status7D === 'ready' ? `7d ${signed(q.return7D, 1)}` : '7d pending'}</span>
          <span className={`row-time${live ? ' live' : ''}`}>{live ? <>Live<span className="desk-only"> · {ago(q.formedAt, now)}</span></> : day(q.formedAt)}</span>
        </>
        return (
          <li key={q.id}>
            {q.threadId ? <Link href={`/t/${q.threadId}`} className="row quorum-row">{body}</Link> : <div className="row quorum-row static">{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}

/** The newest quorum from the past week, for the home page's pod panel. Nothing when there is none. */
export function LatestQuorum({ ids }: { ids: number[] }) {
  const { data } = useApi<Pod>(ids.length >= 3 ? `/api/pod?traderIds=${idsParam(ids)}` : null, undefined, 120_000)
  const q = data?.data.quorums.find(q => !q.major && Date.now() - q.formedAt < 7 * DAY)
  if (!q) return null
  const names = q.members.map(m => m.name)
  const who = names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ')
  const line = <>{who} went {q.direction > 0 ? 'long' : 'short'} {q.symbol}, {ago(q.formedAt)}</>
  return (
    <p className="latest-quorum small">
      <Term tip={QUORUM}>Latest quorum</Term>:{' '}
      {q.threadId ? <Link href={`/t/${q.threadId}`}>{line}</Link> : line}
    </p>
  )
}
