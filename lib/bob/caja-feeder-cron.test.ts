// The feeder is one pass that exits (BOb-engine feeder/main.mjs), not a service that stays up. On a box it runs every
// 15 minutes from the bzzzops crontab, and deploy.sh --feeder installs that line only after a first pass exits 0
// (deploy/caja/lib.sh, poner_feeder, linea_cron, quitar_cron).
//
// Runs the real shell functions against a throwaway BOB_RAIZ with the bench's marker (fijos.sh), a fake docker that
// records what it was asked, and a fake crontab backed by a file. flock is the real one: it is what keeps two passes
// apart, so it is not faked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'

const CAJA = new URL('../../deploy/caja/', import.meta.url).pathname
const flock = spawnSync('bash', ['-c', 'command -v flock']).stdout?.toString().trim()
const skip = existsSync('/opt/bzzz') ? '/opt/bzzz exists: this is a box, the bench guard refuses to run'
  : !flock && !process.env.CI ? 'flock is not installed here' : false

const OTRAS = '*/5 * * * * /opt/bzzz/scripts/heartbeat.sh >/dev/null 2>&1\n30 3 * * * /opt/bzzz/scripts/backup.sh >/dev/null 2>&1\n'
const MARCA = '# bob-feeder, de Bob-New deploy/caja'

type Run = { rc: number | null; out: string }

function bench() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bobcaja-cron-')))
  const raiz = join(dir, 'bob')
  const casa = join(dir, 'casa')
  const falso = join(dir, 'falso')
  const marca = join(dir, 'marca')
  writeFileSync(marca, `banco-bobcaja ${dir}`)
  for (const d of [join(raiz, 'secrets'), casa, join(falso, 'bin')]) mkdirSync(d, { recursive: true })
  writeFileSync(join(raiz, '.env'), 'BOB_HOST=bob.example.test\n')
  writeFileSync(join(raiz, 'compose.yml'), 'name: bob\n')
  // docker: records each call; `compose … run` exits with the code in run-rc (0 if there is none).
  writeFileSync(join(falso, 'bin', 'docker'), `#!/usr/bin/env bash
echo "$*" >> "${falso}/docker.log"
case " $* " in *" run "*) [ -f "${falso}/run-rc" ] && exit "$(cat "${falso}/run-rc")"; exit 0 ;; esac
exit 0
`)
  // crontab -u U -l / crontab -u U -: the file is the crontab; «ilegible» stands for a crontab that cannot be read.
  writeFileSync(join(falso, 'crontab'), `#!/usr/bin/env bash
f="${falso}/tabla"
[ "$1" = -u ] && [ -n "$2" ] || { echo "uso" >&2; exit 64; }
case "$3" in
  -l) [ -f "${falso}/ilegible" ] && { echo "crontab: permiso denegado" >&2; exit 1; }
      [ -f "$f" ] && { cat "$f"; exit 0; }; echo "no crontab for $2" >&2; exit 1 ;;
  -)  cat > "$f" ;;
  *)  exit 64 ;;
esac
`)
  chmodSync(join(falso, 'bin', 'docker'), 0o755)
  chmodSync(join(falso, 'crontab'), 0o755)
  writeFileSync(join(falso, 'aislamiento'), '#!/usr/bin/env bash\necho "aislada: falso"; exit "${AIS_RC:-0}"\n')
  chmodSync(join(falso, 'aislamiento'), 0o755)

  const run = (script: string, extra: Record<string, string> = {}): Run => {
    const r = spawnSync('bash', ['-c',
      `. "$1/lib.sh" && componente feeder && BOB_AISLAMIENTO="$2/aislamiento" && ${script}`, '_', CAJA, falso], {
      env: {
        PATH: `${join(falso, 'bin')}:${process.env.PATH ?? ''}`, BOB_BANCO: '1', BOB_BANCO_MARCA: marca, BOB_RAIZ: raiz,
        BOB_COMPROBAR_ATESTACION: join(dir, 'no-hay'), BOB_FIRMANTES: join(dir, 'no-hay'),
        BOB_CRON_USUARIO: userInfo().username, BOB_CRONTAB: join(falso, 'crontab'), BOB_CRON_CASA: casa,
        BOB_CRON_PATH: `${join(falso, 'bin')}:${flock ? dirname(flock) : '/usr/bin'}:/usr/bin:/bin`,
        BOB_VECINOS_TENANT: 'febor', BOB_FEEDER_DB_HOST: 'bzzz-supabase-db', BOB_ESPERA_SALUD: '1', ...extra,
      } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8',
    })
    return { rc: r.status, out: (r.stdout + r.stderr).trim() }
  }
  const tabla = () => existsSync(join(falso, 'tabla')) ? readFileSync(join(falso, 'tabla'), 'utf8') : ''
  const docker = () => existsSync(join(falso, 'docker.log')) ? readFileSync(join(falso, 'docker.log'), 'utf8') : ''
  const nuestras = () => tabla().split('\n').filter((l) => l.includes(MARCA))
  return {
    dir, raiz, casa, falso, run, tabla, docker, nuestras,
    ponerTabla: (t: string) => writeFileSync(join(falso, 'tabla'), t),
    salida: (rc: number) => writeFileSync(join(falso, 'run-rc'), String(rc)),
    done: () => rmSync(dir, { recursive: true, force: true }),
  }
}

const ID = 'sha256:' + 'b'.repeat(64)
const poner = `poner ${ID} /opt/bob/atestaciones/x.atestacion`

test('the line: every 15 minutes, flock -n, only docker compose run, logged in the home of bzzzops, tagged', { skip }, () => {
  const b = bench()
  try {
    const r = b.run('linea_cron')
    assert.equal(r.rc, 0, r.out)
    const lineas = r.out.split('\n')
    assert.equal(lineas.length, 1, `one line, got: ${r.out}`)
    const l = lineas[0]
    assert.ok(l.startsWith('*/15 * * * * '), l)
    assert.ok(l.endsWith(` ${MARCA}`), l)
    assert.ok(l.includes(`flock -n ${join(b.casa, '.bob-feeder.lock')} docker compose -p bob -f ${join(b.raiz, 'compose.yml')} --env-file ${join(b.raiz, '.env')} --profile feeder run --rm -T --name bob-feeder bob-feeder`), l)
    assert.ok(l.includes(`>> ${join(b.casa, 'bob-feeder.log')} 2>&1`), l)
    // P5's 19 Nov objection to a host timer: one more reader of bob/app.env. This one names no secret.
    assert.doesNotMatch(l, /secrets|app\.env|feeder\.env|migrador|CLAVE/)
    assert.doesNotMatch(l, /%/, '% is a newline in a crontab')
  } finally { b.done() }
})

test('a first pass that exits 0 installs ONE line and leaves the other lines of the crontab alone', { skip }, () => {
  const b = bench()
  try {
    b.ponerTabla(OTRAS)
    const r = b.run(poner)
    assert.equal(r.rc, 0, r.out)
    assert.match(b.docker(), /--profile feeder run --rm -T --name bob-feeder bob-feeder/)
    assert.doesNotMatch(b.docker(), / up /, 'the feeder is not brought up as a service')
    assert.equal(b.nuestras().length, 1, b.tabla())
    assert.ok(b.tabla().startsWith(OTRAS), b.tabla())
    // Twice is the same: replaced, not added.
    assert.equal(b.run(poner).rc, 0)
    assert.equal(b.nuestras().length, 1, b.tabla())
    assert.ok(b.tabla().startsWith(OTRAS), b.tabla())
    // What cron needs to interpolate the compose is in .env, not only in deploy's environment.
    const env = readFileSync(join(b.raiz, '.env'), 'utf8')
    assert.match(env, /^BOB_FEEDER_IMAGEN=sha256:b{64}$/m)
    assert.match(env, /^BOB_VECINOS_TENANT=febor$/m)
    assert.match(env, /^BOB_FEEDER_DB_HOST=bzzz-supabase-db$/m)
  } finally { b.done() }
})

test('an old line of ours is replaced, an empty crontab gets just ours', { skip }, () => {
  const b = bench()
  try {
    b.ponerTabla(`${OTRAS}0 * * * * vieja ${MARCA}\n`)
    assert.equal(b.run(poner).rc, 0)
    assert.equal(b.nuestras().length, 1)
    assert.doesNotMatch(b.tabla(), /vieja/)
    const c = bench()
    try {
      assert.equal(c.run(poner).rc, 0)
      assert.equal(c.tabla().split('\n').filter(Boolean).length, 1, c.tabla())
    } finally { c.done() }
  } finally { b.done() }
})

test('a pass that does not exit 0 fails the deploy and leaves no line of ours', { skip }, () => {
  const b = bench()
  try {
    b.ponerTabla(`${OTRAS}*/15 * * * * algo ${MARCA}\n`)
    for (const rc of [1, 2]) {
      b.salida(rc)
      const r = b.run(poner)
      assert.equal(r.rc, 1, `exit ${rc}: ${r.out}`)
      assert.equal(b.nuestras().length, 0, b.tabla())
      assert.equal(b.tabla(), OTRAS)
    }
  } finally { b.done() }
})

test('the container is checked for isolation before it runs; broken isolation stops everything and installs nothing', { skip }, () => {
  const b = bench()
  try {
    b.ponerTabla(`${OTRAS}*/15 * * * * algo ${MARCA}\n`)
    const r = b.run(poner, { AIS_RC: '1' })
    assert.equal(r.rc, 3, r.out)
    assert.match(b.docker(), /--profile feeder create /)
    assert.doesNotMatch(b.docker(), / run /, 'it must not run after a failed isolation check')
    assert.equal(b.tabla(), OTRAS)
  } finally { b.done() }
})

test('a pass in progress (the lock held) is waited for, and past the wait the deploy fails without running', { skip }, () => {
  const b = bench()
  try {
    const l = join(b.casa, '.bob-feeder.lock')
    const r = b.run(`( flock "${l}" sleep 4 & ) ; sleep 0.5; ${poner}`)
    assert.equal(r.rc, 1, r.out)
    assert.doesNotMatch(b.docker(), / run /)
    assert.equal(b.nuestras().length, 0)
  } finally { b.done() }
})

test('quitar_cron removes only our line; no crontab is not an error; an unreadable one is', { skip }, () => {
  const b = bench()
  try {
    assert.equal(b.run('quitar_cron').rc, 0, 'no crontab at all')
    assert.equal(b.tabla(), '', 'it does not create one')
    b.ponerTabla(`${OTRAS}*/15 * * * * algo ${MARCA}\n`)
    assert.equal(b.run('quitar_cron').rc, 0)
    assert.equal(b.tabla(), OTRAS)
    writeFileSync(join(b.falso, 'ilegible'), '')
    const r = b.run('quitar_cron')
    assert.notEqual(r.rc, 0, r.out)
    assert.match(r.out, /no pude leer el crontab/)
  } finally { b.done() }
})

test('parar_todo also takes the feeder off cron: a security failure does not come back in 15 minutes', { skip }, () => {
  const b = bench()
  try {
    b.ponerTabla(`${OTRAS}*/15 * * * * algo ${MARCA}\n`)
    const r = b.run('parar_todo')
    assert.equal(r.rc, 0, r.out)
    assert.equal(b.tabla(), OTRAS)
  } finally { b.done() }
})
