// The timer that runs bob.bob_evaluate on the box (BOb-engine #101, ADR 0004), as deploy/caja/evaluador packages it.
//
// The three files are BOb-engine's scripts/caja/, byte for byte, at the commit the CI pins (BOB_FEEDER_ENGINE_REF):
// nothing here is edited by hand. A file that drifts from the engine's fails, and so does one the engine has and the
// package lacks. Where the engine's copy lives: BOB_EVALUADOR_DIR names the folder, else
// BOB_ENGINE_DIR/scripts/caja, else engine-feeder/scripts/caja (the CI checks it out there). In CI a missing folder
// fails; on a laptop it is skipped.
//
// The rest needs no engine: the paths the units use are the ones docs/caja/instalar-y-volver-atras.md tells Henry
// to install, the script is executable, and no file carries a secret.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../../', import.meta.url).pathname
const PKG = join(ROOT, 'deploy/caja/evaluador')
const DOC = join(ROOT, 'docs/caja/instalar-y-volver-atras.md')
const ENGINE = process.env.BOB_EVALUADOR_DIR
  ?? join(process.env.BOB_ENGINE_DIR ?? join(ROOT, 'engine-feeder'), 'scripts/caja')
const FILES = ['evaluar-bob.sh', 'bob-evaluar.service', 'bob-evaluar.timer']
const skip = !process.env.CI && !existsSync(ENGINE) ? `no ${ENGINE}: set BOB_EVALUADOR_DIR or BOB_ENGINE_DIR` : false

test('the package is BOb-engine scripts/caja at the pinned commit, byte for byte', { skip }, () => {
  assert.ok(existsSync(ENGINE), `no ${ENGINE}: the CI checks out BOb-engine scripts/caja at BOB_FEEDER_ENGINE_REF`)
  const engine = readdirSync(ENGINE).sort()
  assert.deepEqual(readdirSync(PKG).sort(), engine, 'deploy/caja/evaluador and the engine list different files')
  for (const f of engine) {
    assert.ok(readFileSync(join(PKG, f)).equals(readFileSync(join(ENGINE, f))), `${f} differs from BOb-engine's: copy it again`)
  }
})

test('the package has the script and the two units, and the script is executable', () => {
  assert.deepEqual(readdirSync(PKG).sort(), [...FILES].sort())
  assert.ok((statSync(join(PKG, 'evaluar-bob.sh')).mode & 0o111) !== 0, 'evaluar-bob.sh is not executable')
})

test('the units use the paths the runbook installs, and the credential arrives only by LoadCredential', () => {
  const service = readFileSync(join(PKG, 'bob-evaluar.service'), 'utf8')
  const doc = readFileSync(DOC, 'utf8')
  assert.match(service, /^ExecStart=\/opt\/bob\/bin\/evaluar-bob\.sh \/opt\/bob\/config\/evaluar\.env$/m)
  assert.match(service, /^LoadCredential=evaluador\.env:\/opt\/bob\/secrets\/evaluador\.env$/m)
  assert.doesNotMatch(service, /^(Environment|EnvironmentFile)=/m)
  assert.match(readFileSync(join(PKG, 'bob-evaluar.timer'), 'utf8'), /^Unit=bob-evaluar\.service$/m)
  for (const path of ['/opt/bob/bin/evaluar-bob.sh', '/opt/bob/config/evaluar.env', '/opt/bob/secrets/evaluador.env',
    '/etc/systemd/system/bob-evaluar.service', '/etc/systemd/system/bob-evaluar.timer',
    'systemctl enable --now bob-evaluar.timer', 'systemctl disable --now bob-evaluar.timer']) {
    assert.ok(doc.includes(path), `the runbook does not say ${path}`)
  }
})

test('no file of the package carries a secret: only the names of the keys', () => {
  for (const f of FILES) {
    const text = readFileSync(join(PKG, f), 'utf8')
    assert.doesNotMatch(text, /EVALUADOR_CLAVE=\S/, f)
    assert.doesNotMatch(text, /postgres(ql)?:\/\/[^\s'"]*:[^\s'"]*@/, f)
    assert.doesNotMatch(text, /BOB_ORG_ID=[0-9a-f]{8}-/, f)
  }
})
