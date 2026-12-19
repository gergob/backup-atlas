import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { api } from './app.js'
import { httpsOnly, isHttps } from './security.js'

// The page's own inline scripts (the theme, before the first paint), as the browser wants them listed.
function inlineScripts(webDir: string): string[] {
  const html = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8')
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`,
  )
}

// Everything the server answers: the API, and in production the built web app.
export function site(webDir?: string) {
  const app = new Hono()
  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", ...(webDir ? inlineScripts(webDir) : [])],
        styleSrc: ["'self'", "'unsafe-inline'"], // dialogs add a <style> of their own
        imgSrc: ["'self'", 'blob:', 'data:'],
        mediaSrc: ["'self'", 'blob:'], // a scan reads videos and music it can't parse with a <video> or <audio>
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
      xFrameOptions: 'DENY',
      strictTransportSecurity: httpsOnly ? 'max-age=31536000' : false,
      // Browsers ignore these two over plain HTTP, and complain in the console.
      crossOriginOpenerPolicy: httpsOnly,
      originAgentCluster: httpsOnly,
    }),
  )
  // The health check comes from inside the container, without the proxy.
  app.use('*', async (c, next) => {
    if (httpsOnly && !isHttps(c) && c.req.path !== '/api/health') {
      return c.text('Backup Atlas is set to HTTPS only (HTTPS_ONLY). Open it at its https:// address.', 403)
    }
    return next()
  })
  app.route('/api', api)
  if (webDir) {
    app.use('/*', serveStatic({ root: webDir }))
    app.get('*', serveStatic({ root: webDir, path: 'index.html' }))
  }
  return app
}
