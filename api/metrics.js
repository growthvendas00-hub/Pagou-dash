import { createHash, timingSafeEqual } from 'node:crypto'

const hash = value => createHash('sha256').update(value).digest()
const count = (row, key) => Number(row.actions?.find(action => action.action_type === key)?.value || 0)
const dateValue = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : NaN
}

export default async function metrics(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const send = (status, body) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'GET') return send(405, { error: 'Método indisponível.' })
  const { DASHBOARD_PASSWORD: password, META_ACCESS_TOKEN: token } = process.env
  if (!password || password.length < 16) return send(503, { error: 'Configure a senha de acesso na Vercel (mínimo de 16 caracteres).' })
  const header = req.headers.authorization ?? ''
  const credentials = header.startsWith('Basic ') ? Buffer.from(header.slice(6), 'base64').toString() : ''
  if (!timingSafeEqual(hash(credentials), hash('pagou:' + password))) {
    return send(401, { error: 'Usuário ou senha inválidos.' })
  }
  if (!token) return send(503, { error: 'A credencial de leitura da Meta ainda precisa ser configurada na Vercel.' })

  const query = new URL(req.url, 'http://localhost').searchParams
  const since = query.get('since')
  const until = query.get('until')
  const level = query.get('level') || 'campaign'
  const campaignId = query.get('campaign')
  const adsetId = query.get('adset')
  const tableOnly = query.get('view') === 'table'
  const span = dateValue(until) - dateValue(since)
  if (!Number.isFinite(span) || span < 0 || span > 89 * 86400000 || !['campaign', 'adset', 'ad'].includes(level)) {
    return send(400, { error: 'Selecione um intervalo válido de até 90 dias.' })
  }
  if ([campaignId, adsetId].some(id => id !== null && !/^\d{1,30}$/.test(id)) ||
      (campaignId && level === 'campaign') || (adsetId && (level !== 'ad' || !campaignId))) {
    return send(400, { error: 'Seleção de campanha ou conjunto inválida.' })
  }
  const account = process.env.META_AD_ACCOUNT_ID || 'act_469119669260858'
  const version = process.env.META_GRAPH_VERSION || 'v26.0'
  const completeKey = process.env.META_COMPLETE_ACTION_TYPE || 'offsite_conversion.custom.2106325280263600'
  if (!/^act_\d+$/.test(account) || !/^v\d+\.\d+$/.test(version)) {
    return send(503, { error: 'Revise a conta e a versão da API no ambiente da Vercel.' })
  }

  async function graph(edge, params) {
    const endpoint = new URL(`https://graph.facebook.com/${version}/${account}/${edge}`)
    let after
    const rows = []
    for (let page = 0; page < 40; page++) {
      endpoint.search = new URLSearchParams({ limit: '200', ...params, ...(after ? { after } : {}) })
      const response = await fetch(endpoint, {
        headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(12000)
      })
      const payload = await response.json()
      if (!response.ok || payload.error || !Array.isArray(payload.data)) {
        const error = new Error('Meta Graph indisponível')
        error.code = payload.error?.code
        throw error
      }
      rows.push(...payload.data)
      if (!payload.paging?.next) return rows
      const next = payload.paging.cursors?.after
      if (!next || next === after) break
      after = next
    }
    throw new Error('Relatório excede o limite de páginas')
  }

  const filters = {
    time_range: JSON.stringify({ since, until }),
    use_account_attribution_setting: 'true',
    action_report_time: 'impression'
  }
  const baseFields = 'spend,reach,impressions,inline_link_clicks,actions'
  const fields = ['campaign', ...(level !== 'campaign' ? ['adset'] : []), ...(level === 'ad' ? ['ad'] : [])]
    .flatMap(type => [type + '_id', type + '_name']).join(',')
  const entityFilter = [
    ...(campaignId ? [{ field: 'campaign.id', operator: 'IN', value: [campaignId] }] : []),
    ...(adsetId ? [{ field: 'adset.id', operator: 'IN', value: [adsetId] }] : [])
  ]

  function normalize(row) {
    return {
      spend: Number(row.spend || 0),
      reach: Number(row.reach || 0),
      impressions: Number(row.impressions || 0),
      clicks: Number(row.inline_link_clicks || 0),
      leads: count(row, 'onsite_conversion.lead_grouped'),
      complete: row.actions?.some(a => a.action_type === completeKey) ? count(row, completeKey) : null
    }
  }

  try {
    const [items, timeline, totals, campaigns, sets, entities, campaignDelivery] = await Promise.all([
      graph('insights', { ...filters, level, fields: fields + ',' + baseFields, ...(entityFilter.length ? { filtering: JSON.stringify(entityFilter) } : {}) }),
      tableOnly ? [] : graph('insights', { ...filters, level: 'account', time_increment: '1', fields: 'date_start,' + baseFields }),
      tableOnly ? [] : graph('insights', { ...filters, level: 'account', fields: baseFields }),
      graph('campaigns', { fields: 'id,name,objective,effective_status,daily_budget' }),
      level === 'campaign' && tableOnly ? [] : graph('adsets', { fields: 'id,name,campaign_id,effective_status,daily_budget,optimization_goal' }),
      level === 'ad' ? graph('ads', { fields: 'id,name,campaign_id,adset_id,effective_status' }) : [],
      level === 'campaign' || tableOnly ? [] : graph('insights', { ...filters, level: 'campaign', fields: 'campaign_id,spend,actions' })
    ])
    const chosen = { campaign: campaigns, adset: sets, ad: entities }[level]
    const index = new Map(chosen.map(row => [row.id, row]))
    const campaignIndex = new Map(campaigns.map(row => [row.id, row]))
    const setIndex = new Map(sets.map(row => [row.id, row]))
    const inScope = row => (!campaignId || row.campaign_id === campaignId) && (!adsetId || row.adset_id === adsetId)
    const leadCampaigns = (level === 'campaign' ? items : campaignDelivery).filter(row =>
      campaignIndex.get(row.campaign_id)?.objective === 'OUTCOME_LEADS')
    const leadSpend = leadCampaigns.reduce((sum, row) => sum + Number(row.spend || 0), 0)
    const leadCount = leadCampaigns.reduce((sum, row) => sum + count(row, 'onsite_conversion.lead_grouped'), 0)
    const active = campaigns.filter(row => row.effective_status === 'ACTIVE')
    const dailyBudget = active.reduce((sum, row) => sum + (Number(row.daily_budget) ||
      sets.filter(set => set.campaign_id === row.id && set.effective_status === 'ACTIVE')
        .reduce((subtotal, set) => subtotal + Number(set.daily_budget || 0), 0)), 0) / 100

    const delivered = new Set(items.map(row => row[level + '_id']))
    const rows = [
      ...items.filter(inScope),
      ...chosen.filter(row => inScope(row) && (row.effective_status === 'ACTIVE' || campaignId) && !delivered.has(row.id))
        .map(row => ({ [level + '_id']: row.id, [level + '_name']: row.name, campaign_id: row.campaign_id, adset_id: row.adset_id }))
    ].map(row => {
      const id = row[level + '_id']
      const current = index.get(id)
      return {
        id,
        name: row[level + '_name'],
        campaignId: row.campaign_id,
        adsetId: row.adset_id,
        campaign: level === 'campaign' ? '' : row.campaign_name || campaignIndex.get(row.campaign_id)?.name || '',
        adset: row.adset_name || setIndex.get(row.adset_id)?.name || '',
        status: current?.effective_status || '',
        dailyBudget: current?.daily_budget ? Number(current.daily_budget) / 100 : null,
        goal: current?.optimization_goal || current?.objective || null,
        ...normalize(row)
      }
    })
    if (tableOnly) return send(200, { rows })
    return send(200, {
      rows, timeline: timeline.map(row => ({ date: row.date_start, ...normalize(row) })),
      total: normalize(totals[0] || {}), leadSpend, leadCount, dailyBudget, active: active.length,
      updated: new Date().toISOString()
    })
  } catch (error) {
    return send(error.code === 190 ? 503 : 502, {
      error: error.code === 190 ? 'A credencial da Meta expirou ou foi revogada.' : 'A Meta não retornou o relatório completo. Tente novamente ou selecione um período menor.'
    })
  }
}
