import { existsSync } from 'node:fs'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { db, listCalls, listFeed, listTraders } from './db.js'
import { status } from './sync.js'

export const app = new Hono()

app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'public, max-age=60')
  await next()
})

function positive(input: string) {
  return /^\d+$/.test(input) && Number.isSafeInteger(Number(input)) && Number(input) > 0
}

app.get('/api/status', c => c.json(status()))
app.get('/api/traders', c => c.json(listTraders()))
app.get('/api/assets', c => c.json(db.prepare('SELECT * FROM assets ORDER BY id').all()))

app.get('/api/traders/:id/calls', c => {
  const id = c.req.param('id')
  const limit = c.req.query('limit')
  if (!positive(id) || (limit !== undefined && !positive(limit))) {
    return c.json({ error: 'Expected a positive trader ID and limit' }, 400)
  }
  return c.json(listCalls([Number(id)], 0, Number(limit ?? -1), false))
})

app.get('/api/calls', c => {
  const ids = c.req.query('traderIds')?.split(',')
  const from = c.req.query('since') ?? '0'
  const since = /^\d+$/.test(from) ? Number(from) : Date.parse(from)
  if (!ids?.every(positive) || !Number.isSafeInteger(since)) {
    return c.json({ error: 'Expected comma-separated trader IDs and an ISO or millisecond timestamp' }, 400)
  }
  return c.json(listCalls(ids.map(Number), since, -1, true))
})

app.get('/api/feed', c => {
  const limit = c.req.query('limit') ?? '100'
  if (!positive(limit)) return c.json({ error: 'Expected a positive limit' }, 400)
  return c.json(listFeed(Number(limit)))
})

app.all('/api/*', c => c.json({ error: 'Not found' }, 404))
app.onError((_e, c) => c.json({ error: 'Internal server error' }, 500))
if (existsSync('web/dist')) {
  app.use('*', serveStatic({ root: 'web/dist' }))
  app.get('*', serveStatic({ path: 'web/dist/index.html' }))
}
app.notFound(c => c.json({ error: 'Not found' }, 404))
