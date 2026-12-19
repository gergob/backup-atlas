import { serve } from '@hono/node-server'
import { checkAuthConfig } from './auth.js'
import { migrate } from './db.js'
import { site } from './site.js'

try {
  checkAuthConfig()
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
migrate()

const port = Number(process.env.PORT ?? 3000)
// LISTEN_ADDRESS=127.0.0.1: only this computer can reach it (not for the container, see BIND for that).
serve({ fetch: site(process.env.WEB_DIR).fetch, port, hostname: process.env.LISTEN_ADDRESS || undefined }, () => {
  console.log(`Listening on http://localhost:${port}`)
})
