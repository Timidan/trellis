import { read } from './centaur.js'
import { db } from './db.js'

const lifetime = 15 * 60_000
const visible = new Map<number, number>()

// Priority only. Reads never start requests, change the schedule or persist visitor selections.
export function noteVisible(eventId: number) {
  visible.delete(eventId)
  visible.set(eventId, Date.now() + lifetime)
  if (visible.size > 400) visible.delete(visible.keys().next().value!)
}

type Source = { platform: string; identity: { handle: string | null } }
type Preview = { writtenAt: string; url: string | null }
type Message = { id: string; traderId: number; source: Source & { preview: Preview } }
type Opening = { eventId: number; messageId: string; traderId: number; positionId: number }

const put = db.prepare(`INSERT OR REPLACE INTO evidence
  SELECT eventId, messageId, traderId, positionId, ?, ?, ?, ?, ?, ? FROM calls
  WHERE eventId=? AND messageId=? AND traderId=? AND positionId=? AND threadIds!='[]'`)

function save(call: Opening, now: number, source?: Source, preview?: Preview) {
  const time = preview && Date.parse(preview.writtenAt)
  const url = preview?.url
  put.run(source?.platform, source?.identity.handle, Number.isFinite(time) ? time : null,
    url && /^https?:\/\//i.test(url) ? url : null, now, now + lifetime,
    call.eventId, call.messageId, call.traderId, call.positionId)
}

export function saveFeedLinks(group: {
  id: string; trader: { id: number }; source: Source & { url: string | null }; writtenAt: string
  events: { type: string; id: number; positionId: number; traderId: number }[]
}, now: number) {
  for (const event of group.events) {
    if (event.type !== 'open' || event.traderId !== group.trader.id) continue
    save({ eventId: event.id, messageId: group.id, traderId: event.traderId, positionId: event.positionId },
      now, group.source, { writtenAt: group.writtenAt, url: group.source.url })
  }
}

export function evidenceStatus() {
  return db.prepare(`SELECT count(*) AS checked, count(postUrl) AS available, max(checkedAt) AS checkedAt,
      min(expiresAt) AS nextExpiry, count(*) FILTER (WHERE writtenAt != eventTime) AS timeMismatches
    FROM evidence JOIN calls USING (eventId) WHERE expiresAt > ?`).get(Date.now())
}

export async function evidence() {
  const now = Date.now()
  for (const [id, until] of visible) if (until <= now) visible.delete(id)
  db.prepare('DELETE FROM evidence WHERE expiresAt <= ?').run(now)
  // A newly opened historical thread takes priority over the recent feed. Recheck just before expiry.
  const calls = db.prepare(`
    WITH recent AS (SELECT anchorEventId AS id FROM calls WHERE anchorEventId IS NOT NULL
      GROUP BY anchorEventId ORDER BY max(eventTime) DESC LIMIT 60)
    SELECT c.eventId, c.messageId, c.traderId, c.positionId,
      c.eventId IN (SELECT value FROM json_each(?)) AS visible
    FROM calls c LEFT JOIN evidence e ON e.eventId=c.eventId
    WHERE c.messageId IS NOT NULL AND c.threadIds!='[]' AND (e.expiresAt IS NULL OR e.expiresAt < ?)
      AND NOT EXISTS (SELECT 1 FROM removed WHERE kind='messages' AND id=c.messageId)
      AND (visible OR EXISTS (SELECT 1 FROM json_each(c.threadIds) WHERE value IN recent))
    ORDER BY visible DESC, c.eventTime DESC LIMIT 200`).all(JSON.stringify([...visible.keys()]), now + 60_000) as Opening[]
  const ids = [...new Set(calls.map(c => c.messageId))]
  if (!ids.length) return { save() {}, appliedTimeRange: undefined }
  const page = await read<Message>('/messages', { ids: ids.join(',') }, true)
  if (page.hasMore) throw new Error('Incomplete message batch')
  const messages = new Map(page.rows.map(({ id, traderId, source }) => {
    const { writtenAt, url } = source.preview
    return [id, { traderId, platform: source.platform, identity: { handle: source.identity.handle }, writtenAt, url }]
  }))
  return {
    appliedTimeRange: page.appliedTimeRange,
    save() {
      const checked = Date.now()
      for (const call of calls) {
        const m = messages.get(call.messageId)
        const match = m?.traderId === call.traderId ? m : undefined
        save(call, checked, match, match)
      }
    },
  }
}
