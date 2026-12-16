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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
  // docker: records each call. While «ocupado» exists a pass started by cron holds the name bob-feeder, so create and
  // run fail as docker does. «colgar» makes the pass hang; «texto» is what the pass prints.
  writeFileSync(join(falso, 'bin', 'docker'), `#!/usr/bin/env bash
echo "$*" >> "${falso}/docker.log"
case " $* " in
  *" create "*|*" run "*)
    [ -f "${falso}/ocupado" ] && { echo 'Conflict. The container name "/bob-feeder" is already in use' >&2; exit 1; } ;;
esac
case " $* " in *" run "*)
  [ -f "${falso}/texto" ] && cat "${falso}/texto"
  [ -f "${falso}/colgar" ] && exec sleep 30
  [ -f "${falso}/run-rc" ] && exit "$(cat "${falso}/run-rc")"; exit 0 ;; esac
exit 0
`)
  // timeout: the real one where there is one (the box, CI); a small stand-in on a laptop without coreutils.
  if (!spawnSync('bash', ['-c', 'command -v timeout']).stdout?.toString().trim()) {
    writeFileSync(join(falso, 'bin', 'timeout'), `#!/usr/bin/env bash
[ "$1" = -k ] && shift 2
s=$1; shift
m=$(mktemp -u)
"$@" & p=$!
( i=0; while kill -0 $p 2>/dev/null && [ $i -lt $((s * 10)) ]; do sleep 0.1; i=$((i + 1)); done
  kill -0 $p 2>/dev/null && : > "$m" && kill -9 $p 2>/dev/null ) </dev/null >/dev/null 2>&1 &
wait $p; rc=$?
[ -f "$m" ] && { rm -f "$m"; exit 124; }; exit $rc
`)
    chmodSync(join(falso, 'bin', 'timeout'), 0o755)
  }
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

  // An extra value of '__no__' removes that variable: the box's own value, from fijos.sh.
  const run = (script: string, extra: Record<string, string> = {}): Run => {
    const env: Record<string, string> = {
      PATH: `${join(falso, 'bin')}:${process.env.PATH ?? ''}`, BOB_BANCO: '1', BOB_BANCO_MARCA: marca, BOB_RAIZ: raiz,
      BOB_COMPROBAR_ATESTACION: join(dir, 'no-hay'), BOB_FIRMANTES: join(dir, 'no-hay'),
      BOB_CRON_USUARIO: userInfo().username, BOB_CRONTAB: join(falso, 'crontab'), BOB_CRON_CASA: casa,
      BOB_CRON_PATH: `${join(falso, 'bin')}:${flock ? dirname(flock) : '/usr/bin'}:/usr/bin:/bin`,
      BOB_VECINOS_TENANT: 'febor', BOB_FEEDER_DB_HOST: 'bzzz-supabase-db', BOB_ESPERA_SALUD: '1', BOB_ESPERA_CERROJO: '4',
      BOB_PASADA_MAX: '2', BOB_PASADA_GRACIA: '1', BOB_PASADA_MARGEN: '1', ...extra,
    }
    for (const [k, v] of Object.entries(env)) if (v === '__no__') delete env[k]
    const r = spawnSync('bash', ['-c',
      `. "$1/lib.sh" && componente feeder && BOB_AISLAMIENTO="$2/aislamiento" && ${script}`, '_', CAJA, falso], {
      env: env as unknown as NodeJS.ProcessEnv, encoding: 'utf8',
    })
    return { rc: r.status, out: (r.stdout + r.stderr).trim() }
  }
  const tabla = () => existsSync(join(falso, 'tabla')) ? readFileSync(join(falso, 'tabla'), 'utf8') : ''
  const docker = () => existsSync(join(falso, 'docker.log')) ? readFileSync(join(falso, 'docker.log'), 'utf8') : ''
  const nuestras = () => tabla().split('\n').filter((l) => l.includes(MARCA))
  return {
    dir, raiz, casa, falso, run, tabla, docker, nuestras, marca,
    ponerTabla: (t: string) => writeFileSync(join(falso, 'tabla'), t),
    salida: (rc: number) => writeFileSync(join(falso, 'run-rc'), String(rc)),
    poner: (f: string, t = '') => writeFileSync(join(falso, f), t),
    done: () => rmSync(dir, { recursive: true, force: true }),
  }
}

const ID = 'sha256:' + 'b'.repeat(64)
const poner = `poner ${ID} /opt/bob/atestaciones/x.atestacion`

test('the line: every 15 minutes, only the pass script of /opt/bob, tagged', { skip }, () => {
  const b = bench()
  try {
    const r = b.run('linea_cron')
    assert.equal(r.rc, 0, r.out)
    const lineas = r.out.split('\n')
    assert.equal(lineas.length, 1, `one line, got: ${r.out}`)
    const l = lineas[0]
    assert.ok(l.startsWith('*/15 * * * * PATH='), l)
    assert.ok(l.endsWith(` ${join(CAJA, 'pasada-feeder.sh')} ${MARCA}`), l)
    // P5's 19 Nov objection to a host timer: one more reader of bob/app.env. This one names no secret.
    assert.doesNotMatch(l, /secrets|app\.env|feeder\.env|migrador|CLAVE/)
    assert.doesNotMatch(l, /%/, '% is a newline in a crontab')
  } finally { b.done() }
})

test('the pass script: only docker compose run (and rm after a timeout), and it reads no secret', () => {
  const t = readFileSync(join(CAJA, 'pasada-feeder.sh'), 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
  assert.doesNotMatch(t, /secrets|app\.env|feeder\.env|migrador/)
  assert.deepEqual([...new Set(t.match(/\bdocker [a-z]+/g))].sort(), ['docker compose', 'docker rm'])
  assert.match(t, /run --rm -T --name bob-feeder bob-feeder/)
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

test('a cron pass that holds the name bob-feeder is waited for: rm and create come after it, under the same lock', { skip }, () => {
  const b = bench()
  try {
    const l = join(b.casa, '.bob-feeder.lock')
    b.ponerTabla(`${OTRAS}*/15 * * * * algo ${MARCA}\n`)
    const r = b.run(`( flock "${l}" sh -c ': > "${b.falso}/ocupado"; sleep 2; rm -f "${b.falso}/ocupado"' & ) ; sleep 0.5; ${poner}`,
      { BOB_ESPERA_CERROJO: '15' })
    assert.equal(r.rc, 0, r.out)
    assert.equal(b.nuestras().length, 1, b.tabla())
  } finally { b.done() }
})

test('past the bounded wait for the lock nothing is touched: no rm, no create, no run, the line as it was', { skip }, () => {
  const b = bench()
  try {
    const l = join(b.casa, '.bob-feeder.lock')
    b.ponerTabla(`${OTRAS}*/15 * * * * algo ${MARCA}\n`)
    const r = b.run(`( flock "${l}" sleep 8 & ) ; sleep 0.5; ${poner}`)
    // 5: nothing was touched. deploy.sh does not fall back to the old image for it.
    assert.equal(r.rc, 5, r.out)
    assert.match(r.out, /una pasada del feeder sigue después de 4s/)
    assert.doesNotMatch(b.docker(), / (rm|create|run) /)
    assert.equal(b.nuestras().length, 1)
    assert.doesNotMatch(readFileSync(join(b.raiz, '.env'), 'utf8'), /BOB_FEEDER_IMAGEN/)
  } finally { b.done() }
})

test('a hung pass is cut by timeout and its container removed', { skip }, () => {
  const b = bench()
  try {
    b.poner('colgar')
    const t0 = Date.now()
    const r = b.run(poner, { BOB_PASADA_MAX: '1' })
    assert.equal(r.rc, 1, r.out)
    assert.ok(Date.now() - t0 < 20000, 'it did not wait for the hung pass')
    assert.match(b.docker(), /rm -f bob-feeder/)
    assert.equal(b.nuestras().length, 0)
  } finally { b.done() }
})

test('a failed feeder pass reports and leaves bob-web up; for bob-web it still stops everything', { skip }, () => {
  const b = bench()
  try {
    b.ponerTabla(OTRAS)
    const r = b.run('fallo_sin_sanar "la pasada salió con 1"')
    assert.match(r.out, /^fallo: la pasada salió con 1; bob-web no se toca/m, r.out)
    assert.match(r.out, /sin línea del feeder en el crontab/)
    assert.doesNotMatch(b.docker(), / stop/, 'it must not stop bob-web')
    const w = b.run('componente web && fallo_sin_sanar "no quedó sana"')
    assert.match(w.out, /todo lo de BOb queda parado/, w.out)
    assert.match(b.docker(), / stop/)
  } finally { b.done() }
})

test('the cron log: past 5 MB it keeps a 1 MB tail, mode 600, and a password the pass prints is struck out', { skip }, () => {
  const b = bench()
  try {
    const reg = join(b.casa, 'bob-feeder.log')
    writeFileSync(reg, 'x'.repeat(6 * 1024 * 1024), { mode: 0o644 })
    b.poner('texto', '{"event":"fatal","message":"connect postgresql://bob_feeder:s3cr3t-1@bzzz-supabase-db:5432/postgres"}\n' +
      'BOB_FEEDER_CLAVE=s3cr3t-2\npassword=s3cr3t-3 host=x\n')
    const r = b.run(`env -i HOME="${b.casa}" PATH="$BOB_CRON_PATH" BOB_BANCO=1 BOB_BANCO_MARCA="$BOB_BANCO_MARCA" BOB_RAIZ="$BOB_RAIZ" "${join(CAJA, 'pasada-feeder.sh')}"`)
    assert.equal(r.rc, 0, r.out)
    const t = readFileSync(reg, 'utf8')
    assert.ok(t.length <= 1024 * 1024 + 4096, `the log is ${t.length} bytes`)
    assert.doesNotMatch(t, /s3cr3t/)
    assert.match(t, /bob_feeder:\*\*\*@bzzz-supabase-db/)
    assert.equal(statSync(reg).mode & 0o777, 0o600)
  } finally { b.done() }
})

test('caja.env, which compose hands bob-web and the feeder by env_file, holds only documented keys and no secret', { skip }, () => {
  const b = bench()
  try {
    const f = join(b.raiz, 'config', 'caja.env')
    mkdirSync(join(b.raiz, 'config'), { recursive: true })
    const base = 'BOB_ORG_ID=00000000-0000-4000-8000-00000000b0b0\nBOB_GOTRUE_URL=http://bzzz-supabase-auth:9999\n' +
      'BOB_DB_HOST=bzzz-supabase-db\nBOB_PORTAL_URL=https://portal.example.test\n'
    const ok = (t: string, what: string) => { writeFileSync(f, t); const r = b.run('comprobar_caja_env && echo aceptado'); assert.match(r.out, /aceptado$/, `${what}: ${r.out}`) }
    const no = (t: string, what: string) => { writeFileSync(f, t); const r = b.run('comprobar_caja_env && echo aceptado'); assert.equal(r.rc, 2, `${what}: ${r.out}`); assert.match(r.out, /^no-empieza: .*caja\.env/m) }
    ok(base, 'the four keys of the runbook')
    ok(`# comentario\n\n${base}BOB_DB_PORT=5432\nBOB_DB_NAME=postgres\nBOB_PROXY_HOPS=1\nBOB_VECINOS_TENANT=febor\nBOB_TIMEZONE=America/Bogota\n`, 'with the optional ones')
    no(`${base}BOB_APP_CLAVE=x\n`, 'a password')
    no(`${base}BOB_DATABASE_URL=postgresql://bob_app:x@h/db\n`, 'a DSN')
    no(`${base}SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi\n`, 'a token')
    no(base.replace('http://bzzz-supabase-auth', 'http://u:clave@bzzz-supabase-auth'), 'a URL with a password in an allowed key')
    no(`${base}BOB_PORTAL_URL=https://x/?token=abc\n`, 'a token in a parameter')
    no(`${base}esto no es KEY=VALUE\n`, 'a line that is not KEY=VALUE')
  } finally { b.done() }
})

test('rollback.sh --feeder takes the line off cron first, even when it then does not start', { skip }, () => {
  const b = bench()
  try {
    b.ponerTabla(`${OTRAS}*/15 * * * * algo ${MARCA}\n`)
    mkdirSync(join(b.raiz, 'config'), { recursive: true })
    writeFileSync(join(b.raiz, 'config', 'caja.env'), 'BOB_DB_HOST=bzzz-supabase-db\nBOB_VECINOS_TENANT=febor\n')
    writeFileSync(join(b.raiz, 'secrets', 'app.env'), 'X=1\n', { mode: 0o600 })
    chmodSync(join(b.raiz, 'secrets'), 0o700)
    const r = b.run(`"${join(CAJA, 'rollback.sh')}" --feeder`)
    assert.equal(r.rc, 2, r.out)
    assert.match(r.out, /no-empieza: no hay BOB_FEEDER_IMAGEN_ANTERIOR/)
    assert.equal(b.tabla(), OTRAS)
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

test('the lock wait is longer than a pass can last: timeout, plus the kill grace, plus a margin; never below it', { skip }, () => {
  const b = bench()
  try {
    const caja = '__no__'
    const r = b.run('echo "$BOB_ESPERA_CERROJO $BOB_PASADA_MAX $BOB_PASADA_GRACIA $BOB_PASADA_MARGEN"',
      { BOB_PASADA_MAX: caja, BOB_PASADA_GRACIA: caja, BOB_PASADA_MARGEN: caja, BOB_ESPERA_CERROJO: caja })
    const [espera, max, gracia, margen] = r.out.split('\n')[0].split(' ').map(Number)
    assert.equal(max, 600, r.out)
    assert.ok(gracia > 0 && margen > 0, r.out)
    assert.ok(espera >= max + gracia + margen, `lock wait ${espera} <= ${max} + ${gracia} + ${margen}`)
    const bajo = b.run('echo "$BOB_ESPERA_CERROJO"',
      { BOB_PASADA_MAX: caja, BOB_PASADA_GRACIA: caja, BOB_PASADA_MARGEN: caja, BOB_ESPERA_CERROJO: '5' })
    assert.equal(Number(bajo.out.split('\n')[0]), max + gracia + margen, `a short wait is raised: ${bajo.out}`)
    // The script cuts at the same numbers.
    assert.match(readFileSync(join(CAJA, 'pasada-feeder.sh'), 'utf8'), /timeout -k "\$BOB_PASADA_GRACIA" "\$BOB_PASADA_MAX"/)
  } finally { b.done() }
})

test('deploy.sh and rollback.sh do not fall back to the old image when the lock wait runs out (rc 5)', () => {
  for (const f of ['deploy.sh', 'rollback.sh']) {
    const t = readFileSync(join(CAJA, f), 'utf8')
    assert.match(t, /^\s*5\) echo "fallo: .*no se tocó nada/m, `${f} has no case for 5`)
  }
})

test('a lock that cannot be opened is said plainly, by deploy.sh and by the cron pass', { skip }, () => {
  const b = bench()
  try {
    mkdirSync(join(b.casa, '.bob-feeder.lock'))
    const r = b.run(poner)
    assert.equal(r.rc, 5, r.out)
    assert.match(r.out, /no pude abrir el cerrojo .*\.bob-feeder\.lock/)
    const c = b.run(`env -i HOME="${b.casa}" PATH="$BOB_CRON_PATH" BOB_BANCO=1 BOB_BANCO_MARCA="$BOB_BANCO_MARCA" BOB_RAIZ="$BOB_RAIZ" "${join(CAJA, 'pasada-feeder.sh')}"`)
    assert.equal(c.rc, 1, c.out)
    assert.match(readFileSync(join(b.casa, 'bob-feeder.log'), 'utf8'), /no pude abrir el cerrojo/)
    assert.doesNotMatch(b.docker(), / run /)
  } finally { b.done() }
})

test('exit 137 is logged as killed (out of memory or SIGKILL), not as a timeout', { skip }, () => {
  const b = bench()
  try {
    b.salida(137)
    const c = b.run(`env -i HOME="${b.casa}" PATH="$BOB_CRON_PATH" BOB_BANCO=1 BOB_BANCO_MARCA="$BOB_BANCO_MARCA" BOB_RAIZ="$BOB_RAIZ" "${join(CAJA, 'pasada-feeder.sh')}"`)
    assert.equal(c.rc, 137, c.out)
    const t = readFileSync(join(b.casa, 'bob-feeder.log'), 'utf8')
    assert.match(t, /"event":"pasada_matada"/)
    assert.doesNotMatch(t, /pasada_cortada/)
  } finally { b.done() }
})

// What the pass prints goes through `tachar` before the log. On the key name, any case, for password, passwd, pwd,
// secret, token, key, clave and authorization; quoted, unquoted, JSON and YAML; DSN userinfo up to the last @.
const TACHAR: [string, string][] = [
  ['{"event":"fatal","password":"s3cr3t"}', '{"event":"fatal","password":"***"}'],
  ['{"db_password": "s3 cr\\"3t", "step": 2}', '{"db_password": "***", "step": 2}'],
  ['password: s3cr3t', 'password: ***'],
  ['  Password:  s3cr3t', '  Password:  ***'],
  ['password="s3cr3t" host=x', 'password="***" host=x'],
  ["password='s3 cr3t' host=x", "password='***' host=x"],
  ['PASSWD=s3cr3t', 'PASSWD=***'],
  ['pwd=s3cr3t', 'pwd=***'],
  ['Authorization: Bearer eyJabc.def-ghi', 'Authorization: ***'],
  ['sent Bearer eyJabc.def-ghi to x', 'sent Bearer *** to x'],
  ['SUPABASE_SERVICE_ROLE_KEY=eyJs3cr3t', 'SUPABASE_SERVICE_ROLE_KEY=***'],
  ['api_key=s3cr3t&x=1', 'api_key=***&x=1'],
  ['Secret=s3cr3t', 'Secret=***'],
  ['Token=s3cr3t', 'Token=***'],
  ['ToKeN: s3cr3t', 'ToKeN: ***'],
  ['BOB_FEEDER_CLAVE=s3cr3t', 'BOB_FEEDER_CLAVE=***'],
  ['connect postgresql://bob_feeder:s3cr3t@bzzz-supabase-db:5432/postgres', 'connect postgresql://bob_feeder:***@bzzz-supabase-db:5432/postgres'],
  ['postgresql://bob_feeder:s3@cr@3t@bzzz-supabase-db/postgres', 'postgresql://bob_feeder:***@bzzz-supabase-db/postgres'],
  ['{"message":"to postgresql://u:p@ss@h:5432/db failed"}', '{"message":"to postgresql://u:***@h:5432/db failed"}'],
  // What must stay readable.
  ['{"event":"step_done","step":1,"of":3}', '{"event":"step_done","step":1,"of":3}'],
  ['{"event":"warning","source_key":"voice","message":"source voice is in no channel"}', '{"event":"warning","source_key":"voice","message":"source voice is in no channel"}'],
  ['https://bzzz-vecinos:8443/v1/bob/eventos', 'https://bzzz-vecinos:8443/v1/bob/eventos'],
]

test('tachar strikes out every form of a secret and leaves the rest of the line', { skip }, () => {
  const b = bench()
  try {
    b.poner('texto', TACHAR.map(([e]) => e).join('\n') + '\n')
    const c = b.run(`env -i HOME="${b.casa}" PATH="$BOB_CRON_PATH" BOB_BANCO=1 BOB_BANCO_MARCA="$BOB_BANCO_MARCA" BOB_RAIZ="$BOB_RAIZ" "${join(CAJA, 'pasada-feeder.sh')}"`)
    assert.equal(c.rc, 0, c.out)
    const t = readFileSync(join(b.casa, 'bob-feeder.log'), 'utf8')
    for (const [entra, sale] of TACHAR) assert.ok(t.includes(`${sale}\n`), `«${entra}» should come out as «${sale}»; the log:\n${t}`)
    assert.doesNotMatch(t, /s3|cr3t|eyJabc/)
  } finally { b.done() }
})
