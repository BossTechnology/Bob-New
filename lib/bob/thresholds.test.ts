import { aCampo, cifraLimite, deCampo, ventanasTexto,
} from './thresholds.ts'
// Slice 5 on the web (BOb-engine docs/slice-5-thresholds.md): what the
// threshold and alert screens decide with no database. The limits are the
// database's (floors of 300 s, the trigger_level side, the shape of
// peak_windows): nothing here repeats them, and a refusal from the base reaches
// the screen as the base said it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  alertKind, bucketEnd, clearsAtBucketEnd, dbRefusal, durationLabel, intentionReasonText, metricLabel,
  parseDuration, parseLevelBody, parseThresholdBody, statusPaint, subjectStatuses, thresholdPatch, type StatusRow,
} from './thresholds.ts'

const CH = '11111111-1111-4111-8111-111111111111'
const T = '22222222-2222-4222-8222-222222222222'

const row = (over: Partial<StatusRow>): StatusRow => ({
  threshold_id: T, subject_key: `${T}:${CH}:user`, channel_id: CH, metric: 'resolved', actor_type: 'user',
  bucket_start: new Date('2026-11-18T14:00:00Z'), status: 'ok', side: null, bound: null, value: 3,
  severity: null, proximity_pct: null, sealed: true, in_peak_window: false, reasons: [], ...over,
})

// ── The bucket's clock (spec §7): never now() ───────────────────────────────

test('a bucket ends 300 s after it starts, and a duration clears at a bucket end', () => {
  assert.equal(bucketEnd(new Date('2026-11-18T14:00:00Z')).toISOString(), '2026-11-18T14:05:00.000Z')
  // fired in the bucket that ended 14:05, cooldown 1800 s: the bucket ending at 14:35 is the first that can fire again
  assert.equal(clearsAtBucketEnd(new Date('2026-11-18T14:05:00Z'), 1800).toISOString(), '2026-11-18T14:35:00.000Z')
  // a duration that is not a whole number of buckets waits for the next bucket end (>=, on bucket time)
  assert.equal(clearsAtBucketEnd(new Date('2026-11-18T14:05:00Z'), 301).toISOString(), '2026-11-18T14:15:00.000Z')
})

// ── What the status paints (spec §5): proximity is the screen's, never an alert ─

test('a breach paints its severity; a threshold with no response still paints red', () => {
  assert.deepEqual(statusPaint(row({ status: 'breach', severity: 'critical', side: 'upper', bound: 10, value: 13 }), 'technical').tone, 'critical')
  assert.deepEqual(statusPaint(row({ status: 'breach', severity: 'warning', side: 'upper', bound: 10, value: 11 }), 'viewer').tone, 'warning')
})

test('near is shown at 20 % and at 10 %, and says it writes no alert', () => {
  const p20 = statusPaint(row({ status: 'near', proximity_pct: 20, side: 'upper', bound: 10, value: 8.5 }), 'technical')
  const p10 = statusPaint(row({ status: 'near', proximity_pct: 10, side: 'upper', bound: 10, value: 9.5 }), 'technical')
  assert.equal(p20.tone, 'near')
  assert.match(p20.text, /20 %/)
  assert.match(p10.text, /10 %/)
  assert.match(p10.title ?? '', /no genera alerta/i)
})

test('a cell that is not evaluated is never painted as inside the bound', () => {
  const p = statusPaint(row({ status: 'not_evaluated', value: null, reasons: ['not_observed', 'no_liveness'] }), 'technical')
  assert.equal(p.tone, 'notEvaluated')
  assert.doesNotMatch(p.text, /dentro/i)
  // the viewer reads no reason code
  const v = statusPaint(row({ status: 'not_evaluated', value: null, reasons: ['lag_not_declared'] }), 'viewer')
  assert.doesNotMatch(v.text + (v.title ?? ''), /lag_not_declared|lag_seconds/)
})

test('peak window and unsupported observed mode say so', () => {
  const peak = statusPaint(row({ status: 'ok', in_peak_window: true, reasons: ['suppressed_peak_window'] }), 'technical')
  assert.match(peak.title ?? '', /ventana pico/i)
  const obs = statusPaint(row({ status: 'not_evaluated', reasons: ['peak_observed_unsupported'] }), 'technical')
  assert.match(obs.text + (obs.title ?? ''), /pico observado/i)
})

test('a subject shows its latest bucket, and its last evaluated one when the latest is absent', () => {
  const b = (min: number, over: Partial<StatusRow>) => row({ bucket_start: new Date(Date.UTC(2026, 10, 18, 14, min)), ...over })
  const rows = [
    b(0, { status: 'ok' }),
    b(5, { status: 'breach', severity: 'warning', side: 'upper', bound: 10, value: 12 }),
    b(10, { status: 'not_evaluated', value: null, reasons: ['not_observed'] }),
    row({ subject_key: 'otro', channel_id: '33333333-3333-4333-8333-333333333333', bucket_start: new Date('2026-11-18T14:00:00Z'), status: 'ok' }),
  ]
  const s = subjectStatuses(rows)
  assert.equal(s.length, 2)
  const first = s.find((x) => x.subject_key === rows[0].subject_key)!
  assert.equal(first.latest.status, 'not_evaluated')
  // absent is not zero and does not end a breach: the last evaluated bucket is still the breach
  assert.equal(first.lastEvaluated?.status, 'breach')
})

// ── Form to patch: types only. The limits are the base's ────────────────────

test('a blank duration inherits (null); a number goes as it is, even under the floor', () => {
  assert.deepEqual(parseDuration(''), { ok: true, value: null })
  assert.deepEqual(parseDuration('  '), { ok: true, value: null })
  assert.deepEqual(parseDuration('1800'), { ok: true, value: 1800 })
  // 299 is the base's to refuse (CHECK >= 300), not this form's
  assert.deepEqual(parseDuration('299'), { ok: true, value: 299 })
  assert.equal(parseDuration('abc').ok, false)
  assert.equal(parseDuration('12.5').ok, false)
})

test('the patch carries bounds, durations and windows, and invents no limit', () => {
  const r = thresholdPatch({
    upper: '12', lower: '', peak_mode: 'manual', windows: [{ start: '09:00', end: '11:00' }],
    cooldown: '299', escalation: '', dwell: '600',
  })
  assert.deepEqual(r, {
    ok: true,
    patch: {
      upper_bound: 12, lower_bound: null, peak_mode: 'manual', peak_windows: [{ start: '09:00', end: '11:00' }],
      cooldown_seconds: 299, escalation_after_seconds: null, recovery_dwell_seconds: 600,
    },
  })
})

test('a window is sent as written: a malformed time is the base\'s CHECK (F-54), not the form\'s', () => {
  const r = thresholdPatch({
    upper: '', lower: '', peak_mode: 'manual', windows: [{ start: '9am', end: '25:99' }],
    cooldown: '', escalation: '', dwell: '',
  })
  assert.equal(r.ok, true)
  if (r.ok) assert.deepEqual(r.patch.peak_windows, [{ start: '9am', end: '25:99' }])
})

test('text that is not a number is refused before it reaches the base', () => {
  const r = thresholdPatch({ upper: 'diez', lower: '', peak_mode: 'off', windows: [], cooldown: '', escalation: '', dwell: '' })
  assert.equal(r.ok, false)
})

test('durations read in minutes and hours, and say which ones are inherited', () => {
  assert.equal(durationLabel(300), '5 min')
  assert.equal(durationLabel(1800), '30 min')
  assert.equal(durationLabel(7200), '2 h')
  assert.equal(durationLabel(301), '301 s')
})

// ── The base's refusal reaches the screen as the base said it ───────────────

test('a check violation shows the base\'s own message', () => {
  const e = Object.assign(new Error('trigger_level 5 is inside the bounds of threshold abc (1 to 10)'), { code: '23514' })
  assert.deepEqual(dbRefusal(e), { status: 422, error: 'trigger_level 5 is inside the bounds of threshold abc (1 to 10)' })
  const c = Object.assign(new Error('new row for relation "threshold_configs" violates check constraint "threshold_configs_cooldown_floor"'), { code: '23514' })
  assert.match(dbRefusal(c)!.error, /threshold_configs_cooldown_floor/)
})

test('only a refusal of a rule is shown: a connection or an unknown failure is not', () => {
  assert.equal(dbRefusal(Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' })), null)
  assert.equal(dbRefusal(Object.assign(new Error('password authentication failed for user "bob_app"'), { code: '28P01' })), null)
  assert.equal(dbRefusal(new Error('boom')), null)
})

test('a permission refusal is a 403 that names nothing', () => {
  assert.deepEqual(dbRefusal(Object.assign(new Error('permission denied for table alert_log'), { code: '42501' })),
    { status: 403, error: 'Forbidden' })
})

// ── The alert kinds ─────────────────────────────────────────────────────────

test('alert types map to the four kinds of the screen', () => {
  assert.equal(alertKind('upper', false), 'fired')
  assert.equal(alertKind('lower', false), 'fired')
  assert.equal(alertKind('escalation', false), 'escalated')
  assert.equal(alertKind('recovery', false), 'recovered')
  // an alert whose intention the limits refused is suppressed, whatever its type
  assert.equal(alertKind('upper', true), 'suppressed')
  assert.equal(alertKind('keyword', false), 'other')
})

// ── Words ───────────────────────────────────────────────────────────────────

test('a metric reads by its name; the viewer never gets a code it has no name for', () => {
  assert.equal(metricLabel('resolved', 'viewer'), 'Resueltos')
  assert.equal(metricLabel('health_errors', 'technical'), 'Errores del canal · health_errors')
  assert.equal(metricLabel('res', 'technical'), 'res')
  assert.equal(metricLabel('res', 'viewer'), 'Otra métrica')
})

test('every refusal of the limits says why in words, and an unknown one is shown as it is', () => {
  for (const r of ['rate_limit_per_hour', 'invocation_cap_daily', 'concurrency_limit', 'binding_unverified',
    'binding_failed', 'binding_stale', 'binding_disabled']) {
    assert.notEqual(intentionReasonText(r), r, r)
  }
  assert.equal(intentionReasonText('something_new'), 'something_new')
})

// ── The bodies the routes accept: shape only ────────────────────────────────

test('a threshold body is the form as strings; a wrong shape is refused, a wrong value is not its business', () => {
  const ok = parseThresholdBody({ upper: '12', lower: '', peak_mode: 'manual', windows: [{ start: '9am', end: '10:00' }], cooldown: '299', escalation: '', dwell: '' })
  assert.equal(ok.ok, true)
  if (ok.ok) assert.equal(ok.patch.cooldown_seconds, 299)
  for (const bad of [null, 'x', [], { upper: 12 }, { upper: '', lower: '', peak_mode: 'off', windows: 'no', cooldown: '', escalation: '', dwell: '' },
    { upper: '', lower: '', peak_mode: 'off', windows: [{ start: 9, end: 10 }], cooldown: '', escalation: '', dwell: '' },
    { upper: '', lower: '', peak_mode: 'off', windows: [], cooldown: '', escalation: '', dwell: '', extra: 1 }]) {
    assert.equal(parseThresholdBody(bad).ok, false, JSON.stringify(bad))
  }
})

test('a level body carries two fields as text; blank is none', () => {
  assert.deepEqual(parseLevelBody({ trigger_level: '15', sustained_for: '600' }), { ok: true, level: { trigger_level: 15, sustained_for_seconds: 600 } })
  assert.deepEqual(parseLevelBody({ trigger_level: '', sustained_for: '' }), { ok: true, level: { trigger_level: null, sustained_for_seconds: null } })
  assert.deepEqual(parseLevelBody({ trigger_level: '1', sustained_for: '299' }), { ok: true, level: { trigger_level: 1, sustained_for_seconds: 299 } })
  assert.equal(parseLevelBody({ trigger_level: 'x', sustained_for: '' }).ok, false)
  assert.equal(parseLevelBody(null).ok, false)
})

test('a duration limit is typed in minutes and stored in seconds', () => {
  assert.equal(deCampo('5', true), '300')
  assert.equal(deCampo('0.1', true), '6')
  assert.equal(deCampo('', true), '')
  assert.equal(deCampo('abc', true), 'abc')
  assert.equal(deCampo('5', false), '5')
  assert.equal(aCampo(150, true), '2.5')
  assert.equal(aCampo(null, true), '')
  assert.equal(cifraLimite(90, true), '1.5 min')
  assert.equal(cifraLimite(12, false), '12')
  assert.equal(cifraLimite(null, true), '—')
})

const form = { upper: '', lower: '', peak_mode: 'manual', cooldown: '', escalation: '', dwell: '' }

test('a window keeps its days and the threshold its time zone (BOB-50 3.5)', () => {
  const r = parseThresholdBody({ ...form, timezone: 'America/Bogota', windows: [{ start: '09:00', end: '11:00', days: [1, 2, 3] }, { start: '14:00', end: '16:00' }] })
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.equal(r.patch.peak_timezone, 'America/Bogota')
  assert.deepEqual(r.patch.peak_windows, [{ start: '09:00', end: '11:00', days: [1, 2, 3] }, { start: '14:00', end: '16:00' }])
  // Which days are valid is the base's CHECK; only the shape is read here.
  assert.equal(parseThresholdBody({ ...form, windows: [{ start: '09:00', end: '11:00', days: [9] }] }).ok, true)
  for (const bad of [{ timezone: 5, windows: [] }, { windows: [{ start: '09:00', end: '11:00', days: 'weekdays' }] }, { windows: [{ start: '09:00', end: '11:00', days: ['1'] }] }]) {
    assert.equal(parseThresholdBody({ ...form, ...bad }).ok, false, JSON.stringify(bad))
  }
  // With no time zone in the body, none is written: the stored one stays.
  const sin = parseThresholdBody({ ...form, windows: [] })
  assert.equal(sin.ok && 'peak_timezone' in sin.patch, false)
})

test('windows are said with their days and their zone', () => {
  const w = (days?: number[]) => ({ start: '09:00', end: '11:00', days })
  assert.equal(ventanasTexto([w()], 'UTC'), '09:00–11:00 UTC')
  assert.equal(ventanasTexto([w([1, 2, 3, 4, 5])], 'America/Bogota'), '09:00–11:00 (Lun a Vie) America/Bogota')
  assert.equal(ventanasTexto([w([1, 3]), w([1, 2, 3, 4, 5, 6, 7])], null), '09:00–11:00 (Lun, Mié), 09:00–11:00 UTC')
  // An old row of the simulator may hold a word here; the engine before 3.5 ignores it.
  assert.equal(ventanasTexto([{ start: '09:00', end: '11:00', days: 'weekdays' as unknown as number[] }], 'UTC'), '09:00–11:00 UTC')
})
