// The BObee route and screen as files (BOb-engine docs/bobee-inference.md §9,
// BOb-14/D55): what they import, who passes, and where the question travels.
// The service itself is tested against a fake in bobee.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { NextRequest } from 'next/server.js'
import ts from 'typescript'
import { boxProxy, type BoxProxyDeps } from './box-proxy.ts'
import type { SessionState } from './session.ts'

const ROUTE = 'app/api/bob/bobee/route.ts'
const SCREEN_DIR = 'app/bob/bobee'
const screenFiles = () => readdirSync(SCREEN_DIR).filter((f) => /\.tsx?$/.test(f)).map((f) => join(SCREEN_DIR, f))
const bobeeLib = () => readdirSync('lib/bob').filter((f) => /^bobee.*\.ts$/.test(f) && !f.endsWith('.test.ts')).map((f) => join('lib/bob', f))

// Every import, export-from and dynamic import() of one file.
function specifiers(path: string): string[] {
  const sf = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const out: string[] = []
  const visit = (n: ts.Node) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) out.push(n.moduleSpecifier.text)
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) out.push(n.arguments[0].text)
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'require' && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) out.push(n.arguments[0].text)
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

// A specifier of the repo to its file, or null for a package.
function resolve(from: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = spec.slice(2)
  else if (spec.startsWith('.')) base = join(dirname(from), spec)
  else return null
  base = normalize(base)
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(c) && statSync(c).isFile()) return c
  }
  return base
}

// Every file of the repo reachable from the roots.
function reachable(roots: string[]): Set<string> {
  const seen = new Set<string>()
  const todo = [...roots]
  while (todo.length) {
    const f = todo.pop()!
    if (seen.has(f)) continue
    seen.add(f)
    if (!existsSync(f) || !/\.[jt]sx?$/.test(f)) continue
    for (const s of specifiers(f)) {
      const r = resolve(f, s)
      if (r) todo.push(r)
    }
  }
  return seen
}

const forbidden = (f: string) => f === normalize('lib/claude.ts') || f.startsWith(normalize('app/api/ai/')) || f === normalize('services/BObeeService.ts')

test('the route and the screen do not reach lib/claude.ts, app/api/ai or services/BObeeService.ts', () => {
  assert.ok(existsSync(ROUTE), 'the route exists')
  assert.ok(screenFiles().length > 0, 'the screen exists')
  const all = reachable([ROUTE, ...screenFiles()])
  assert.ok(all.has(normalize('lib/bob/bobee.ts')), 'the walk follows the imports')
  assert.deepEqual([...all].filter(forbidden), [])
})

test('the walk would see lib/claude.ts behind a re-export', () => {
  assert.ok(forbidden(resolve('lib/bob/x.ts', '../claude')!))
  assert.ok(forbidden(resolve('app/api/bob/bobee/route.ts', '@/app/api/ai/route')!))
})

test('no BObee file names a model provider or an outside address', () => {
  for (const f of [ROUTE, ...screenFiles(), ...bobeeLib()]) {
    const src = readFileSync(f, 'utf8')
    assert.doesNotMatch(src, /anthropic|openai|api\.claude|x-api-key/i, f)
    assert.doesNotMatch(src, /https?:\/\/(?!127\.0\.0\.1)[a-z0-9.-]+\.[a-z]{2,}/i, `${f} hardcodes an address`)
  }
})

// The route's POST handler, from the AST.
function postHandler(): ts.FunctionDeclaration {
  const sf = ts.createSourceFile(ROUTE, readFileSync(ROUTE, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const fn = sf.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === 'POST')
  assert.ok(fn, 'the route exports function POST')
  return fn
}

// Henry via the harness, 2026-12-12 (BOb-42): admin and analyst ask; a viewer
// gets 403. writeRoute is that gate (bob-write-routes.test.ts holds its roles).
test('the question goes through writeRoute: a viewer gets 403', () => {
  const src = readFileSync(ROUTE, 'utf8')
  assert.match(src, /import \{[^}]*\bwriteRoute\b[^}]*\} from '@\/lib\/bob\/threshold-api\.ts'/)
  let call: ts.CallExpression | undefined
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'writeRoute') call = n
    ts.forEachChild(n, visit)
  }
  visit(postHandler())
  assert.ok(call, 'POST calls writeRoute')
  const gate = readFileSync('lib/bob/threshold-api.ts', 'utf8')
  const roles = /requireAuth\(\[([^\]]*)\]\)/.exec(gate)![1]
  assert.doesNotMatch(roles, /viewer/, 'writeRoute would let a viewer in')
  for (const name of ['GET', 'PUT', 'PATCH', 'DELETE']) {
    assert.doesNotMatch(src, new RegExp(`export (async )?function ${name}\\b`), `${name} is not served`)
  }
})

test('the route forwards only the question: the org of the gate and of the body are not used', () => {
  const src = readFileSync(ROUTE, 'utf8')
  assert.match(src, /questionOf\(body\)/)
  assert.doesNotMatch(src, /org_?id/i, 'the route reads an org')
  assert.doesNotMatch(src, /console\./, 'the route logs')
  assert.doesNotMatch(src, /searchParams|nextUrl|new URL\(/, 'the route reads the URL')
})

test('the screen sends the question in a POST body, never in the URL', () => {
  const src = screenFiles().map((f) => readFileSync(f, 'utf8')).join('\n')
  assert.match(src, /fetch\('\/api\/bob\/bobee',\s*\{\s*method: 'POST'/)
  assert.match(src, /body: JSON\.stringify\(\{ question \}\)/)
  assert.doesNotMatch(src, /\/api\/bob\/bobee\?|`\/api\/bob\/bobee\$\{|searchParams|router\.push|console\./)
  assert.doesNotMatch(src, /<form[^>]*method=["']get/i)
})

// ── Sin sesión: rechazado (the box's proxy, before the route) ──────────────

const deps = (s: SessionState, role: 'viewer' | 'admin' = 'admin'): BoxProxyDeps => ({
  gotrueUrl: () => 'http://gotrue.test',
  portalUrl: () => 'https://portal.test',
  resolveSession: async () => s,
  role: async () => role,
})
const post = (path: string) => new NextRequest(`http://box.test${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://box.test' }, body: JSON.stringify({ question: 'hola' }),
})
const passes = (r: Response) => r.headers.get('x-middleware-next') === '1'

test('without a session the box refuses the route (401) and the screen (to the portal)', async () => {
  const none = deps({ kind: 'none' } as SessionState)
  assert.equal((await boxProxy(post('/api/bob/bobee'), none)).status, 401)
  assert.equal((await boxProxy(new NextRequest('http://box.test/bob/bobee'), none)).status, 307)
  const down = deps({ kind: 'unavailable' } as SessionState)
  assert.equal((await boxProxy(post('/api/bob/bobee'), down)).status, 503)
})

test('with a session and a role the box lets the route and the screen through, unedited', async () => {
  const user = deps({ kind: 'user', user: { id: 'aaaaaaaa-1111-4000-8000-000000000001', email: 'user@example.com' } } as SessionState)
  assert.ok(passes(await boxProxy(post('/api/bob/bobee'), user)))
  assert.ok(passes(await boxProxy(new NextRequest('http://box.test/bob/bobee'), user)))
})
