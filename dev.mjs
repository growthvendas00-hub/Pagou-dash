import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import metrics from './api/metrics.js'
import session from './api/session.js'

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/pagou.png', ['pagou.png', 'image/png']]
])

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (path === '/api/metrics') return metrics(req, res)
  if (path === '/api/session') return session(req, res)
  const file = files.get(path)
  if (!file) { res.writeHead(404).end(); return }
  try {
    const content = await readFile(new URL('./public/' + file[0], import.meta.url))
    res.writeHead(200, { 'Content-Type': file[1] }).end(content)
  } catch {
    res.writeHead(404).end()
  }
}).listen(process.env.PORT || 3000, '127.0.0.1')
