import { DAY } from './calls.js'

// Eligible calls arrive in (time, event ID) order. Joining a quorum never extends its deadline.
export function clusterQuorums<T extends { assetId: number; direction: number; traderId: number; at: number }>(calls: T[]) {
  type Quorum = { forming: T; members: T[] }
  const recent = new Map<number, T[]>()
  const active = new Map<number, Quorum>()
  const quorums: Quorum[] = []
  for (const call of calls) {
    const key = call.assetId * call.direction
    const prior = (recent.get(key) ?? []).filter(p => call.at - p.at <= DAY)
    const window = [...prior, call]
    recent.set(key, window)
    const current = active.get(key)
    if (current && call.at - current.forming.at <= DAY) {
      if (!current.members.some(m => m.traderId === call.traderId)) current.members.push(call)
    } else if (prior.some(p => p.at < call.at && p.traderId !== call.traderId)) {
      const members = window.filter((m, i) => window.findIndex(p => p.traderId === m.traderId) === i)
      const quorum = { forming: call, members }
      active.set(key, quorum)
      quorums.push(quorum)
    }
  }
  return quorums.reverse()
}
