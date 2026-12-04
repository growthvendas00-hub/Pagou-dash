import { clearSession, createSession, validPassword, validSession } from '../lib/session.js'

export default function session(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  const send = (status, error) => {
    res.statusCode = status
    res.end(JSON.stringify(error ? { error } : { ok: true }))
  }
  const { DASHBOARD_PASSWORD: password } = process.env
  const { host, origin } = req.headers
  if (req.method === 'GET') {
    return password && password.length >= 16 && validSession(req.headers, password)
      ? send(200) : send(401, 'Entre para acessar o painel.')
  }
  if (req.method !== 'POST' && req.method !== 'DELETE') return send(405, 'Método indisponível.')
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host || '')
  if (origin !== 'https://' + host && !(local && origin === 'http://' + host)) {
    return send(403, 'Origem indisponível.')
  }
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', clearSession())
    return send(200)
  }
  if (!password || password.length < 16) return send(503, 'Configure a senha de acesso na Vercel.')
  if (!validPassword(req.headers.authorization, password)) return send(401, 'Senha inválida.')
  const remember = new URL(req.url, 'http://localhost').searchParams.get('remember') === '1'
  res.setHeader('Set-Cookie', createSession(password, remember))
  return send(200)
}
