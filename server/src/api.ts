import { existsSync } from 'node:fs'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { getState } from './db.js'
import { status } from './sync.js'
import { card, indexPage, png, sharePage } from './share.js'
import { idOf, live, page, pairs, pickedSet, pod, ReadError, setIds, thread, trader, traders } from './views.js'

export const app = new Hono()

for (const path of ['/api/*', '/t/*', '/s/*', '/og/*']) app.use(path, async (c, next) => {
  c.header('Cache-Control', 'no-store')
  if (!getState('chronologyAsOf') && c.req.path !== '/api/status') {
    throw new ReadError(503, 'NOT_READY', 'Waiting for the first sync.')
  }
  await next()
})

function reply(c: Context, data: unknown, stale = status().stale) {
  const from = getState<number>('historyFrom')
  const asOf = getState<number>('chronologyAsOf')
  return c.json({ from, asOf, stale, data }, asOf ? 200 : 503)
}

app.get('/api/status', c => {
  const state = status()
  return reply(c, state, state.stale)
})
app.get('/api/live', c => reply(c, live(page(c.req.query()))))
app.get('/api/pairs', c => reply(c, pairs()))
app.get('/api/threads/:id', c => reply(c, thread(idOf(c.req.param('id')))))
app.get('/api/traders', c => reply(c, traders()))
app.get('/api/traders/:id', c => reply(c, trader(idOf(c.req.param('id')), page(c.req.query()))))
app.get('/api/set', c => reply(c, pickedSet(setIds(c.req.query('traderIds') ?? ''))))
app.get('/api/pod', c => reply(c, pod(setIds(c.req.query('traderIds') ?? ''))))

function share(c: Context, kind: string, input: string) {
  try {
    return c.html(sharePage(card(kind, input)))
  } catch (e) {
    if (e instanceof ReadError && e.status !== 503) return c.html(indexPage(), e.status)
    throw e
  }
}

app.get('/t/:id', c => share(c, 't', c.req.param('id')))
app.get('/s/:ids', c => share(c, 's', c.req.param('ids')))
app.get('/og/:kind/:file', c => {
  const { kind, file } = c.req.param()
  if (!file.endsWith('.png')) return c.notFound()
  return c.body(new Uint8Array(png(card(kind, file.slice(0, -4)))), 200, { 'Content-Type': 'image/png' })
})
app.all('/api/*', c => c.notFound())
app.onError((e, c) => {
  if (e instanceof ReadError) return c.json({ error: e.code, message: e.message }, e.status)
  return c.json({ error: 'INTERNAL_ERROR', message: 'Internal server error.' }, 500)
})
if (existsSync('web/dist')) {
  app.use('*', serveStatic({ root: 'web/dist' }))
  app.get('*', serveStatic({ path: 'web/dist/index.html' }))
}
app.notFound(c => c.json({ error: 'NOT_FOUND', message: 'Page not found.' }, 404))
