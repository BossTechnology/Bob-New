// The compose that runs BOb next to the box (deploy/caja/compose.yml, Bzzz D77).
//
// Reads what `docker compose config` resolves, not the YAML text, so an anchor,
// a default or a profile cannot hide a published port or a secret in the
// environment. Needs docker: in CI (CI=true) a missing docker fails; on a
// laptop without it the test is skipped and says so.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { FORBIDDEN_IN_BOX, SECRET_NAME, URL_WITH_PASSWORD, PARAM_WITH_PASSWORD, MOUNTED_SECRETS } from './runtime.ts'

const COMPOSE = new URL('../../deploy/caja/compose.yml', import.meta.url).pathname
const WEB_ID = 'sha256:' + 'a'.repeat(64)
const FEEDER_ID = 'sha256:' + 'b'.repeat(64)
const hasDocker = spawnSync('docker', ['compose', 'version']).status === 0
const skip = !hasDocker && !process.env.CI ? 'docker compose is not available here' : false

type Service = {
  image: string; user?: string; read_only?: boolean; ports?: unknown[]
  cap_drop?: string[]; security_opt?: string[]; container_name?: string; restart?: string
  environment?: Record<string, string>; labels?: Record<string, string>
  networks?: Record<string, unknown>; profiles?: string[]
  volumes?: { type: string; source: string; target: string; read_only?: boolean }[]
  deploy?: { resources?: { limits?: { cpus?: number; memory?: string; pids?: number } } }
}
type Config = { services: Record<string, Service>; networks: Record<string, { name: string; external?: boolean }> }

function config(env: Record<string, string>): Config {
  const out = execFileSync('docker', ['compose', '-p', 'bob', '-f', COMPOSE, '--profile', 'feeder',
    'config', '--no-env-resolution', '--format', 'json'],
  { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env } as unknown as NodeJS.ProcessEnv, encoding: 'utf8' })
  return JSON.parse(out)
}
const full = () => config({ BOB_WEB_IMAGEN: WEB_ID, BOB_FEEDER_IMAGEN: FEEDER_ID, BOB_HOST: 'bob.example.test' })

test('both services are bob-*, by image id, hardened and capped', { skip }, () => {
  const c = full()
  assert.deepEqual(Object.keys(c.services).sort(), ['bob-feeder', 'bob-web'])
  assert.equal(c.services['bob-web'].image, WEB_ID)
  assert.equal(c.services['bob-feeder'].image, FEEDER_ID)
  for (const [name, s] of Object.entries(c.services)) {
    assert.equal(s.container_name, name)
    assert.ok(!s.ports?.length, `${name} publishes a port`)
    assert.ok(s.user && !/^(0|root)(:|$)/.test(s.user), `${name} runs as root`)
    assert.equal(s.read_only, true, `${name} is not read-only`)
    assert.deepEqual(s.cap_drop, ['ALL'])
    assert.ok(s.security_opt?.includes('no-new-privileges:true'))
    const l = s.deploy?.resources?.limits
    assert.ok(l?.cpus && l.memory && l.pids, `${name} has no cpu, memory and pids limits`)
  }
})

test('the app stays up; the feeder is one pass and is never restarted by docker (cron runs it)', { skip }, () => {
  const c = full()
  assert.equal(c.services['bob-web'].restart, 'unless-stopped')
  assert.equal(c.services['bob-feeder'].restart, 'no')
})

test('the web image is required and never a tag fallback', { skip }, () => {
  assert.throws(() => config({ BOB_HOST: 'bob.example.test' }), /BOB_WEB_IMAGEN/)
})

test('secrets only as read-only files from /opt/bob, never in the environment', { skip }, () => {
  for (const [name, s] of Object.entries(full().services)) {
    for (const k of Object.keys(s.environment ?? {})) {
      assert.ok(!(FORBIDDEN_IN_BOX as readonly string[]).includes(k), `${name} has ${k} in its environment`)
    }
    for (const v of s.volumes ?? []) {
      assert.equal(v.type, 'bind')
      assert.equal(v.read_only, true, `${name} mounts ${v.source} writable`)
      assert.match(v.source, /^\/opt\/bob\/(secrets|config)\//, `${name} mounts ${v.source}`)
    }
  }
})

test('the feeder mounts the three files cert-vecina.sh leaves in secrets/vecinos/, one by one', { skip }, () => {
  const f = full().services['bob-feeder']
  const mounts = Object.fromEntries((f.volumes ?? []).map((v) => [v.target, v.source]))
  assert.deepEqual(
    Object.fromEntries(Object.entries(mounts).filter(([t]) => t.startsWith('/run/secrets/bob/vecinos'))),
    {
      '/run/secrets/bob/vecinos.crt': '/opt/bob/secrets/vecinos/cliente.crt',
      '/run/secrets/bob/vecinos.key': '/opt/bob/secrets/vecinos/cliente.key',
      '/run/secrets/bob/vecinos-ca.crt': '/opt/bob/secrets/vecinos/ca.crt',
    },
  )
  for (const k of ['BOB_VECINOS_CERT_FILE', 'BOB_VECINOS_KEY_FILE', 'BOB_VECINOS_CA_FILE']) {
    const v = f.environment?.[k]
    assert.ok(v && mounts[v], `${k} (${v}) is not the target of one of the feeder's mounts`)
  }
  for (const s of Object.values(f.volumes ?? [])) {
    assert.notEqual(s.source.replace(/\/$/, ''), '/opt/bob/secrets/vecinos', 'the feeder mounts the whole directory')
  }
})

test('networks: the neighbour network for both, the edge only for the app', { skip }, () => {
  const c = full()
  const names = (s: Service) => Object.keys(s.networks ?? {}).map((k) => c.networks[k].name).sort()
  assert.deepEqual(names(c.services['bob-web']), ['bzzz-edge', 'bzzz-vecina-bob'])
  assert.deepEqual(names(c.services['bob-feeder']), ['bzzz-vecina-bob'])
  for (const n of Object.values(c.networks)) assert.equal(n.external, true)
})

// Every router the labels name, not only the ones that already have a
// middlewares label: a router without one would skip the gate.
export function gateProblems(raw: Record<string, string>): string[] {
  const out: string[] = []
  // Traefik reads label keys case-insensitively, so compare them lower-cased.
  const labels = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), v]))
  for (const k of Object.keys(labels)) {
    if (/^traefik\.(tcp|udp)\./.test(k)) out.push(`${k}: BOb only enters over HTTP behind the gate`)
  }
  const routers = new Set(Object.keys(labels).flatMap((k) => k.match(/^traefik\.http\.routers\.([^.]+)\./)?.[1] ?? []))
  for (const r of routers) {
    const mw = (labels[`traefik.http.routers.${r}.middlewares`] ?? '').split(',').map((x) => x.trim()).filter(Boolean)
    if (mw[0]?.toLowerCase() !== 'puerta-apps@file') out.push(`router ${r} does not start with puerta-apps@file (${mw.join(',') || 'no middlewares'})`)
  }
  return out
}

test('gateProblems catches a router without middlewares and tcp/udp routes', () => {
  const ok = { 'traefik.http.routers.a.rule': 'Host(`x`)', 'traefik.http.routers.a.middlewares': 'puerta-apps@file,cabeceras@file' }
  assert.deepEqual(gateProblems(ok), [])
  assert.equal(gateProblems({ ...ok, 'traefik.http.routers.b.rule': 'Host(`x`) && PathPrefix(`/api`)' }).length, 1)
  assert.equal(gateProblems({ ...ok, 'traefik.http.routers.a.middlewares': 'cabeceras@file,puerta-apps@file' }).length, 1)
  assert.equal(gateProblems({ ...ok, 'traefik.tcp.routers.t.rule': 'HostSNI(`*`)' }).length, 1)
  assert.equal(gateProblems({ ...ok, 'traefik.udp.routers.u.entrypoints': 'x' }).length, 1)
  // Traefik reads label keys case-insensitively: an upper-case router is still a router.
  assert.equal(gateProblems({ ...ok, 'Traefik.HTTP.Routers.B.Rule': 'Host(`x`)' }).length, 1)
  assert.equal(gateProblems({ ...ok, 'TRAEFIK.TCP.routers.t.rule': 'HostSNI(`*`)' }).length, 1)
  assert.deepEqual(gateProblems({ 'traefik.http.routers.C.rule': 'Host(`x`)', 'Traefik.Http.Routers.c.Middlewares': 'puerta-apps@file' }), [])
})

test('every router puts the box gate first; the feeder has no route', { skip }, () => {
  const { services } = full()
  const web = services['bob-web'].labels ?? {}
  assert.ok(Object.keys(web).some((k) => k.startsWith('traefik.http.routers.')))
  assert.deepEqual(gateProblems(web), [])
  assert.equal(web['traefik.docker.network'], 'bzzz-edge')
  const feeder = services['bob-feeder']
  assert.ok(!Object.keys(feeder.labels ?? {}).some((k) => k.startsWith('traefik.')))
  assert.deepEqual(feeder.profiles, ['feeder'])
})

test('the isolation check forbids exactly what the app forbids: same pattern, same list', () => {
  const script = readFileSync(new URL('../../deploy/caja/comprobar-aislamiento.sh', import.meta.url), 'utf8')
  const block = script.split('# --- FORBIDDEN_IN_BOX ---')[1]?.split('# --- fin ---')[0] ?? ''
  const list = block.match(/FORBIDDEN_IN_BOX = \[([^\]]*)\]/)?.[1] ?? ''
  assert.deepEqual([...list.matchAll(/"([A-Z0-9_]+)"/g)].map((m) => m[1]), [...FORBIDDEN_IN_BOX])
  assert.equal(block.match(/SECRET_NAME = re\.compile\(r"(.*)", re\.I\)/)?.[1], SECRET_NAME.source)
  assert.equal(block.match(/URL_WITH_PASSWORD = re\.compile\(r"(.*)", re\.I\)/)?.[1], URL_WITH_PASSWORD.source)
  assert.equal(block.match(/PARAM_WITH_PASSWORD = re\.compile\(r"(.*)", re\.I\)/)?.[1], PARAM_WITH_PASSWORD.source)
  assert.equal(block.match(/MOUNTED_SECRETS = "(.*)"/)?.[1], MOUNTED_SECRETS)
})

test('the compose hands no container a secret-named variable with a value', { skip }, () => {
  for (const [name, s] of Object.entries(full().services)) {
    for (const [k, v] of Object.entries(s.environment ?? {})) {
      if (!SECRET_NAME.test(k)) continue
      assert.ok(v.startsWith(MOUNTED_SECRETS) || /_FILE$/i.test(k), `${name}: ${k} is not a mounted file path`)
    }
  }
})
