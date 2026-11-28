// The variables the box's compose gives bob-feeder against the ones the feeder reads (BOb-engine feeder/main.mjs).
//
// Nothing here lists the variables by hand. The required ones are found in main.mjs: whatever it asks of the
// environment with need('X') or file('X'), and the «X (or Y) is not set» it throws for the database. What the
// compose gives is what `docker compose config` resolves. A required variable the compose does not give fails;
// so does one the compose gives and the feeder never reads (the old BOB_VECINOS_CERT / _CLAVE / _CA and
// BOB_SECRETS_FILE did exactly that: the feeder exited with code 2 on the box); so does a *_FILE that is not the
// target of a mount.
//
// main.mjs lives in another repository: BOB_FEEDER_MAIN names the file, else BOB_ENGINE_DIR/feeder/main.mjs, else
// engine-feeder/feeder/main.mjs (the CI checks it out there). In CI a missing file fails; on a laptop it is skipped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../../', import.meta.url).pathname
const COMPOSE = join(ROOT, 'deploy/caja/compose.yml')
const hasDocker = spawnSync('docker', ['compose', 'version']).status === 0
const MAIN = process.env.BOB_FEEDER_MAIN
  ?? join(process.env.BOB_ENGINE_DIR ?? join(ROOT, 'engine-feeder'), 'feeder/main.mjs')
const skip = !process.env.CI && (!hasDocker ? 'docker compose is not available here'
  : !existsSync(MAIN) ? `no ${MAIN}: set BOB_FEEDER_MAIN or BOB_ENGINE_DIR` : false)

// Required by the feeder and not given by the compose yet, each with why. The test fails when one of these
// starts being given (take it off the list) and when a new required variable is missing and is not listed.
export const PENDING: Record<string, string> = {
  BOB_FEEDER_DB_URL_FILE: 'the feeder wants a file holding the whole URL, password included, and comprobar-aislamiento.sh '
    + 'refuses a mounted file with one; waits for BOb-engine to read the password like BOB_APP_CLAVE, or another decision',
}

export function feederReads(source: string): { required: Set<string>; optional: Set<string> } {
  const required = new Set<string>()
  const optional = new Set<string>()
  for (const m of source.matchAll(/\b(?:need|file)\('([A-Z][A-Z0-9_]*)'\)/g)) required.add(m[1])
  // «NAME (or OTHER) is not set»: one of the two is required; the one the feeder prefers is the first.
  for (const m of source.matchAll(/'([A-Z][A-Z0-9_]*) \(or ([A-Z][A-Z0-9_]*)\) is not set/g)) required.add(m[1])
  for (const m of source.matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)) optional.add(m[1])
  for (const m of source.matchAll(/\bint\(env, '([A-Z][A-Z0-9_]*)'/g)) optional.add(m[1])
  return { required, optional }
}

type Svc = { environment?: Record<string, string>; volumes?: { target: string }[] }
function composeFeeder(): Svc {
  const out = execFileSync('docker', ['compose', '-p', 'bob', '-f', COMPOSE, '--profile', 'feeder', 'config', '--no-env-resolution', '--format', 'json'], {
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', BOB_WEB_IMAGEN: 'sha256:' + 'a'.repeat(64),
      BOB_FEEDER_IMAGEN: 'sha256:' + 'b'.repeat(64), BOB_HOST: 'bob.example.test' } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  })
  return JSON.parse(out).services['bob-feeder']
}

export function problems(source: string, svc: Svc, pending = PENDING): string[] {
  const { required, optional } = feederReads(source)
  const given = new Set(Object.keys(svc.environment ?? {}))
  const targets = new Set((svc.volumes ?? []).map((v) => v.target))
  const out: string[] = []
  if (required.size < 4) out.push(`found only ${required.size} required variables in main.mjs: the parser no longer reads it`)
  for (const k of [...required].sort()) {
    if (!given.has(k) && !(k in pending)) out.push(`${k}: main.mjs requires it and the compose does not give it`)
    if (given.has(k) && k in pending) out.push(`${k}: the compose gives it now; take it off PENDING`)
  }
  for (const k of Object.keys(pending)) if (!required.has(k)) out.push(`${k}: listed as pending but main.mjs does not require it`)
  for (const k of [...given].sort()) {
    if (!required.has(k) && !optional.has(k)) out.push(`${k}: the compose gives it and main.mjs never reads it`)
    const v = svc.environment?.[k] ?? ''
    if (/_FILE$/.test(k) && !targets.has(v)) out.push(`${k}=${v} is not the target of one of the feeder's mounts`)
  }
  return out
}

test('the compose gives the feeder what main.mjs requires, and nothing it does not read', { skip }, () => {
  assert.deepEqual(problems(readFileSync(MAIN, 'utf8'), composeFeeder()), [])
})

test('the checker itself: it sees a missing, an unread and an unmounted variable', () => {
  const src = `need('A_URL'); file('A_CA_FILE'); file('A_KEY_FILE'); need('A_TENANT'); env.A_OPT
    throw new ConfigError('A_DB_FILE (or A_DB) is not set')`
  const ok: Svc = { environment: { A_URL: 'x', A_CA_FILE: '/m/ca', A_KEY_FILE: '/m/k', A_TENANT: '', A_OPT: '1' }, volumes: [{ target: '/m/ca' }, { target: '/m/k' }] }
  assert.deepEqual(problems(src, ok, { A_DB_FILE: 'later' }), [])
  const bad = problems(src, { environment: { A_URL: 'x', A_CA: '/m/ca', A_KEY_FILE: '/elsewhere', A_TENANT: '' }, volumes: [{ target: '/m/k' }] }, { A_DB_FILE: 'later' })
  assert.equal(bad.length, 3, bad.join('\n'))
})
