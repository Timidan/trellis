import { serve } from '@hono/node-server'
import { app } from './api.js'
import { schedule } from './sync.js'

serve({ fetch: app.fetch, hostname: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) }, ({ port }) => {
  console.log(`Trellis listening on port ${port}`)
  void schedule()
})
