// BObee in bob-web (BOb-engine docs/bobee-inference.md §9, BQ-4): the route
// forwards the question and the user's JWT to the inference service inside the
// box, and nothing else. These tests run against a fake service started here;
// the real one does not exist yet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  BOBEE_UNAVAILABLE, BOBEE_URL_VAR, MAX_QUESTION, askBobee, bobeeUrl, questionOf, type BobeeAnswer,
} from './bobee.ts'
import { paintBobeeCell } from './bobee-paint.ts'

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c3VhcmlvLWRlbW8ifQ.firma-de-prueba'
const QUESTION = '¿Cuántas conversaciones tuvo canal-1 ayer? usuario@example.com'
const ORG_B = '00000000-0000-4000-8000-00000000000b'

type Seen = { method?: string; url?: string; headers: IncomingMessage['headers']; body: string }

// A fake inference service: records what it received, answers what it is told.
async function fakeService(answer: (seen: Seen) => { status?: number; body?: string; hang?: boolean }) {
  const seen: Seen[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      const s = { method: req.method, url: req.url, headers: req.headers, body }
      seen.push(s)
      const a = answer(s)
      if (a.hang) return
      res.writeHead(a.status ?? 200, { 'Content-Type': 'application/json' })
      res.end(a.body ?? '')
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { url, seen, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()) }) }
}

const ANSWERED = JSON.stringify({
  status: 'answered',
  answer: 'canal-1 no tiene conversaciones observadas ayer.',
  cells: [
    { metric: 'conversations', actor_type: 'user', channel_id: 'canal-1', state: 'not_observed', reasons: ['no_liveness'], value: 0 },
    { metric: 'conversations', actor_type: 'ai_agent', channel_id: 'canal-1', state: 'observed', reasons: [], value: 12 },
  ],
})

// Everything console writes while fn runs.
async function captureLogs<T>(fn: () => Promise<T>): Promise<{ out: T; logs: string }> {
  const lines: string[] = []
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug }
  for (const k of Object.keys(saved) as (keyof typeof saved)[]) {
    console[k] = (...args: unknown[]) => { lines.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')) }
  }
  try {
    return { out: await fn(), logs: lines.join('\n') }
  } finally {
    Object.assign(console, saved)
  }
}

const env = (url?: string) => (url === undefined ? {} : { [BOBEE_URL_VAR]: url })

// ── Apagado o ausente: no disponible, sin respaldo ───────────────────────────

test('without the service address the answer is «no disponible» and nothing is called', async () => {
  let calls = 0
  const f = (async () => { calls++; throw new Error('must not be called') }) as typeof fetch
  for (const e of [env(), env(''), env('   '), env('not a url'), env('ftp://bobee.internal')]) {
    assert.deepEqual(await askBobee(QUESTION, JWT, { env: e, fetch: f }), { status: 'unavailable' })
  }
  assert.equal(calls, 0)
  assert.equal(bobeeUrl({}), null, 'the address has no default')
})

test('the service off, down, failing, slow or answering nonsense: «no disponible», no fallback', async () => {
  const cases: { name: string; answer: Parameters<typeof fakeService>[0] }[] = [
    { name: 'switched off', answer: () => ({ body: JSON.stringify({ status: 'unavailable' }) }) },
    { name: 'error status', answer: () => ({ status: 500, body: '{"status":"answered","answer":"x","cells":[]}' }) },
    { name: 'not JSON', answer: () => ({ body: '<html>' }) },
    { name: 'unknown status', answer: () => ({ body: '{"status":"fallback","answer":"x"}' }) },
    { name: 'bad cell state', answer: () => ({ body: '{"status":"answered","answer":"x","cells":[{"metric":"m","actor_type":null,"channel_id":null,"state":"zero","reasons":[],"value":0}]}' }) },
    { name: 'slow', answer: () => ({ hang: true }) },
  ]
  for (const c of cases) {
    const svc = await fakeService(c.answer)
    try {
      const r = await askBobee(QUESTION, JWT, { env: env(svc.url), timeoutMs: 300 })
      assert.deepEqual(r, { status: 'unavailable' }, c.name)
    } finally { await svc.close() }
  }
  // Nobody listening on the address.
  const svc = await fakeService(() => ({}))
  await svc.close()
  assert.deepEqual(await askBobee(QUESTION, JWT, { env: env(svc.url), timeoutMs: 300 }), { status: 'unavailable' })
})

test('a redirect from the service is not followed: «no disponible»', async () => {
  const svc = await fakeService(() => ({ status: 307, body: '' }))
  try {
    assert.deepEqual(await askBobee(QUESTION, JWT, { env: env(svc.url), timeoutMs: 300 }), { status: 'unavailable' })
  } finally { await svc.close() }
})

test('the screen says «no disponible» in those words', () => {
  assert.equal(BOBEE_UNAVAILABLE, 'BObee no disponible.')
})

// ── What goes to the service ────────────────────────────────────────────────

test('the question and the JWT reach the service; the question only in the body', async () => {
  const svc = await fakeService(() => ({ body: ANSWERED }))
  try {
    const r = await askBobee(QUESTION, JWT, { env: env(svc.url) })
    assert.equal(r.status, 'answered')
    assert.equal(svc.seen.length, 1)
    const s = svc.seen[0]
    assert.equal(s.method, 'POST')
    assert.equal(s.url, '/preguntar', 'a fixed path, no query string')
    assert.equal(s.headers.authorization, `Bearer ${JWT}`)
    assert.deepEqual(JSON.parse(s.body), { question: QUESTION })
    assert.ok(!decodeURIComponent(s.url ?? '').includes('Cuántas'))
  } finally { await svc.close() }
})

test('org_id in the body is ignored: only the question is forwarded', async () => {
  const body = { question: QUESTION, org_id: ORG_B, orgId: ORG_B, tenant: ORG_B }
  assert.equal(questionOf(body), QUESTION)
  const svc = await fakeService(() => ({ body: ANSWERED }))
  try {
    await askBobee(questionOf(body)!, JWT, { env: env(svc.url) })
    assert.ok(!svc.seen[0].body.includes(ORG_B))
    assert.ok(!JSON.stringify(svc.seen[0].headers).includes(ORG_B))
    assert.deepEqual(Object.keys(JSON.parse(svc.seen[0].body)), ['question'])
  } finally { await svc.close() }
})

test('a question that is not one is refused before anything is called', () => {
  for (const b of [null, undefined, 'texto', 42, [], {}, { question: '' }, { question: '   ' }, { question: 7 }, { question: 'x'.repeat(MAX_QUESTION + 1) }]) {
    assert.equal(questionOf(b), null, JSON.stringify(b))
  }
  assert.equal(questionOf({ question: '  hola  ' }), 'hola')
  assert.equal(questionOf({ question: 'x'.repeat(MAX_QUESTION) })?.length, MAX_QUESTION)
})

// ── Sin sesión: rechazado ───────────────────────────────────────────────────

test('without a session token nothing is called', async () => {
  let calls = 0
  const f = (async () => { calls++; return new Response(ANSWERED) }) as typeof fetch
  for (const jwt of [null, undefined, '']) {
    assert.deepEqual(await askBobee(QUESTION, jwt as string | null, { env: env('http://bobee.internal:8080'), fetch: f }), { status: 'unauthorized' })
  }
  assert.equal(calls, 0)
})

// ── El JWT no se registra ni se devuelve ────────────────────────────────────

test('neither the JWT nor the question is logged, on any path', async () => {
  const answers: Parameters<typeof fakeService>[0][] = [
    () => ({ body: ANSWERED }),
    () => ({ status: 500, body: `{"error":"${JWT}"}` }),
    () => ({ body: 'not json' }),
    () => ({ hang: true }),
  ]
  for (const a of answers) {
    const svc = await fakeService(a)
    try {
      const { out, logs } = await captureLogs(() => askBobee(QUESTION, JWT, { env: env(svc.url), timeoutMs: 300 }))
      assert.ok(!logs.includes(JWT), 'JWT in a log line')
      assert.ok(!logs.includes('firma-de-prueba'), 'part of the JWT in a log line')
      assert.ok(!logs.includes(QUESTION) && !logs.includes('usuario@example.com'), 'question in a log line')
      assert.ok(!JSON.stringify(out).includes(JWT))
    } finally { await svc.close() }
  }
  const { logs } = await captureLogs(() => askBobee(QUESTION, JWT, { env: env() }))
  assert.ok(!logs.includes(JWT) && !logs.includes(QUESTION))
})

test('an answer that carries the JWT back is not returned', async () => {
  for (const body of [
    JSON.stringify({ status: 'answered', answer: `token ${JWT}`, cells: [] }),
    JSON.stringify({ status: 'rejected', message: JWT }),
    JSON.stringify({ status: 'answered', answer: 'ok', cells: [{ metric: JWT, actor_type: null, channel_id: null, state: 'observed', reasons: [], value: 1 }] }),
  ]) {
    const svc = await fakeService(() => ({ body }))
    try {
      const r = await askBobee(QUESTION, JWT, { env: env(svc.url) })
      assert.deepEqual(r, { status: 'unavailable' })
    } finally { await svc.close() }
  }
})

// ── What comes back ─────────────────────────────────────────────────────────

test('an answer comes back with its cells, and only the known fields', async () => {
  const extra = JSON.parse(ANSWERED)
  extra.debug = 'algo'
  extra.cells[0].secret = 'x'
  const svc = await fakeService(() => ({ body: JSON.stringify(extra) }))
  try {
    const r = await askBobee(QUESTION, JWT, { env: env(svc.url) }) as Extract<BobeeAnswer, { status: 'answered' }>
    assert.deepEqual(r, JSON.parse(ANSWERED))
  } finally { await svc.close() }
})

test('a refusal from the service comes back as a refusal', async () => {
  const svc = await fakeService(() => ({ body: JSON.stringify({ status: 'rejected', message: 'Demasiado amplio, acota el canal o la métrica.' }) }))
  try {
    assert.deepEqual(await askBobee(QUESTION, JWT, { env: env(svc.url) }), { status: 'rejected', message: 'Demasiado amplio, acota el canal o la métrica.' })
  } finally { await svc.close() }
})

// ── Slice 3: ausente no es cero ─────────────────────────────────────────────

const cell = (state: string, value: number | null, reasons: string[] = []) =>
  ({ metric: 'conversations', actor_type: 'user', channel_id: 'canal-1', state, reasons, value }) as Parameters<typeof paintBobeeCell>[0]

test('a cell that is not observed is never painted as a zero', () => {
  for (const a of ['viewer', 'technical'] as const) {
    for (const st of ['not_observed', 'not_configured', 'pending', 'not_applicable']) {
      const p = paintBobeeCell(cell(st, 0, st === 'not_configured' ? ['source_key_unset'] : []), a)
      assert.notEqual(p.text, '0', `${st} ${a}`)
      assert.notEqual(p.tone, 'zero', `${st} ${a}`)
      assert.notEqual(p.tone, 'value', `${st} ${a}`)
    }
    assert.equal(paintBobeeCell(cell('not_observed', 0), a).text, '—')
    assert.equal(paintBobeeCell(cell('pending', 3), a).text, 'Pendiente')
  }
  assert.equal(paintBobeeCell(cell('observed', 12), 'viewer').text, '12')
  assert.deepEqual([paintBobeeCell(cell('observed', 0), 'viewer').tone, paintBobeeCell(cell('observed', 0), 'viewer').text], ['zero', '0'])
  assert.equal(paintBobeeCell(cell('observed', null), 'viewer').text, '—', 'observed without a figure is not a zero')
  assert.equal(paintBobeeCell(cell('not_configured', null, ['source_key_unset']), 'technical').text, 'El canal no tiene source_key: nada puede llegar.')
})
