// Dev only: when VITE_SUPABASE_URL is empty, `npm run dev` answers the few
// Supabase REST calls the app makes from an in-process PGlite database loaded
// with the same migrations and seed.sql. Not used in builds or on Supabase.
import type { Plugin } from 'vite'
import { freshDb } from '../tests/db.ts'

const RPC = new Set(['match_routes', 'explain_routes'])

export function localDb(): Plugin {
  let dbPromise: ReturnType<typeof freshDb> | undefined
  return {
    name: 'zajedno-local-db',
    apply: 'serve',
    configureServer(server) {
      // Start loading now; PGlite + PostGIS takes a few seconds.
      dbPromise = freshDb()
      server.middlewares.use('/local-db/rest/v1', async (req, res) => {
        dbPromise ??= freshDb()
        const db = await dbPromise
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(body))
        }
        try {
          const url = new URL(req.url ?? '/', 'http://x')
          if (req.method === 'GET' && url.pathname === '/addresses') {
            const { rows } = await db.query('select key, name from addresses')
            return send(200, rows)
          }
          const fn = url.pathname.match(/^\/rpc\/(\w+)$/)?.[1]
          if (req.method === 'POST' && fn && RPC.has(fn)) {
            let raw = ''
            for await (const chunk of req) raw += chunk
            const a = JSON.parse(raw || '{}')
            const { rows } = await db.query(`select * from ${fn}($1, $2, $3, $4, $5)`, [
              a.from_key, a.to_key, a.day, a.time_min, a.relaxed ?? false,
            ])
            return send(200, rows)
          }
          send(404, { message: 'not emulated locally' })
        } catch (e) {
          send(500, { message: String(e) })
        }
      })
    },
  }
}
