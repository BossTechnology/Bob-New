// Who may write through /api/bob: admin and analyst. A viewer reads (Slice 5's
// thresholds and response levels, Slice 4's mechanical weight). Every route
// handler under app/api/bob is discovered, not listed, and read with the
// TypeScript AST: each export named PUT, POST, PATCH or DELETE (declared,
// `export const`, or `export { h as POST }`) must call writeRoute, imported
// from threshold-api, whose gate is requireAuth with those two roles. A handler
// re-exported from another module cannot be checked here and fails.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const WRITING = new Set(['PUT', 'POST', 'PATCH', 'DELETE'])
const GATE_MODULE = /^@\/lib\/bob\/threshold-api(?:\.ts)?$/

function routes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return routes(p)
    return /^route\.[jt]sx?$/.test(e.name) ? [p] : []
  })
}

const exported = (n: ts.Node) =>
  ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)

// Does this node call `name(...)` anywhere inside it?
function calls(node: ts.Node, name: string): boolean {
  let found = false
  const visit = (n: ts.Node) => {
    if (found) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) { found = true; return }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

// The writing handlers of one file, each with the node that implements it
// (null: it comes from another module, or is not found), and whether the file
// imports writeRoute from threshold-api.
function handlers(src: string, path: string): { gateName: string | null; writers: { name: string; body: ts.Node | null }[] } {
  const sf = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const locals = new Map<string, ts.Node>()
  const writers: { name: string; body: ts.Node | null }[] = []
  let gateName: string | null = null
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && GATE_MODULE.test(st.moduleSpecifier.text)) {
      const b = st.importClause?.namedBindings
      if (b && ts.isNamedImports(b)) {
        for (const el of b.elements) if ((el.propertyName ?? el.name).text === 'writeRoute') gateName = el.name.text
      }
    }
    if (ts.isFunctionDeclaration(st) && st.name) {
      locals.set(st.name.text, st)
      if (exported(st) && WRITING.has(st.name.text)) writers.push({ name: st.name.text, body: st })
    }
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) continue
        locals.set(d.name.text, d)
        if (exported(st) && WRITING.has(d.name.text)) writers.push({ name: d.name.text, body: d.initializer ?? null })
      }
    }
  }
  for (const st of sf.statements) {
    if (!ts.isExportDeclaration(st)) continue
    const from = st.moduleSpecifier
    if (!st.exportClause) { writers.push({ name: '*', body: null }); continue }
    if (!ts.isNamedExports(st.exportClause)) { writers.push({ name: '* as', body: null }); continue }
    for (const el of st.exportClause.elements) {
      if (!WRITING.has(el.name.text)) continue
      const local = (el.propertyName ?? el.name).text
      writers.push({ name: el.name.text, body: from ? null : locals.get(local) ?? null })
    }
  }
  return { gateName, writers }
}

// The files with a writing handler that does not call writeRoute.
export function ungated(files: { path: string; src: string }[]): string[] {
  return files.filter((f) => {
    const { gateName, writers } = handlers(f.src, f.path)
    return writers.some((w) => !w.body || !gateName || !calls(w.body, gateName))
  }).map((f) => f.path)
}

const writersOf = (f: { path: string; src: string }) => handlers(f.src, f.path).writers

test('every write route under /api/bob goes through writeRoute', () => {
  const files = routes('app/api/bob').map((path) => ({ path, src: readFileSync(path, 'utf8') }))
  const writers = files.filter((f) => writersOf(f).length > 0).map((f) => f.path)
  assert.ok(writers.some((p) => p.includes('sentiment')), 'the weight route is found')
  assert.ok(writers.some((p) => p.includes('thresholds')), 'the thresholds route is found')
  assert.deepEqual(ungated(files), [])
})

test('the guard sees a write route that skips writeRoute', () => {
  const bad = { path: 'app/api/bob/x/route.ts', src: "export async function PUT() { return Response.json({ ok: true }) }" }
  const good = { path: 'app/api/bob/y/route.ts', src: "import { writeRoute } from '@/lib/bob/threshold-api.ts'\nexport async function PUT(r) { return writeRoute(r, async () => ok(1)) }" }
  const reader = { path: 'app/api/bob/z/route.ts', src: 'export async function GET() {}' }
  assert.deepEqual(ungated([bad, good, reader]), ['app/api/bob/x/route.ts'])
})

const GATE = "import { writeRoute } from '@/lib/bob/threshold-api.ts'\n"

test('a handler exported under another name is still a handler (export { h as POST })', () => {
  const renamed = { path: 'app/api/bob/a/route.ts', src: 'async function h() { return Response.json({ ok: true }) }\nexport { h as POST }' }
  assert.deepEqual(ungated([renamed]), ['app/api/bob/a/route.ts'])
  const renamedGated = { path: 'app/api/bob/a2/route.ts', src: GATE + 'async function h(r) { return writeRoute(r, async () => ok(1)) }\nexport { h as POST }' }
  assert.deepEqual(ungated([renamedGated]), [])
})

test('each writing handler must call writeRoute, not just the file', () => {
  const mixed = { path: 'app/api/bob/b/route.ts', src: GATE
    + 'export async function GET(r) { return writeRoute(r, async () => ok(1)) }\n'
    + 'export async function DELETE() { return Response.json({ ok: true }) }' }
  assert.deepEqual(ungated([mixed]), ['app/api/bob/b/route.ts'])
  const constArrow = { path: 'app/api/bob/c/route.ts', src: 'export const PATCH = async () => Response.json({ ok: true })' }
  assert.deepEqual(ungated([constArrow]), ['app/api/bob/c/route.ts'])
})

test('a handler re-exported from another module cannot be checked here, so it fails', () => {
  const reexport = { path: 'app/api/bob/d/route.ts', src: "export { PUT } from './elsewhere'" }
  const star = { path: 'app/api/bob/e/route.ts', src: "export * from './elsewhere'" }
  // the file imports and calls writeRoute, but not in the PUT it re-exports
  const beside = { path: 'app/api/bob/g/route.ts', src: GATE
    + "export { PUT } from './elsewhere'\nexport async function GET(r) { return writeRoute(r, async () => ok(1)) }" }
  assert.deepEqual(ungated([reexport, star, beside]), ['app/api/bob/d/route.ts', 'app/api/bob/e/route.ts', 'app/api/bob/g/route.ts'])
})

test('writeRoute has to be the one from threshold-api', () => {
  const fake = { path: 'app/api/bob/f/route.ts', src: 'const writeRoute = (_r, f) => f()\nexport async function PUT(r) { return writeRoute(r, async () => ok(1)) }' }
  assert.deepEqual(ungated([fake]), ['app/api/bob/f/route.ts'])
})

test('writeRoute lets in admin and analyst only', () => {
  const src = readFileSync('lib/bob/threshold-api.ts', 'utf8')
  const m = /requireAuth\(\[([^\]]*)\]\)/.exec(src)
  assert.ok(m, 'writeRoute does not call requireAuth with a role list')
  assert.deepEqual(m[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).sort(), ['admin', 'analyst'])
})

// Declaring where signal comes from is admin's (proposal of the harness,
// 2026-12-01, until Henry decides): every writing handler under
// app/api/bob/channels passes { adminOnly: true } to writeRoute, discovered.
function adminOnlyCall(node: ts.Node, gate: string): boolean {
  let found = false
  const visit = (n: ts.Node) => {
    if (found) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === gate) {
      const opt = n.arguments[2]
      found = !!opt && ts.isObjectLiteralExpression(opt) && opt.properties.some((p) =>
        ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'adminOnly'
        && p.initializer.kind === ts.SyntaxKind.TrueKeyword)
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

export function notAdminOnly(files: { path: string; src: string }[]): string[] {
  return files.filter((f) => {
    const { gateName, writers } = handlers(f.src, f.path)
    return writers.some((w) => !w.body || !gateName || !adminOnlyCall(w.body, gateName))
  }).map((f) => f.path)
}

test('the source-channel writes are admin only', () => {
  const files = routes('app/api/bob/channels').map((path) => ({ path, src: readFileSync(path, 'utf8') }))
  assert.ok(files.filter((f) => writersOf(f).length > 0).length >= 2, 'the channel write routes are found')
  assert.deepEqual(notAdminOnly(files), [])
})

test('the admin-only guard sees a channel write without it', () => {
  const plain = { path: 'app/api/bob/channels/h/route.ts', src: GATE + 'export async function PUT(r) { return writeRoute(r, async () => ok(1)) }' }
  const falsy = { path: 'app/api/bob/channels/i/route.ts', src: GATE + 'export async function PUT(r) { return writeRoute(r, async () => ok(1), { adminOnly: false }) }' }
  const good = { path: 'app/api/bob/channels/j/route.ts', src: GATE + 'export async function PUT(r) { return writeRoute(r, async () => ok(1), { adminOnly: true }) }' }
  assert.deepEqual(notAdminOnly([plain, falsy, good]), [plain.path, falsy.path])
})

test('adminOnly narrows after the gate: it never widens who writes', () => {
  const src = readFileSync('lib/bob/threshold-api.ts', 'utf8')
  assert.match(src, /if \(adminOnly && role !== 'admin'\) throw new ApiError\(403/)
})
