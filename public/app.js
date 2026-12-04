const el = id => document.getElementById(id)
const number = new Intl.NumberFormat('pt-BR')
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 })
const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
const format = (value, formatter = number) => value == null ? '—' : formatter.format(value)
const ratio = (a, b, formatter) => format(b ? a / b : null, formatter)
const dateLabel = value => value.slice(8, 10) + '/' + value.slice(5, 7)
let report
let controller
let tableRows = []
let selection = { level: 'campaign' }
let page = 0
const pageSize = 15
const views = new Map()
const levelNames = { campaign: 'Campanha', adset: 'Conjunto', ad: 'Anúncio' }
const labels = { ACTIVE: 'Ativo', PAUSED: 'Pausado', ADSET_PAUSED: 'Pausado no conjunto', CAMPAIGN_PAUSED: 'Pausado na campanha', IN_PROCESS: 'Preparando', PENDING_REVIEW: 'Em análise', WITH_ISSUES: 'Com problemas', DISAPPROVED: 'Reprovado', ARCHIVED: 'Arquivado' }

function make(tag, value, className) {
  const node = document.createElement(tag)
  node.textContent = value
  if (className) node.className = className
  return node
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const use = document.createElementNS(ns, 'use')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', '#i-' + name)
  svg.append(use)
  return svg
}

function preset() {
  const days = Number(el('preset').value)
  if (!days) return
  const local = Object.fromEntries(iso.formatToParts(new Date()).map(part => [part.type, part.value]))
  const today = [local.year, local.month, local.day].join('-')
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
  el('overview').replaceChildren(...metrics.map(([label, value, hint], i) => {
    const tile = make('article', '', i < 3 ? 'stat emphasis' : 'stat')
    tile.append(make('span', label), make('strong', value), make('small', hint))
    return tile
  }))
}

function renderChart() {
  const key = el('metric').value
  const max = Math.max(1, ...report.timeline.map(row => row[key]))
  el('chart').replaceChildren()
  el('chart-value').textContent = report.timeline.length ? 'Toque ou selecione um dia para ver o valor.' : ''
  if (!report.timeline.length) {
    el('chart').append(make('p', 'Sem entrega neste período.'))
    return
  }
  for (const row of report.timeline) {
    const column = make('button', '', 'day')
    column.type = 'button'
    const track = make('span', '', 'track')
    const bar = make('span', '', 'fill')
    const value = format(row[key], key === 'spend' ? money : number)
    bar.style.height = Math.max(1, row[key] / max * 100) + '%'
    column.title = dateLabel(row.date) + ' · ' + value
    column.setAttribute('aria-label', column.title)
    column.addEventListener('click', () => {
      el('chart').querySelector('.selected')?.classList.remove('selected')
      column.classList.add('selected')
      el('chart-value').textContent = column.title
    })
    track.append(bar)
    column.append(track, make('small', dateLabel(row.date)))
    el('chart').append(column)
  }
}

function renderRows() {
  const query = el('search').value.trim().toLowerCase()
  const status = el('status').value
  const rows = tableRows.filter(row => {
    const matches = !status || row.status === status || (status === 'PAUSED' && row.status.endsWith('_PAUSED'))
    return matches && [row.name, row.campaign, row.id].join(' ').toLowerCase().includes(query)
  })
  const sort = el('sort').value
  const cpl = row => row.leads ? row.spend / row.leads : Infinity
  rows.sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name, 'pt-BR')
    if (sort === 'cpl') return cpl(a) - cpl(b) || b.spend - a.spend
    return (b[sort] ?? -1) - (a[sort] ?? -1)
  })
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  page = Math.min(page, pages - 1)
  el('row-count').textContent = rows.length + (rows.length === 1 ? ' item' : ' itens')
  el('page-index').textContent = (page + 1) + ' de ' + pages
  el('prev').disabled = page === 0
  el('next').disabled = page >= pages - 1
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize)
  el('mobile-rows').replaceChildren(...visible.map(row => {
    const item = make('li', '')
    const open = make('button', '', 'mobile-row')
    open.type = 'button'
    open.addEventListener('click', () => showDetails(row))
    const heading = make('span', '', 'mobile-row-heading')
    heading.append(make('strong', row.name || row.id), icon('chevron'))
    const identity = make('span', '', 'mobile-identity')
    identity.append(make('span', labels[row.status] || row.status || 'Status indisponível', row.status === 'ACTIVE' ? 'state active' : 'state'))
    if (row.adset || row.campaign) identity.append(make('span', row.adset || row.campaign, 'mobile-parent'))
    const values = make('span', '', 'mobile-values')
    for (const [label, value] of [
      ['Gasto', format(row.spend, money)], ['Leads', format(row.leads)], ['CPL', ratio(row.spend, row.leads, money)]
    ]) {
      const metric = make('span', '')
      metric.append(make('small', label), make('strong', value))
      values.append(metric)
    }
    open.append(heading, identity, values)
    item.append(open)
    return item
  }))
  el('rows').replaceChildren(...visible.map(row => {
    const tr = make('tr', '')
    const name = make('th', '')
    name.scope = 'row'
    const open = make('button', row.name || row.id, 'row-link')
    open.type = 'button'
    open.addEventListener('click', () => showDetails(row))
    name.append(open, make('small', [row.campaign, row.adset, row.id].filter(Boolean).join(' · ')))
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
    el('mobile-rows').append(make('li', 'Nenhum resultado encontrado.', 'mobile-empty'))
    const tr = make('tr', '')
    const td = make('td', 'Nenhum resultado encontrado.')
    td.colSpan = 11
    tr.append(td)
    el('rows').append(tr)
  }
}

function showDetails(row) {
  const level = selection.level
  el('detail-type').textContent = levelNames[level]
  el('detail-title').textContent = row.name || row.id
  el('detail-context').textContent = [row.campaign, row.adset].filter(Boolean).join(' / ')
  const details = [
    ['Identificador', row.id],
    ['Status atual', labels[row.status] || row.status || '—'],
    ['Orçamento diário próprio', format(row.dailyBudget, money)],
    ['Investimento', format(row.spend, money)],
    ['Alcance', format(row.reach)],
    ['Impressões', format(row.impressions)],
    ['Cliques no link', format(row.clicks)],
    ['Leads de formulário', format(row.leads)],
    ['Custo por lead', ratio(row.spend, row.leads, money)],
    ['Cadastros completos', format(row.complete)]
  ]
  el('detail-stats').replaceChildren(...details.map(([key, value]) => {
    const group = make('div', '')
    group.append(make('dt', key), make('dd', value))
    return group
  }))
  const drill = el('drill')
  drill.hidden = level === 'ad'
  drill.textContent = level === 'campaign' ? 'Ver conjuntos da campanha' : 'Ver anúncios do conjunto'
  drill.onclick = () => {
    el('detail').close()
    if (level === 'campaign') return navigate({ level: 'adset', campaign: row })
    navigate({
      level: 'ad',
      campaign: selection.campaign || { id: row.campaignId, name: row.campaign },
      adset: row
    })
  }
  el('detail').showModal()
}

function renderNavigation() {
  for (const button of el('levels').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.level === selection.level))
  }
  const crumbs = el('breadcrumbs')
  const root = make('button', 'Todas as campanhas', 'crumb')
  root.type = 'button'
  root.onclick = () => navigate({ level: 'campaign' })
  crumbs.replaceChildren(root)
  if (selection.campaign) {
    const campaign = make('button', selection.campaign.name || selection.campaign.id, 'crumb')
    campaign.type = 'button'
    campaign.onclick = () => navigate({ level: 'adset', campaign: selection.campaign })
    crumbs.append(make('span', '›'), campaign)
  }
  if (selection.adset) crumbs.append(make('span', '›'), make('span', selection.adset.name))
}

function navigate(next) {
  selection = next
  page = 0
  el('search').value = ''
  renderNavigation()
  load()
}

async function load(refresh = false) {
  controller?.abort()
  const request = new AbortController()
  controller = request
  el('notice').textContent = 'Consultando a Meta…'
  if (refresh) views.clear()
  const period = { since: el('since').value, until: el('until').value }
  const base = new URLSearchParams({ ...period, level: 'campaign' }).toString()
  const query = new URLSearchParams({
    ...period, level: selection.level,
    ...(selection.campaign ? { campaign: selection.campaign.id } : {}),
    ...(selection.adset ? { adset: selection.adset.id } : {})
  })
  if (selection.level !== 'campaign') query.set('view', 'table')
  async function read(key) {
    const cached = views.get(key)
    if (cached && Date.now() - cached.at < 60000) return cached.result
    const response = await fetch('/api/metrics?' + key, { signal: request.signal })
    const result = await response.json()
    if (response.status === 401) {
      views.clear()
      el('dashboard').hidden = true
      el('logout').hidden = true
      el('login').hidden = false
    }
    if (!response.ok) throw new Error(result.error || 'Falha ao consultar a Meta.')
    views.set(key, { at: Date.now(), result })
    return result
  }
  el('explorer').setAttribute('aria-busy', 'true')
  el('explorer').inert = true
  try {
    const key = query.toString()
    const overview = read(base)
    const [summary, result] = await Promise.all([overview, key === base ? overview : read(key)])
    if (request.signal.aborted) return
    report = summary
    tableRows = result.rows
    el('login').hidden = true
    el('dashboard').hidden = false
    el('logout').hidden = false
    el('updated').textContent = 'Atualizado em ' + new Date(report.updated).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    renderStats()
    renderChart()
    renderRows()
    el('notice').textContent = ''
  } catch (error) {
    if (!request.signal.aborted) {
      el('notice').textContent = error.message || 'Falha ao consultar a dashboard.'
      tableRows = []
      renderRows()
    }
  } finally {
    if (controller === request) {
      el('explorer').setAttribute('aria-busy', 'false')
      el('explorer').inert = false
    }
  }
}

el('login-form').addEventListener('submit', async event => {
  event.preventDefault()
  const bytes = new TextEncoder().encode('pagou:' + el('password').value)
  const authorization = 'Basic ' + btoa(String.fromCharCode(...bytes))
  const remember = el('remember').checked ? '1' : '0'
  el('password').value = ''
  el('login-submit').disabled = true
  el('notice').textContent = 'Entrando…'
  try {
    const response = await fetch('/api/session?remember=' + remember, { method: 'POST', headers: { Authorization: authorization } })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error)
    await load(true)
  } catch (error) {
    el('notice').textContent = error.message || 'Falha ao entrar.'
  } finally {
    el('login-submit').disabled = false
  }
})
el('logout').addEventListener('click', async () => {
  el('logout').disabled = true
  try {
    const response = await fetch('/api/session', { method: 'DELETE' })
    if (!response.ok) throw new Error()
    location.reload()
  } catch {
    el('notice').textContent = 'Não foi possível encerrar a sessão. Tente novamente.'
    el('logout').disabled = false
  }
})
el('filters').addEventListener('submit', event => { event.preventDefault(); page = 0; load(true) })
el('date-toggle').addEventListener('click', () => {
  const toggle = el('date-toggle')
  toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'))
})
el('preset').addEventListener('change', () => {
  if (el('preset').value === 'custom') {
    el('date-toggle').setAttribute('aria-expanded', 'true')
    el('since').focus()
    return
  }
  preset()
  page = 0
  load()
})
for (const date of ['since', 'until']) el(date).addEventListener('change', () => { el('preset').value = 'custom' })
el('levels').addEventListener('click', event => {
  const level = event.target.closest('button')?.dataset.level
  if (!level || level === selection.level) return
  if (level === 'campaign') return navigate({ level })
  navigate({ level, campaign: selection.campaign })
})
el('metric').addEventListener('change', renderChart)
for (const [id, event] of [['search', 'input'], ['status', 'change'], ['sort', 'change']]) {
  el(id).addEventListener(event, () => { page = 0; renderRows() })
}
for (const [id, direction] of [['prev', -1], ['next', 1]]) {
  el(id).addEventListener('click', () => {
    page += direction
    renderRows()
    el('levels').scrollIntoView({ block: 'nearest' })
  })
}
preset()
renderNavigation()
fetch('/api/session').then(response => {
  if (response.ok && !el('login-submit').disabled) return load()
}).catch(() => {})
