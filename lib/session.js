import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const cookieName = 'pagou_session'
const hash = value => createHash('sha256').update(value).digest()
const equal = (a, b) => timingSafeEqual(hash(a), hash(b))
const sign = (value, password) => createHmac('sha256', password)
  .update('pagou-dashboard/session/v1:' + value).digest('base64url')
const now = () => Math.floor(Date.now() / 1000)

export function validPassword(header, password) {
  const input = typeof header === 'string' && header.startsWith('Basic ')
    ? Buffer.from(header.slice(6), 'base64').toString()
    : ''
  return equal(input, 'pagou:' + password)
}

export function validSession(headers, password) {
  const entry = (headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))
  const value = entry?.slice(cookieName.length + 1) || ''
  if (!/^\d{10}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]{43}$/.test(value)) return false
  const [expires, nonce, signature] = value.split('.')
  return Number(expires) > now() && equal(signature, sign(expires + '.' + nonce, password))
}

function cookie(value, maxAge) {
  const secure = process.env.VERCEL || process.env.NODE_ENV === 'production'
  return [
    cookieName + '=' + value,
    'Path=/api',
    'HttpOnly',
    'SameSite=Strict',
    ...(secure ? ['Secure'] : []),
    ...(maxAge === undefined ? [] : ['Max-Age=' + maxAge])
  ].join('; ')
}

export function createSession(password, remember) {
  const lifetime = remember ? 30 * 86400 : 12 * 3600
  const value = (now() + lifetime) + '.' + randomBytes(16).toString('base64url')
  return cookie(value + '.' + sign(value, password), remember ? lifetime : undefined)
}

export const clearSession = () => cookie('', 0)
