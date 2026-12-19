import net from 'node:net'
import { getConnInfo } from '@hono/node-server/conninfo'
import type { Context } from 'hono'

// HTTPS_ONLY=true is for a catalog that can be reached from the internet, through a proxy that does the
// HTTPS: plain HTTP is refused, and the proxy is asked who the visitor is.
export const httpsOnlySetting = parseSwitch(process.env.HTTPS_ONLY)
export const httpsOnly = httpsOnlySetting !== false

// null for anything that is neither on nor off, so a typo can't quietly leave the protection off.
export function parseSwitch(value = ''): boolean | null {
  if (/^(1|true|yes|on)$/i.test(value.trim())) return true
  return /^(0|false|no|off)?$/i.test(value.trim()) ? false : null
}

// Behind a proxy the app itself sees plain HTTP; the proxy's header says what the browser used. Two
// proxies in a row make it a list, the browser's side first.
export const isHttps = (c: Context) =>
  new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto')?.split(',')[0].trim() === 'https'

export type Trusted = { check: (address: string) => boolean }

// Whose X-Forwarded-For to believe: the addresses in PROXY_ADDRESS. Or, with the port open to this
// computer only (BIND), any nearby address: it's the proxy, though Docker shows an address of its own.
// null when the setup says neither, as then anyone on the network could pass for the proxy.
export function trustedProxies(addresses: string, bind: string): Trusted | null {
  const local = /^(127\.|localhost$|\[?::1\]?$)/.test(bind.trim())
  const named = addresses.split(',').map((a) => a.trim()).filter(Boolean)
  if (!named.length && !local) return null
  const list = new net.BlockList()
  const nearby = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '100.64.0.0/10', '::1', 'fc00::/7', 'fe80::/10']
  for (const item of named.length ? named : nearby) {
    const [address, bits] = item.split('/')
    const family = net.isIPv6(address) ? 'ipv6' : 'ipv4'
    const most = family === 'ipv6' ? 128 : 32
    const size = bits === undefined ? most : /^\d+$/.test(bits) ? Number(bits) : NaN
    if (!net.isIP(address) || !(size <= most)) return null
    list.addSubnet(address, size, family)
  }
  return { check: (address) => net.isIP(address) > 0 && list.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4') }
}
export const proxies = trustedProxies(process.env.PROXY_ADDRESS ?? '', process.env.BIND ?? '')

const plain = (address: string) => address.trim().replace(/^::ffff:(?=\d+\.)/i, '')

// The visitor's address. A visitor can send X-Forwarded-For too, so only its last address counts, the
// one our own proxy added, and only when the connection comes from that proxy.
export function clientAddress(c: Context): string {
  let address: string | undefined
  try {
    address = getConnInfo(c).remote.address
  } catch {
    // No connection: a request made by a test.
  }
  if (!address) return 'unknown'
  address = plain(address)
  const forwarded = plain(c.req.header('x-forwarded-for')?.split(',').at(-1) ?? '')
  if (httpsOnly && net.isIP(forwarded) && proxies?.check(address)) return forwarded
  return address
}

// Who to count failed logins for. One IPv6 customer can have a whole /48 network to pick addresses from.
export function addressGroup(address: string): string {
  if (!net.isIPv6(address)) return address
  const [head, tail] = address.split('%')[0].split('::')
  const groups = head ? head.split(':') : []
  if (tail !== undefined) {
    const last = tail ? tail.split(':') : []
    groups.push(...Array<string>(Math.max(0, 8 - groups.length - last.length)).fill('0'), ...last)
  }
  return groups.slice(0, 3).map((g) => parseInt(g, 16).toString(16)).join(':')
}

// One line per event in the container's log, for a person or a tool such as fail2ban. Details are
// quoted, so a name can't forge a line.
export function logSecurity(c: Context, event: string, details: Record<string, string | number> = {}) {
  const more = Object.entries(details).map(([key, value]) => ` ${key}=${JSON.stringify(value)}`)
  console.log(`${new Date().toISOString()} security: ${event} ip=${clientAddress(c)}${more.join('')}`)
}
