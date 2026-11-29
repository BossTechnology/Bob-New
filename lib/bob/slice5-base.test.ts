// The web reads and writes the base of BOb-engine at d235954 or later: Slice 5
// with its review fixes (F-52 to F-55, F-58, F-59). This names what is missing
// when the pinned commit (BOB_ENGINE_REF in .github/workflows/ci.yml) is older,
// instead of a dozen failures that say "function does not exist".
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'

const URL = process.env.BOB_TEST_DATABASE_URL
const skip = URL ? false : 'BOB_TEST_DATABASE_URL not set'
const pool = URL ? new pg.Pool({ connectionString: URL, max: 1 }) : null
after(async () => { await pool?.end() })

const one = async (sql: string) => (await pool!.query(sql)).rows[0]

test('the base has the Slice 5 read functions, executable by bob_app', { skip }, async () => {
  const r = await one(`
    SELECT to_regprocedure('bob.bob_threshold_status(uuid, uuid[], timestamptz, timestamptz)') IS NOT NULL AS status,
           to_regprocedure('bob.bob_effective_durations(bob.threshold_configs)') IS NOT NULL AS effective,
           to_regprocedure('bob.bob_default_cooldown_seconds()') IS NOT NULL AS defaults`)
  assert.deepEqual(r, { status: true, effective: true, defaults: true }, 'BOb-engine is older than Slice 5')
  const x = await one(`SELECT has_function_privilege('bob_app', 'bob.bob_threshold_status(uuid, uuid[], timestamptz, timestamptz)', 'EXECUTE') AS app`)
  assert.equal(x.app, true)
})

test('the base keeps the limits the screens show instead of repeating (floors, F-54, F-59)', { skip }, async () => {
  const { rows } = await pool!.query(`
    SELECT conname FROM pg_constraint WHERE conrelid = 'bob.threshold_configs'::regclass AND contype = 'c'`)
  const names = rows.map((r) => r.conname)
  for (const n of ['threshold_configs_cooldown_floor', 'threshold_configs_escalation_floor', 'threshold_configs_peak_windows_shape']) {
    assert.ok(names.includes(n), `${n} missing: pin BOb-engine at d235954 or later`)
  }
  const t = await one(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = 'bob.threshold_configs'::regclass AND tgname = 'trg_threshold_bounds_check'`)
  assert.equal(t.n, 1, 'F-59 trigger missing')
  const idx = await one(`SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'bob' AND indexname = 'threshold_configs_scope_key'`)
  assert.equal(idx.n, 1, 'F-48 index missing')
})

test('alerts are written by the owner alone (F-53): bob_app holds only SELECT on alert_log', { skip }, async () => {
  const r = await one(`
    SELECT has_table_privilege('bob_app', 'bob.alert_log', 'SELECT') AS sel,
           has_table_privilege('bob_app', 'bob.alert_log', 'INSERT') AS ins,
           has_table_privilege('bob_app', 'bob.alert_log', 'UPDATE') AS upd,
           has_table_privilege('bob_app', 'bob.alert_log', 'DELETE') AS del`)
  assert.deepEqual(r, { sel: true, ins: false, upd: false, del: false })
})
