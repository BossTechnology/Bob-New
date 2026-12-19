// BOB-50 2.3 to 2.5: the intelligence centres and their cards. Pure. Only what
// really happened is shown (RS-20), and nothing here says that anything was
// sent: BOb does not transmit yet.
import type { ActionItem } from './actions-db.ts'
import type { AlertItem } from './alerts-db.ts'
import type { DetectionRow } from './anomalies-db.ts'
import type { Audience } from './screen-copy.ts'
import { ACTOR_LABEL } from './matrix.ts'
import { ALERT_KIND_LABEL, cifraLimite, intentionReasonText, metricLabel } from './thresholds.ts'

export const CENTROS = {
  alertas: 'Inteligencia de alertas', anomalias: 'Inteligencia de anomalías', alarmas: 'Inteligencia de alarmas',
  acciones: 'Inteligencia de acciones',
} as const
export type Centro = keyof typeof CENTROS

type Search = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export function leerCentro(search: Search): { centro: Centro; filtro: string } | null {
  const c = one(search.centro)
  if (!c || !Object.hasOwn(CENTROS, c)) return null
  return { centro: c as Centro, filtro: one(search.filtro) ?? 'todas' }
}

// The URL with a centre open (one pill of it) or none; a panel closes it.
export function conCentro(consulta: string, centro: Centro | null, filtro?: string): string {
  const p = new URLSearchParams(consulta)
  for (const k of ['centro', 'filtro', 'panel', 'pestana', 'ajustes', 'alerta']) p.delete(k)
  if (centro) p.set('centro', centro)
  if (centro && filtro && filtro !== 'todas') p.set('filtro', filtro)
  const q = p.toString()
  return q ? `/?${q}` : '/'
}

// One alert's detail (before BOB-50, the /bob/alerts/:id screen) opens on top
// of whatever is open, and closing it goes back there: only `alerta` changes.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function leerAlerta(search: Search): string | null {
  const a = one(search.alerta)
  return a && UUID.test(a) ? a : null
}
export function conAlerta(consulta: string, alerta: string | null): string {
  const p = new URLSearchParams(consulta)
  p.delete('alerta')
  if (alerta) p.set('alerta', alerta)
  const q = p.toString()
  return q ? `/?${q}` : '/'
}

export type Tono = 'critica' | 'advertencia' | 'recuperada' | 'neutra'
// What «Ver detalle» opens, inside the board.
export type Destino = { alerta: string } | { ajustes: 'umbrales' }
export type Tarjeta = {
  id: string
  tono: Tono
  titulo: string
  tipo: string
  cuando: string | null
  lineas: string[]
  destino: Destino | null
}

const actor = (a: string | null) => (a ? ACTOR_LABEL[a as keyof typeof ACTOR_LABEL] ?? a : null)

// Amber under 20 % past the limit, red from there: the engine's own severity.
export function tarjetaAlerta(a: AlertItem): Tarjeta {
  const tono: Tono = a.alert_type === 'recovery' ? 'recuperada'
    : a.severity === 'critical' ? 'critica' : a.severity === 'warning' ? 'advertencia' : 'neutra'
  return {
    id: a.id,
    tono,
    titulo: metricLabel(a.metric_id, 'viewer'),
    tipo: ALERT_KIND_LABEL[a.kind],
    cuando: a.bucket_start?.toISOString() ?? null,
    lineas: [
      a.value !== null && a.threshold !== null ? `Valor ${cifraLimite(a.value, a.duration === true)} · límite ${cifraLimite(a.threshold, a.duration === true)}` : null,
      [a.channel_name, actor(a.actor_type)].filter(Boolean).join(' · ') || null,
      ...a.suppressed.map(intentionReasonText),
    ].filter((x): x is string => !!x),
    destino: { alerta: a.id },
  }
}

// What is known of an intention. «drained» left the queue; whether anything
// reached anyone, BOb does not know.
export const ESTADO_INTENCION: Record<string, string> = {
  queued: 'En cola, sin enviar',
  awaiting_approval: 'Espera aprobación',
  drained: 'Salió de la cola; sin confirmación de envío',
  suppressed: 'Suprimida por un límite',
}

export function tarjetaAccion(x: ActionItem): Tarjeta {
  return {
    id: x.id,
    tono: 'neutra',
    titulo: metricLabel(x.metric_id, 'viewer'),
    tipo: ESTADO_INTENCION[x.state] ?? 'Estado desconocido',
    cuando: x.created_at.toISOString(),
    lineas: x.channel_name ? [x.channel_name] : [],
    destino: { alerta: x.alert_log_id },
  }
}

// Newest first in, as alerts-db reads them: the newest word on each subject.
function abiertas(alerts: AlertItem[]): Set<string> {
  const vistos = new Set<string>()
  const out = new Set<string>()
  for (const a of alerts) {
    const key = a.subject_key ?? a.id
    if (vistos.has(key)) continue
    vistos.add(key)
    if (a.alert_type !== 'recovery') out.add(a.id)
  }
  return out
}

// FR-01: what belongs to the period, plus what is still open now, of the chosen channels.
export function alertasDelTablero(alerts: AlertItem[], w: { from: Date; to: Date; channelIds: string[] }) {
  const open = abiertas(alerts)
  const lista = alerts.filter((a) =>
    (a.channel_id === null || w.channelIds.includes(a.channel_id))
    && (open.has(a.id) || (a.bucket_start !== null && a.bucket_start >= w.from && a.bucket_start < w.to)))
  return { lista, abiertas: open }
}

export const FILTROS_ALERTA = [
  ['todas', 'Todas'], ['criticas', 'Críticas'], ['advertencias', 'Advertencias'], ['recuperadas', 'Recuperadas'], ['respuestas', 'Respuestas'],
] as const

export function filtrarAlertas(alerts: AlertItem[], filtro: string): AlertItem[] {
  switch (filtro) {
    case 'criticas': return alerts.filter((a) => a.severity === 'critical' && a.alert_type !== 'recovery')
    case 'advertencias': return alerts.filter((a) => a.severity === 'warning' && a.alert_type !== 'recovery')
    case 'recuperadas': return alerts.filter((a) => a.alert_type === 'recovery')
    default: return alerts
  }
}

// Counted from the alerts themselves; with none there is no pattern to state.
export function patrones(alerts: AlertItem[]): string[] {
  const disparadas = alerts.filter((a) => a.alert_type !== 'recovery')
  if (disparadas.length === 0) return []
  const cuenta = new Map<string, number>()
  for (const a of disparadas) cuenta.set(a.metric_id, (cuenta.get(a.metric_id) ?? 0) + 1)
  const [metrica, n] = [...cuenta].sort((x, y) => y[1] - x[1])[0]
  const criticas = disparadas.filter((a) => a.severity === 'critical').length
  return [
    `Métrica más frecuente: ${metricLabel(metrica, 'viewer')} (${n} de ${disparadas.length}).`,
    `Críticas: ${criticas} de ${disparadas.length}.`,
  ]
}

export const FILTROS_ANOMALIA = [['todas', 'Activas'], ['resueltas', 'Resueltas'], ['respuestas', 'Respuestas']] as const

// A detection is shown as it came; BOb neither evaluates it nor knows when it
// ends. Evidence is for the technical reader only.
export function tarjetaAnomalia(d: DetectionRow, nombreCanal: (id: string) => string, a: Audience): Tarjeta {
  const evidencia = a === 'technical'
    ? [d.infra_evidence, d.business_evidence].filter((e) => e !== null && e !== undefined).map((e) => JSON.stringify(e))
    : []
  return {
    id: d.detection_id ?? `${d.channel_id}:${d.detected_at?.toISOString()}`,
    tono: 'advertencia',
    // The source writes codes (escalation_spike); a viewer reads no codes.
    titulo: a === 'technical' ? d.detection ?? 'Anomalía sin nombre'
      : d.detection && !/[_]/.test(d.detection) ? d.detection : 'Anomalía detectada',
    tipo: d.channel_id ? nombreCanal(d.channel_id) : 'Toda la organización',
    cuando: d.detected_at?.toISOString() ?? null,
    lineas: [...(d.confidence !== null ? [`Confianza ${Math.round(d.confidence * 100)} %`] : []), ...evidencia],
    destino: null,
  }
}

export const FILTROS_ALARMA = [['todas', 'Configuradas'], ['disparadas', 'Disparadas'], ['respuestas', 'Respuestas']] as const

export const FILTROS_ACCION = [['todas', 'En cola'], ['configuradas', 'Configuradas'], ['historial', 'Historial']] as const

// Waiting to be transmitted: what the header counts.
export const enCola = (x: Pick<ActionItem, 'state'>) => x.state === 'queued' || x.state === 'awaiting_approval'

export type Configurada = { id: string; nombre: string; metrica: string; alcance: string | null; nivel: number | null }

export function tarjetaConfigurada(r: Configurada): Tarjeta {
  return {
    id: r.id,
    tono: 'neutra',
    titulo: r.nombre,
    tipo: metricLabel(r.metrica, 'viewer'),
    cuando: null,
    lineas: [r.nivel !== null ? `Desde ${r.nivel}` : 'Al pasar el límite'],
    destino: { ajustes: 'umbrales' },
  }
}
