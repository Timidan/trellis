import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, existsSync } from 'node:fs'

// Dev only: SAMPLES=1 serves ideation/api-samples so the web can be built while the server is busy.
const samples = (): import('vite').Plugin => ({
  name: 'samples',
  configureServer(server) {
    if (!process.env.SAMPLES) return
    server.middlewares.use((req, res, next) => {
      const path = (req.url ?? '').split('?')[0]
      const file = path === '/api/live' ? 'live' : path.startsWith('/api/threads/') ? 'thread'
        : path === '/api/traders' ? 'traders' : path.startsWith('/api/traders/') ? 'trader'
        : path === '/api/set' ? 'set' : path === '/api/pairs' ? 'pairs' : path === '/api/status' ? 'status' : null
      const full = file && new URL(`../ideation/api-samples/${file}.json`, import.meta.url)
      if (!full || !existsSync(full)) return next()
      res.setHeader('content-type', 'application/json')
      res.end(readFileSync(full))
    })
  },
})

export default defineConfig({
  plugins: [react(), samples()],
  server: { proxy: process.env.SAMPLES ? {} : { '/api': 'http://127.0.0.1:3000', '/og': 'http://127.0.0.1:3000' } },
})
