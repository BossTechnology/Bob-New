// What the web may not do (Slice 5, F-50, F-52, F-53): write alerts, the
// evaluator's state or the outbox. The evaluator alone (a SECURITY DEFINER
// function owned by the migration owner) writes alert_log and evaluation_state,
// and intentions enter the outbox through bob_outbox_admit. The screens read.
//
// Two guards, each seen failing:
//  - live: bob_app is refused INSERT, UPDATE and DELETE on alert_log by the base;
//  - source: nothing the box serves holds SQL or a table client that writes
//    those tables. The files are discovered, not listed, so a route added later
//    is checked without anyone remembering to add it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import pg from 'pg'
import { asBobApp } from './db.ts'
import { TABLES } from './tables.ts'
import { boxAccess } from './surface.ts'

const URL = process.env.BOB_TEST_DATABASE_URL
const skip = URL ? false : 'BOB_TEST_DATABASE_URL not set'
const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const pool = URL ? new pg.Pool({ connectionString: URL, max: 2 }) : null
after(async () => { await pool?.end() })

const WRITTEN_BY_THE_EVALUATOR = ['alert_log', 'evaluation_state', 'outbound_queue']

// ── Live: the base refuses the application role ─────────────────────────────

async function refused(sql: string): Promise<string | undefined> {
  try {
    await asBobApp(A, (db) => db.query(sql), pool!, { write: true })
  } catch (e) {
    return (e as { code?: string }).code
  }
  return undefined
}

test('bob_app cannot insert, update or delete alerts: the base refuses (F-53, F-50)', { skip }, async () => {
  assert.equal(await refused(`INSERT INTO bob.alert_log (org_id, metric_id, metric_name, alert_type)
    VALUES ('${A}', 'resolved', 'Resolved', 'upper')`), '42501')
  assert.equal(await refused(`UPDATE bob.alert_log SET severity = 'critical'`), '42501')
  assert.equal(await refused(`DELETE FROM bob.alert_log`), '42501')
  assert.equal(await refused(`TRUNCATE bob.alert_log`), '42501')
})

test('bob_app cannot write the evaluator\'s state', { skip }, async () => {
  assert.equal(await refused(`UPDATE bob.evaluation_state SET breached_since = now()`), '42501')
  assert.equal(await refused(`DELETE FROM bob.evaluation_state`), '42501')
})

// ── Source: nothing served writes them ──────────────────────────────────────

const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

// A statement that writes one of the three tables, in SQL or through a client.
export function writesEvaluatorTables(src: string): string[] {
  const code = strip(src)
  const names = WRITTEN_BY_THE_EVALUATOR.join('|')
  const found: string[] = []
  const sql = new RegExp(`\\b(insert\\s+into|update|delete\\s+from|truncate(?:\\s+table)?)\\s+(?:bob\\.)?"?(${names})\\b`, 'gi')
  for (const m of code.matchAll(sql)) found.push(m[0])
  // sb.from('alert_log').insert(...) and the like
  const client = new RegExp(`from\\(\\s*['"\`](${names})['"\`]\\s*\\)\\s*\\.\\s*(insert|update|upsert|delete)\\b`, 'g')
  for (const m of code.matchAll(client)) found.push(m[0])
  return found
}

test('the guard sees a write to each table, in SQL and through a client', () => {
  assert.deepEqual(writesEvaluatorTables('await db.query(`INSERT INTO bob.alert_log (org_id) VALUES ($1)`)').length, 1)
  assert.equal(writesEvaluatorTables(`db.query('UPDATE bob.evaluation_state SET x = 1')`).length, 1)
  assert.equal(writesEvaluatorTables(`db.query('DELETE FROM outbound_queue')`).length, 1)
  assert.equal(writesEvaluatorTables(`await sb.from('alert_log').insert({ a: 1 })`).length, 1)
  assert.equal(writesEvaluatorTables(`await sb.from("outbound_queue").upsert({ a: 1 })`).length, 1)
  assert.equal(writesEvaluatorTables(`db.query('TRUNCATE bob.alert_log')`).length, 1)
  // reading is what the screens do; a comment is not a statement
  assert.equal(writesEvaluatorTables(`db.query('SELECT * FROM bob.alert_log')`).length, 0)
  assert.equal(writesEvaluatorTables(`// INSERT INTO bob.alert_log is the evaluator's\nconst a = 1`).length, 0)
  assert.equal(writesEvaluatorTables(`/* UPDATE bob.alert_log */ const a = 1`).length, 0)
})

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(join(dir, e.name))) : [join(dir, e.name)])
const isSource = (f: string) => /\.(ts|tsx|mjs)$/.test(f) && !/\.test\.ts$/.test(f)

function appPath(file: string): string {
  const segments = relative('app', file).split(sep).slice(0, -1)
    .filter((s) => !/^\(.*\)$/.test(s)).map((s) => (/^\[.*\]$/.test(s) ? 'x' : s))
  return '/' + segments.join('/')
}

// Everything the box serves: lib/bob, the pages and handlers it does not turn
// off (surface.ts), the simulator's painter. Test support is not served.
function served(): string[] {
  const routes = walk('app').filter((f) => /[/\\](route\.ts|page\.tsx)$/.test(f) && boxAccess(appPath(f)) !== 'off')
  const around = walk('app').filter((f) => /^app[/\\](bob|api[/\\]bob)[/\\]/.test(f) && isSource(f))
  return [...new Set([...routes, ...around, ...walk(join('lib', 'bob')).filter((f) => isSource(f) && !/rollback-pool/.test(f)),
    ...walk('lib').filter((f) => /^lib[/\\][^/\\]+\.ts$/.test(f)), join('public', 'bob-live.mjs')])]
}

test('what the box serves writes none of alert_log, evaluation_state or the outbox', () => {
  const files = served()
  assert.ok(files.length > 20, `the discovery found ${files.length} files`)
  assert.ok(files.some((f) => f.endsWith(join('lib', 'bob', 'alerts-db.ts'))), 'the alert reader is among them')
  const offenders = files.flatMap((f) => writesEvaluatorTables(readFileSync(f, 'utf8')).map((w) => `${f}: ${w}`))
  assert.deepEqual(offenders, [])
})

test('the rule tables reachable through /api/config do not include them', () => {
  for (const t of WRITTEN_BY_THE_EVALUATOR) assert.equal(TABLES[t], undefined, `${t} is reachable from /api/config`)
})
