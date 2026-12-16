// Slice 5 on the web (BOb-engine docs/slice-5-thresholds.md): thresholds,
// cooldown, escalation and alerts. Pure: no React, no database.
//
// The rules are the database's. "Is it breaching" is bob.bob_threshold_status
// (§5), the floors of 300 s, the side of trigger_level (F-59) and the shape of
// peak_windows (F-54) are CHECKs and triggers. This file turns what the base
// says into words and what the form types into a patch; it validates nothing
// the base validates, and a refusal of the base reaches the screen as the base
// said it (dbRefusal).
//
// Two decisions of Federico that live on the screen only: proximity (within
// 20 % and within 10 % inside the bound) is painted, never written as an
// alert (§5, S8); and the clock of every duration is the bucket's, never
// now() (§7).
import { ACTOR_LABEL, BUCKET_MS, ceilToBucket, type Channel } from './matrix.ts'
import { reasonText } from './cell-state.ts'
import type { Audience } from './screen-copy.ts'

// ── The bucket's clock (§7) ──────────────────────────────────────────────────

// A bucket "ends" at bucket_start + 300 s. A duration has passed when
// end of the current bucket − reference >= duration.
export const bucketEnd = (start: Date): Date => new Date(start.getTime() + BUCKET_MS)

// The first bucket end at which a duration counted from `reference` has
// passed. With 1800 s from a bucket that ended at 14:05, 14:35.
export function clearsAtBucketEnd(reference: Date, seconds: number): Date {
  return ceilToBucket(new Date(reference.getTime() + seconds * 1000))
}

export function durationLabel(seconds: number): string {
  if (seconds % 3600 === 0) return `${seconds / 3600} h`
  if (seconds % 60 === 0) return `${seconds / 60} min`
  return `${seconds} s`
}

// ── Duration limits (BOb-engine F-103) ───────────────────────────────────────
// A metric whose cell_catalog.threshold_unit is 'seconds' is compared as an
// average in seconds. The screens read and write it in minutes.

const redondo = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

export const enMinutos = (segundos: number) => redondo(segundos / 60, 2)

// A limit, a value or a level as a screen says it.
export const cifraLimite = (n: number | null, duracion: boolean): string =>
  n === null ? '—' : duracion ? `${enMinutos(n)} min` : String(n)

// What an editor shows, and what it sends back. Text that is not a number goes
// through as typed, so the server is the one that refuses it.
export const aCampo = (n: number | null, duracion: boolean) => (n === null ? '' : String(duracion ? enMinutos(n) : n))
export function deCampo(texto: string, duracion: boolean): string {
  const t = texto.trim()
  return !duracion || t === '' || !Number.isFinite(Number(t)) ? texto : String(redondo(Number(t) * 60, 3))
}

// ── The status (§5), one row per subject and bucket ──────────────────────────

export type StatusName = 'breach' | 'near' | 'ok' | 'not_evaluated'

// One row of bob.bob_threshold_status.
export type StatusRow = {
  threshold_id: string
  subject_key: string
  channel_id: string
  metric: string
  actor_type: string | null
  bucket_start: Date
  status: StatusName
  side: 'upper' | 'lower' | null
  bound: number | null
  value: number | null
  severity: 'warning' | 'critical' | null
  proximity_pct: 10 | 20 | null
  sealed: boolean
  in_peak_window: boolean
  reasons: string[]
}

export type SubjectStatus = {
  subject_key: string
  threshold_id: string
  channel_id: string
  metric: string
  actor_type: string | null
  // The newest bucket the base answered for.
  latest: StatusRow
  // The newest bucket that was evaluated. A breached subject whose next bucket
  // is absent stays breached (§4): absent is neither a breach nor a recovery.
  lastEvaluated: StatusRow | null
}

export function subjectStatuses(rows: StatusRow[]): SubjectStatus[] {
  const by = new Map<string, StatusRow[]>()
  for (const r of rows) by.set(r.subject_key, [...(by.get(r.subject_key) ?? []), r])
  return [...by.values()].map((rs) => {
    const sorted = [...rs].sort((a, b) => b.bucket_start.getTime() - a.bucket_start.getTime())
    const latest = sorted[0]
    return {
      subject_key: latest.subject_key, threshold_id: latest.threshold_id, channel_id: latest.channel_id,
      metric: latest.metric, actor_type: latest.actor_type,
      latest, lastEvaluated: sorted.find((r) => r.status !== 'not_evaluated') ?? null,
    }
  })
}

export type StatusTone = 'critical' | 'warning' | 'near' | 'ok' | 'notEvaluated'
export type StatusPaintOut = { tone: StatusTone; text: string; title?: string }

const NOT_EVALUATED_VIEWER = 'Sin evaluar'

const EXTRA_REASON: Record<string, string> = {
  suppressed_peak_window: 'Dentro de una ventana pico: se evalúa, pero no escribe alerta.',
  peak_observed_unsupported: 'Pico observado todavía no está soportado: no se evalúa.',
  not_observed: 'Sin dato observado en este bucket: no es incumplimiento ni recuperación.',
  not_configured: 'La cifra no está configurada para los canales elegidos.',
  not_applicable: 'No aplica a este actor.',
  off_shift: 'Fuera de turno.',
  pending: 'El bucket todavía no está sellado.',
}
const reason = (code: string) => EXTRA_REASON[code] ?? reasonText(code)

export function statusPaint(r: StatusRow, a: Audience): StatusPaintOut {
  const tech = a === 'technical'
  const peak = r.in_peak_window || r.reasons.includes('suppressed_peak_window')
  const peakNote = peak ? 'Ventana pico: se evalúa, pero no escribe alerta.' : undefined
  switch (r.status) {
    case 'breach': {
      const critical = r.severity === 'critical'
      return {
        tone: critical ? 'critical' : 'warning',
        text: critical ? 'Incumplido · crítico' : 'Incumplido · advertencia',
        title: [critical ? 'Más del 20 % pasado el límite.' : 'Hasta el 20 % pasado el límite.', peakNote]
          .filter(Boolean).join('\n'),
      }
    }
    case 'near':
      return {
        tone: 'near',
        text: `Cerca del límite (≤${r.proximity_pct ?? 20} %)`,
        title: ['Proximidad: solo se pinta en pantalla, no genera alerta.', peakNote].filter(Boolean).join('\n'),
      }
    case 'ok':
      return { tone: 'ok', text: 'Dentro del límite', title: peakNote }
    default: {
      const text = tech
        ? `No evaluado: ${r.reasons.length ? reason(r.reasons.find((c) => c !== 'none_observed') ?? r.reasons[0]) : 'sin motivo'}`
        : NOT_EVALUATED_VIEWER
      // The technical reader sees every reason; the viewer none of the codes.
      return {
        tone: 'notEvaluated',
        text,
        title: tech ? r.reasons.map(reason).join('\n') || undefined
          : 'No hay un dato sellado y observado en este periodo.',
      }
    }
  }
}

// ── The form, as a patch. Types only: the limits are the base's ─────────────

export type ParsedNumber = { ok: true; value: number | null } | { ok: false; error: string }

// A blank means "inherit" (NULL, spec §1). Anything else must be a whole
// number of seconds; whether it is under the 300 s floor is the CHECK's to say.
export function parseDuration(text: string): ParsedNumber {
  const t = text.trim()
  if (t === '') return { ok: true, value: null }
  if (!/^-?\d+$/.test(t)) return { ok: false, error: 'Escribe segundos enteros, o déjalo en blanco para heredar el valor del sistema.' }
  return { ok: true, value: Number(t) }
}

export function parseBound(text: string): ParsedNumber {
  const t = text.trim()
  if (t === '') return { ok: true, value: null }
  const n = Number(t)
  if (!Number.isFinite(n)) return { ok: false, error: 'El límite tiene que ser un número.' }
  return { ok: true, value: n }
}

// `days`: ISO weekdays, 1 = Monday; absent means every day (BOb-engine 3.5).
export type PeakWindow = { start: string; end: string; days?: number[] }

export const DIAS = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [7, 'Dom']] as const

// «Lun a Vie», «Lun, Mié». Empty for every day.
function diasTexto(days: unknown): string {
  // Before 3.5 the column could hold anything under this key; only a list means days.
  if (!Array.isArray(days)) return ''
  const on = DIAS.filter(([n]) => days.includes(n))
  if (on.length === 0 || on.length === DIAS.length) return ''
  const seguidos = on.length > 2 && on[on.length - 1][0] - on[0][0] === on.length - 1
  return seguidos ? `${on[0][1]} a ${on[on.length - 1][1]}` : on.map(([, d]) => d).join(', ')
}

// The windows as a screen says them, in the zone they are read in.
export function ventanasTexto(windows: PeakWindow[], zona: string | null | undefined): string {
  const lista = windows.map((w) => {
    const d = diasTexto(w.days)
    return `${w.start}–${w.end}${d ? ` (${d})` : ''}`
  }).join(', ')
  return `${lista} ${zona || 'UTC'}`
}

export type ThresholdForm = {
  upper: string
  lower: string
  peak_mode: string
  windows: PeakWindow[]
  // Absent where the screen cannot offer it: the stored zone is left alone.
  timezone?: string
  cooldown: string
  escalation: string
  dwell: string
}

export type ThresholdPatch = {
  upper_bound: number | null
  lower_bound: number | null
  peak_mode: string
  peak_windows: PeakWindow[]
  peak_timezone?: string
  cooldown_seconds: number | null
  escalation_after_seconds: number | null
  recovery_dwell_seconds: number | null
}

const ventana = (w: PeakWindow): PeakWindow => ({ start: w.start, end: w.end, ...(w.days ? { days: w.days } : {}) })

export function thresholdPatch(f: ThresholdForm): { ok: true; patch: ThresholdPatch } | { ok: false; error: string } {
  const upper = parseBound(f.upper)
  const lower = parseBound(f.lower)
  const cooldown = parseDuration(f.cooldown)
  const escalation = parseDuration(f.escalation)
  const dwell = parseDuration(f.dwell)
  for (const p of [upper, lower, cooldown, escalation, dwell]) if (!p.ok) return { ok: false, error: p.error }
  return {
    ok: true,
    patch: {
      upper_bound: (upper as { value: number | null }).value,
      lower_bound: (lower as { value: number | null }).value,
      peak_mode: f.peak_mode,
      // As written: the shape of a window is the base's CHECK (F-54).
      peak_windows: f.windows.map(ventana),
      ...(f.timezone === undefined ? {} : { peak_timezone: f.timezone }),
      cooldown_seconds: (cooldown as { value: number | null }).value,
      escalation_after_seconds: (escalation as { value: number | null }).value,
      recovery_dwell_seconds: (dwell as { value: number | null }).value,
    },
  }
}

// ── What the base refuses ────────────────────────────────────────────────────

// "If the base refuses, the screen shows the base's error." Only a refusal of
// a rule is passed through as it came: a check violation (23514: the floors,
// the shape of peak_windows, the side of trigger_level and the bounds that
// would cross it). Those messages name a table, a constraint or a value of the
// user's own. A connection, a login or anything unknown is not shown: it can
// name a host or a role.
export type Refusal = { status: number; error: string }

export function dbRefusal(e: unknown): Refusal | null {
  const code = typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : ''
  const message = e instanceof Error ? e.message : ''
  if (code === '23514' && message) return { status: 422, error: message }
  if (code === '42501') return { status: 403, error: 'Forbidden' }
  return null
}

// ── The alerts ───────────────────────────────────────────────────────────────

export type AlertKind = 'fired' | 'escalated' | 'recovered' | 'suppressed' | 'other'

export const ALERT_KIND_LABEL: Record<AlertKind, string> = {
  fired: 'Disparada', escalated: 'Escalada', recovered: 'Recuperada', suppressed: 'Suprimida', other: 'Otra',
}

// Disparada, escalada, recuperada and suprimida. Suppressed is an alert whose
// intention the limits refused (D-31, spec §8): the alert exists and the
// intention is a row with its reason. A breach inside a peak window writes no
// alert at all (§4), so there is nothing to list.
export function alertKind(alertType: string, hasSuppressedIntention: boolean): AlertKind {
  if (hasSuppressedIntention) return 'suppressed'
  if (alertType === 'upper' || alertType === 'lower') return 'fired'
  if (alertType === 'escalation') return 'escalated'
  if (alertType === 'recovery') return 'recovered'
  return 'other'
}

// ── Words ────────────────────────────────────────────────────────────────────

const METRIC_NAME: Record<string, string> = {
  resolved: 'Resueltos', abandoned: 'Abandonados', escalations: 'Derivaciones',
  disambiguation: 'Desambiguación', hallucinations: 'Alucinaciones',
  response_time: 'Tiempo de respuesta', interaction_duration: 'Duración de interacción',
  health_latency: 'Latencia del canal', health_errors: 'Errores del canal',
  health_uptime: 'Disponibilidad del canal', health_disconnects: 'Desconexiones del canal',
  abandoned_in_queue: 'Abandonados en cola', abstained: 'Abstenciones', classifier_down: 'Clasificador caído',
  label_missing: 'Turnos sin etiqueta', handled: 'Atendidos', available: 'Disponibles',
  response_quality: 'Calidad de respuesta', orga: 'Ánimo (ORGA)', meca: 'Ánimo (MECA)',
}

// The technical reader sees the name and the code; the viewer sees a name or, for
// a code with none, «Otra métrica» (no codes for the client).
export function metricLabel(id: string, a: Audience): string {
  const name = METRIC_NAME[id]
  if (a === 'technical') return name ? `${name} · ${id}` : id
  return name ?? 'Otra métrica'
}

const INTENTION_REASON: Record<string, string> = {
  rate_limit_per_hour: 'Superó el límite de intenciones por hora.',
  invocation_cap_daily: 'Superó el tope diario de invocaciones.',
  concurrency_limit: 'Había demasiadas intenciones escritas sin drenar.',
  binding_unverified: 'El enlace de AutoBotz no está verificado.',
  binding_failed: 'La última verificación del enlace de AutoBotz falló.',
  binding_stale: 'La verificación del enlace de AutoBotz está vencida.',
  binding_disabled: 'El enlace de AutoBotz está desactivado.',
}

export const intentionReasonText = (code: string): string => INTENTION_REASON[code] ?? code

const SCOPE: Record<string, string> = { company: 'Toda la organización', metric: 'Métrica', entity: 'Canal', actor: 'Actor' }

// Whom a limit watches.
export function alcanceTexto(
  t: { scope_kind: string; scope_ref: string | null }, channels: Pick<Channel, 'id' | 'name'>[], a: Audience,
): string {
  if (t.scope_kind === 'company') return SCOPE.company
  if (t.scope_kind === 'entity') return `Canal: ${channels.find((c) => c.id === t.scope_ref)?.name ?? (a === 'technical' ? t.scope_ref : 'otro canal')}`
  if (t.scope_kind === 'actor') return `Actor: ${ACTOR_LABEL[t.scope_ref as keyof typeof ACTOR_LABEL] ?? (a === 'technical' ? t.scope_ref : '—')}`
  return SCOPE[t.scope_kind] ?? t.scope_kind
}

// ── The bodies of the write routes: shape only ───────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const THRESHOLD_KEYS = ['upper', 'lower', 'peak_mode', 'windows', 'timezone', 'cooldown', 'escalation', 'dwell']

// What the editor sends: the form's fields, as text. A body of another shape is
// a bad request. What the values mean, and whether the base accepts them, is
// not decided here.
export function parseThresholdBody(body: unknown): { ok: true; patch: ThresholdPatch } | { ok: false; error: string } {
  const bad = { ok: false, error: 'El cuerpo no es el del formulario de umbral.' } as const
  if (!isRecord(body)) return bad
  if (Object.keys(body).some((k) => !THRESHOLD_KEYS.includes(k))) return bad
  for (const k of ['upper', 'lower', 'peak_mode', 'cooldown', 'escalation', 'dwell']) if (typeof body[k] !== 'string') return bad
  const windows = body.windows
  if (!Array.isArray(windows) || windows.length > 24) return bad
  for (const w of windows) {
    if (!isRecord(w) || typeof w.start !== 'string' || typeof w.end !== 'string') return bad
    if (w.days !== undefined && (!Array.isArray(w.days) || w.days.length > 7 || w.days.some((d) => typeof d !== 'number'))) return bad
  }
  if (body.timezone !== undefined && (typeof body.timezone !== 'string' || body.timezone.length > 64)) return bad
  return thresholdPatch({
    upper: body.upper as string, lower: body.lower as string, peak_mode: body.peak_mode as string,
    windows: windows as PeakWindow[],
    timezone: body.timezone as string | undefined,
    cooldown: body.cooldown as string, escalation: body.escalation as string, dwell: body.dwell as string,
  })
}

export type ResponseLevel = { trigger_level: number | null; sustained_for_seconds: number | null }

export function parseLevelBody(body: unknown): { ok: true; level: ResponseLevel } | { ok: false; error: string } {
  if (!isRecord(body) || typeof body.trigger_level !== 'string' || typeof body.sustained_for !== 'string'
    || Object.keys(body).length !== 2) {
    return { ok: false, error: 'El cuerpo no es el del formulario de nivel.' }
  }
  const level = parseBound(body.trigger_level)
  const sustained = parseDuration(body.sustained_for)
  if (!level.ok) return { ok: false, error: level.error }
  if (!sustained.ok) return { ok: false, error: sustained.error }
  return { ok: true, level: { trigger_level: level.value, sustained_for_seconds: sustained.value } }
}
