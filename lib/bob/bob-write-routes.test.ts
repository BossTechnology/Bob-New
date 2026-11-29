// Who may write through /api/bob: admin and analyst. A viewer reads (Slice 5's
// thresholds and response levels, Slice 4's mechanical weight). Every route
// handler under app/api/bob that answers a writing method is discovered, not
// listed, and must go through writeRoute, whose gate is requireAuth with those
// two roles. A write route added later without it fails here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const WRITE = /export\s+(?:async\s+)?function\s+(PUT|POST|PATCH|DELETE)\b|export\s+const\s+(PUT|POST|PATCH|DELETE)\b/

function routes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return routes(p)
    return /^route\.[jt]sx?$/.test(e.name) ? [p] : []
  })
}

// The writers among them, and which do not pass through writeRoute.
export function ungated(files: { path: string; src: string }[]): string[] {
  return files
    .filter((f) => WRITE.test(f.src))
    .filter((f) => !/from\s+['"]@\/lib\/bob\/threshold-api(?:\.ts)?['"]/.test(f.src) || !/\bwriteRoute\s*\(/.test(f.src))
    .map((f) => f.path)
}

test('every write route under /api/bob goes through writeRoute', () => {
  const files = routes('app/api/bob').map((path) => ({ path, src: readFileSync(path, 'utf8') }))
  const writers = files.filter((f) => WRITE.test(f.src)).map((f) => f.path)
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

test('writeRoute lets in admin and analyst only', () => {
  const src = readFileSync('lib/bob/threshold-api.ts', 'utf8')
  const m = /requireAuth\(\[([^\]]*)\]\)/.exec(src)
  assert.ok(m, 'writeRoute does not call requireAuth with a role list')
  assert.deepEqual(m[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).sort(), ['admin', 'analyst'])
})
