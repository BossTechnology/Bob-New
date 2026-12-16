import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { boxAccess } from './surface.ts'

test('category (ii) is off in the box: AI, Twilio, Resend, Slack and every cron', () => {
  for (const p of [
    '/api/ai', '/api/ai/chat', '/api/ai/sentiment',
    '/api/notify/email', '/api/notify/sms', '/api/notify/call', '/api/notify/slack',
    '/api/twilio/status', '/api/twilio/twiml', '/api/slack/action',
    '/api/cron/metric-refresh', '/api/cron/alert-evaluation', '/api/cron/autobotz-reverify',
    '/auth/signup', '/demo',
  ]) assert.equal(boxAccess(p), 'off', p)
})

test('category (iii) is off in the box until bob has an equivalent', () => {
  for (const p of [
    '/api/alerts', '/api/anomalies/summary', '/api/interactions', '/api/interactions/batch',
    '/api/metrics/trend', '/api/sentiment', '/api/admin/seed', '/api/admin/orgs',
    '/api/config', '/api/config/export', '/api/config/import', '/api/config/autobotz',
    '/api/config/alerts', '/api/channels', '/api/reports/generate', '/api/rules',
    '/auth/reset-password', '/auth/confirm-reset', '/coop.html', '/icon/bob-bee.png', '/demo.js',
  ]) assert.equal(boxAccess(p), 'off', p)
})

test('category (i) needs a session', () => {
  for (const p of [
    '/', '/bob/performance', '/bob/interactions', '/bob/quality', '/api/bob/quality',
    '/api/config/thresholds', '/api/config/thresholds/csat', '/api/config/channels/x',
    '/api/config/responses', '/api/config/anomalies/x', '/api/config/textrules/temas',
    '/auth/me', '/auth/logout', '/auth/refresh',
  ]) assert.equal(boxAccess(p), 'session', p)
})

// Henry, 2026-11-26: BOb's own password login goes (/auth/login is off). /login
// only sends to the portal, and /entrar with /auth/portal take its token back.
test('only the way to and from the portal and the healthcheck are public', () => {
  for (const p of ['/login', '/entrar', '/auth/portal', '/api/health', '/_next/static/x.js']) {
    assert.equal(boxAccess(p), 'public', p)
  }
  assert.equal(boxAccess('/auth/login'), 'off')
  assert.equal(boxAccess('/api/healthz'), 'off')
  assert.equal(boxAccess('/bobx'), 'off')
})

// Every route file in app/ is classified: a route nobody looked at is off.
test('every route in app/ resolves to one access, and new ones default to off', () => {
  const routes: string[] = []
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/^(route|page)\.tsx?$/.test(f)) routes.push(dir)
    }
  }
  walk('app')
  const served = routes
    .map((d) => '/' + d.split(sep).slice(1).join('/').replace(/\[[^\]]+\]/g, 'x'))
    .map((p) => (p === '/' ? '/' : p))
    .filter((p) => boxAccess(p) !== 'off')
    .sort()
  assert.deepEqual(served, [
    '/',
    // Reglas on the new dashboard: what the anomaly evaluator reads, through writeRoute.
    '/api/bob/anomaly-rules', '/api/bob/anomaly-rules/x',
    // BObee (BOb-42): the question to the box's inference service, and its screen.
    '/api/bob/bobee',
    // Configuración · Canales de origen: bob.channels, written through writeRoute.
    '/api/bob/channels', '/api/bob/channels/x',
    '/api/bob/interactions', '/api/bob/performance', '/api/bob/quality',
    // Create and delete from the dashboard (BOb-50 wave 5), all through writeRoute.
    '/api/bob/responses', '/api/bob/responses/x', '/api/bob/responses/x/level', '/api/bob/sentiment/weight',
    '/api/bob/text-rules', '/api/bob/text-rules/x', '/api/bob/thresholds/x',
    '/api/config/anomalies', '/api/config/anomalies/x',
    '/api/config/channels', '/api/config/channels/x',
    '/api/config/responses', '/api/config/responses/x',
    '/api/config/textrules', '/api/config/textrules/x',
    '/api/config/thresholds', '/api/config/thresholds/x',
    '/api/health',
    '/auth/logout', '/auth/me', '/auth/portal', '/auth/refresh',
    '/bob/actions', '/bob/alerts', '/bob/alerts/x', '/bob/anomalies', '/bob/bobee', '/bob/drilldown', '/bob/drilldown/bucket', '/bob/interactions', '/bob/performance', '/bob/quality',
    '/bob/sentiment', '/bob/settings', '/bob/thresholds',
    '/entrar',
    '/login',
  ])
})

// P-4: the simulator paints bob's projections in the box, so it and its
// painter are served with a session. The rest of public/ stays off.
test('the simulator and its painter need a session in the box', () => {
  for (const p of ['/dashboard.html', '/bob-live.mjs']) assert.equal(boxAccess(p), 'session', p)
  for (const p of ['/dashboard.htm', '/dashboard.html/x', '/bob-live.js', '/coop.html']) {
    assert.equal(boxAccess(p), 'off', p)
  }
})
