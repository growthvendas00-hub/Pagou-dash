const el = id => document.getElementById(id)
const number = new Intl.NumberFormat('pt-BR')
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 })
const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
const format = (value, formatter = number) => value == null ? '—' : formatter.format(value)
const ratio = (a, b, formatter) => format(b ? a / b : null, formatter)
const dateLabel = value => value.slice(8, 10) + '/' + value.slice(5, 7)
let auth = ''
let report
let controller

function make(tag, value, className) {
  const node = document.createElement(tag)
  node.textContent = value
  if (className) node.className = className
  return node
}

function preset() {
  const days = Number(el('preset').value)
  if (!days) return
  const today = iso.format(new Date())
  const start = new Date(Date.parse(today) - (days - 1) * 86400000)
  el('since').value = start.toISOString().slice(0, 10)
  el('until').value = today
  el('since').max = today
  el('until').max = today
}

function renderStats() {
  const t = report.total
  const metrics = [
    ['Investimento', format(t.spend, money), 'Gasto no período'],
    ['Leads de formulário', format(t.leads), 'Formulário instantâneo'],
    ['Custo por lead', ratio(report.leadSpend, report.leadCount, money), 'Campanhas com objetivo de leads'],
    ['Cadastros completos', format(t.complete), 'Evento do site'],
    ['Alcance', format(t.reach), 'Pessoas alcançadas'],
    ['Impressões', format(t.impressions), format(t.clicks) + ' cliques no link'],
    ['Orçamento diário', format(report.dailyBudget, money), 'Configurado agora em campanhas ativas'],
    ['Campanhas ativas', format(report.active), 'Situação atual']
  ]
  el('stats').replaceChildren(...metrics.map(([label, value, hint], i) => {
    const tile = make('article', '', i < 3 ? 'stat emphasis' : 'stat')
    tile.append(make('span', label), make('strong', value), make('small', hint))
    return tile
  }))
}

function renderChart() {
  const key = el('metric').value
  const max = Math.max(1, ...report.timeline.map(row => row[key]))
  el('chart').replaceChildren()
  if (!report.timeline.length) {
    el('chart').append(make('p', 'Sem entrega neste período.'))
    return
  }
  for (const row of report.timeline) {
    const column = make('div', '', 'day')
    const track = make('div', '', 'track')
    const bar = make('div', '', 'fill')
    const value = format(row[key], key === 'spend' ? money : number)
    bar.style.height = Math.max(1, row[key] / max * 100) + '%'
    column.title = dateLabel(row.date) + ' · ' + value
    column.setAttribute('aria-label', column.title)
    track.append(bar)
    column.append(track, make('small', dateLabel(row.date)))
    el('chart').append(column)
  }
}

function renderRows() {
  const query = el('search').value.trim().toLowerCase()
  const status = el('status').value
  const rows = report.rows.filter(row => {
    const matches = !status || row.status === status || (status === 'PAUSED' && row.status.endsWith('_PAUSED'))
    return matches && [row.name, row.campaign, row.id].join(' ').toLowerCase().includes(query)
  }).sort((a, b) => b.spend - a.spend)
  const labels = { ACTIVE: 'Ativo', PAUSED: 'Pausado', ADSET_PAUSED: 'Pausado no conjunto', CAMPAIGN_PAUSED: 'Pausado na campanha', IN_PROCESS: 'Preparando', PENDING_REVIEW: 'Em análise', WITH_ISSUES: 'Com problemas' }
  el('rows').replaceChildren(...rows.map(row => {
    const tr = make('tr', '')
    const name = make('th', row.name || row.id)
    name.scope = 'row'
    name.append(make('small', row.campaign ? row.campaign + ' · ' + row.id : row.id))
    const state = make('td', '')
    state.append(make('span', labels[row.status] || row.status || '—', row.status === 'ACTIVE' ? 'state active' : 'state'))
    const cells = [
      format(row.spend, money), format(row.reach), format(row.impressions), format(row.clicks),
      ratio(row.spend, row.clicks, money), ratio(row.clicks, row.impressions, pct),
      format(row.leads), ratio(row.spend, row.leads, money), format(row.complete)
    ]
    tr.append(name, state, ...cells.map(value => make('td', value)))
    return tr
  }))
  if (!rows.length) {
    const tr = make('tr', '')
    const td = make('td', 'Nenhum resultado encontrado.')
    td.colSpan = 11
    tr.append(td)
    el('rows').append(tr)
  }
}

async function load() {
  controller?.abort()
  const request = new AbortController()
  controller = request
  el('notice').textContent = 'Consultando a Meta…'
  const query = new URLSearchParams({ since: el('since').value, until: el('until').value, level: el('level').value })
  try {
    const response = await fetch('/api/metrics?' + query, { headers: { Authorization: auth }, signal: request.signal })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error)
    report = result
    el('login').hidden = true
    el('dashboard').hidden = false
    el('logout').hidden = false
    el('updated').textContent = 'Atualizado em ' + new Date(result.updated).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    renderStats()
    renderChart()
    renderRows()
    el('notice').textContent = ''
  } catch (error) {
    if (error.name !== 'AbortError') el('notice').textContent = error.message || 'Falha ao consultar a dashboard.'
  }
}

el('login-form').addEventListener('submit', event => {
  event.preventDefault()
  const bytes = new TextEncoder().encode('pagou:' + el('password').value)
  auth = 'Basic ' + btoa(String.fromCharCode(...bytes))
  el('password').value = ''
  load()
})
el('logout').addEventListener('click', () => location.reload())
el('filters').addEventListener('submit', event => { event.preventDefault(); load() })
el('preset').addEventListener('change', () => { preset(); if (el('preset').value !== 'custom') load() })
for (const date of ['since', 'until']) el(date).addEventListener('change', () => { el('preset').value = 'custom' })
el('level').addEventListener('change', load)
el('metric').addEventListener('change', renderChart)
el('search').addEventListener('input', renderRows)
el('status').addEventListener('change', renderRows)
preset()
