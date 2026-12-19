import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Context, MiddlewareHandler } from 'hono'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import { dataDir } from './db.js'
import { addressGroup, clientAddress, httpsOnly, httpsOnlySetting, isHttps, logSecurity, proxies } from './security.js'

// A single user, configured with env vars. With neither set (local development only), the
// app runs without a login.
const username = process.env.APP_USERNAME ?? ''
const password = process.env.APP_PASSWORD ?? ''
export const authEnabled = Boolean(username && password)

const MIN_PASSWORD = 16

type Config = { username: string; password: string; secret: string; production: boolean; httpsOnly: boolean | null; proxyKnown: boolean }

// What is wrong with the setup. On the internet the password is all there is between a stranger and the
// catalog, so there a weak one stops the server; at home it's a warning.
export function configProblems(config: Config): { fatal: string[]; warnings: string[] } {
  const fatal: string[] = []
  const warnings: string[] = []
  if (config.httpsOnly === null) return { fatal: ['HTTPS_ONLY must be true or false.'], warnings }
  if (config.httpsOnly && !config.proxyKnown) {
    fatal.push('HTTPS_ONLY needs to know the proxy: set BIND=127.0.0.1 if it runs on this computer, or else PROXY_ADDRESS to its IP address.')
  }
  if (Boolean(config.username) !== Boolean(config.password)) {
    fatal.push('Set both APP_USERNAME and APP_PASSWORD, or neither.')
  } else if (!config.password) {
    const why = config.httpsOnly ? 'with HTTPS_ONLY' : config.production ? 'in production' : ''
    if (why) fatal.push(`APP_USERNAME and APP_PASSWORD must be set ${why}.`)
    else warnings.push('APP_USERNAME and APP_PASSWORD are not set: login is disabled.')
  } else {
    const weak = config.httpsOnly ? fatal : warnings
    if (config.password.length < MIN_PASSWORD) {
      weak.push(`APP_PASSWORD is shorter than ${MIN_PASSWORD} characters: too weak for a catalog on the internet.`)
    }
    if (!config.secret) weak.push('SESSION_SECRET is not set: logins will not survive a restart.')
  }
  return { fatal, warnings }
}

// Called at startup.
export function checkAuthConfig() {
  const { fatal, warnings } = configProblems({
    username,
    password,
    secret: process.env.SESSION_SECRET ?? '',
    production: process.env.NODE_ENV === 'production',
    httpsOnly: httpsOnlySetting,
    proxyKnown: proxies !== null,
  })
  for (const warning of warnings) console.warn(warning)
  if (fatal.length) throw new Error(fatal.join('\n'))
}

// The signing key includes the credentials, so changing the username or password signs out
// every existing session.
const signingKey = `${process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex')}:${username}:${password}`

// Browsers accept a __Host- cookie only over HTTPS and from this exact host.
const COOKIE = httpsOnly ? '__Host-session' : 'whereisit_session'
const SESSION_DAYS = 30

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest()
const sameText = (a: string, b: string) => crypto.timingSafeEqual(sha256(a), sha256(b))

// Sessions that were signed out before they ran out, with the time they would have: a copy of the cookie
// must not work either. In a file of its own, so it's in no backup and an import doesn't undo it.
const SIGNED_OUT = path.join(dataDir, 'signed-out.json')
const signedOut = new Map<string, number>(readSignedOut())

function readSignedOut(): [string, number][] {
  try {
    return Object.entries(JSON.parse(fs.readFileSync(SIGNED_OUT, 'utf8')) as Record<string, number>)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error("Couldn't read the signed-out sessions:", e)
    return []
  }
}

function signOut({ id, expires }: Session) {
  for (const [old, until] of signedOut) if (until <= Date.now()) signedOut.delete(old)
  signedOut.set(id, expires)
  try {
    fs.writeFileSync(`${SIGNED_OUT}.new`, JSON.stringify(Object.fromEntries(signedOut)))
    fs.renameSync(`${SIGNED_OUT}.new`, SIGNED_OUT)
  } catch (e) {
    console.error("Couldn't save the signed-out session; it stays signed out until a restart:", e)
  }
}

type Session = { id: string; expires: number }

// The cookie holds "<session id>.<when it runs out>", signed.
async function getSession(c: Context): Promise<Session | null> {
  const value = await getSignedCookie(c, signingKey, COOKIE)
  const [id, end] = typeof value === 'string' ? value.split('.') : []
  const expires = Number(end)
  return id && expires > Date.now() && !signedOut.has(id) ? { id, expires } : null
}

const isSignedIn = async (c: Context) => !authEnabled || !!(await getSession(c))

// Slows down password guessing: every failure waits a second, and after too many from one address in
// a window, its logins are refused until the window has passed. Per address, so a stranger can't
// lock out everyone else.
const FAILURE_WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES = 10
const failures = new Map<string, number[]>()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function recentFailures(who: string, now: number) {
  for (const [key, times] of failures) if (now - times.at(-1)! >= FAILURE_WINDOW_MS) failures.delete(key)
  return (failures.get(who) ?? []).filter((t) => now - t < FAILURE_WINDOW_MS)
}

export const requireAuth: MiddlewareHandler = async (c, next) => {
  if (await isSignedIn(c)) return next()
  return c.json({ error: 'Not signed in' }, 401)
}

export const authRoutes = new Hono()
  .get('/session', async (c) => {
    const signedIn = await isSignedIn(c)
    // The username is only shown to someone who is already signed in.
    return c.json({
      auth_enabled: authEnabled,
      signed_in: signedIn,
      username: authEnabled && signedIn ? username : null,
    })
  })
  .post('/login', bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ error: 'Too much for a login' }, 413) }), async (c) => {
    if (!authEnabled) return c.json({ ok: true })
    const json = (await c.req.json().catch(() => null)) as { username?: unknown; password?: unknown } | null
    const body = json ?? {}
    // Nothing may wait between this check and counting the failure, or many tries at once get past it.
    const now = Date.now()
    const who = addressGroup(clientAddress(c))
    const failed = recentFailures(who, now)
    if (failed.length >= MAX_FAILURES) {
      return c.json({ error: 'Too many failed attempts. Try again in a few minutes.' }, 429)
    }
    const ok =
      typeof body.username === 'string' &&
      typeof body.password === 'string' &&
      // Evaluate both so a wrong username takes as long as a wrong password.
      [sameText(body.username, username), sameText(body.password, password)].every(Boolean)
    if (!ok) {
      failures.set(who, [...failed, now])
      logSecurity(c, failed.length + 1 === MAX_FAILURES ? 'login failed, address locked out' : 'login failed')
      await sleep(1000)
      return c.json({ error: 'Wrong username or password' }, 401)
    }

    failures.delete(who)
    logSecurity(c, 'login')
    const maxAge = SESSION_DAYS * 24 * 60 * 60
    await setSignedCookie(c, COOKIE, `${crypto.randomUUID()}.${now + maxAge * 1000}`, signingKey, {
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
      secure: httpsOnly || isHttps(c),
      maxAge,
    })
    return c.json({ ok: true })
  })
  .post('/logout', async (c) => {
    const session = authEnabled ? await getSession(c) : null
    if (session) {
      signOut(session)
      logSecurity(c, 'logout')
    }
    deleteCookie(c, COOKIE, { path: '/', secure: httpsOnly || isHttps(c) })
    return c.json({ ok: true })
  })
