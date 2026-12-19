// BOB-50 2.1: the Actionables panel. Which one is open comes from the URL
// (?panel, ?pestana); what Activity shows is derived from what the dashboard
// already read, plus one read for a metric. Pure.
import type { Audience, Paint } from './screen-copy.ts'
import type { ThresholdRow } from './thresholds-db.ts'
import { alcanceTexto, cifraLimite } from './thresholds.ts'
import {
  durationParts, interactionsView, rendimientoView, sentimientoView, sinCanales, VISIBLE_ACTORS, type TableroRead,
} from './tablero.ts'

export const PESTANAS = [
  ['actividad', 'Actividad'], ['alertas', 'Alertas'], ['alarmas', 'Alarmas'], ['acciones', 'Acciones'],
  ['anomalias', 'Anomalías'], ['bobee', 'BObee'], ['configuracion', 'Configuración'],
] as const
export type Pestana = (typeof PESTANAS)[number][0]

// Configuración's own tabs, as the demo draws them (?sub).
export const SUBPESTANAS = [
  ['umbrales', 'Umbrales'], ['anomalias', 'Anomalías'], ['autocomm', 'AutoComm'], ['autobotz', 'AutoBotz'],
] as const
export type Subpestana = (typeof SUBPESTANAS)[number][0]

export const ACTORES = { user: 'Usuario', asa: 'Agente IA', human: 'Agente humano' } as const

const TITULOS: Record<string, string> = {
  sesiones: 'Sesiones', tiempo: 'Tiempo Prom.', nps: 'NPS', sentimiento: 'Ánimo & Sentimiento', disponibles: 'Disponibles',
  calidad: 'Calidad de respuesta', temas: 'Temas', 'lista-acciones': 'Acciones', preguntas: 'Preguntas Frecuentes',
  palabras: 'Palabras Populares',
}
const METRICAS: Record<string, string> = {
  resolved: 'Resueltos', abandoned: 'Abandonados', disambiguation: 'Desambiguación', escalations: 'Derivaciones',
  hallucinations: 'Alucinaciones', abandoned_in_queue: 'Abandonados en cola', response_time: 'Tiempo de respuesta',
}

export type Panel = {
  clave: string
  pestana: Pestana
  // The metric its alerts, limits and actions hang from. null: it has none.
  metrica: string | null
  canal: string | null
  // Set on «quién está detrás»: the actor of the cell that was clicked.
  actor: keyof typeof ACTORES | null
}

type Search = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

// An unknown key opens nothing: the URL is anyone's to write.
export function leerPanel(search: Search): Panel | null {
  const clave = one(search.panel)
  if (!clave) return null
  const [tipo, ...resto] = clave.split(':')
  const arg = resto.join(':')
  // quien:<metric>:<actor>, only for the counts (they are the ones with actors).
  const [m, x] = arg.split(':')
  const quien = tipo === 'quien' && m in METRICAS && m !== 'response_time' && x in ACTORES
  const actor = quien ? x as keyof typeof ACTORES : null
  const metrica = quien ? m : tipo === 'metrica' && arg in METRICAS ? arg : clave === 'tiempo' ? 'interaction_duration' : null
  const canal = tipo === 'canal' && arg ? arg : null
  if (!(clave in TITULOS) && !(tipo === 'metrica' && metrica) && !canal && !quien) return null
  const pedida = one(search.pestana)
  const pestana = PESTANAS.find(([id]) => id === pedida)?.[0] ?? 'actividad'
  return { clave, pestana, metrica, canal, actor }
}

export function leerSubpestana(search: Search): Subpestana {
  const pedida = one(search.sub)
  return SUBPESTANAS.find(([id]) => id === pedida)?.[0] ?? 'umbrales'
}

export function tituloDe(p: Panel, channels: { id: string; name: string }[]): string {
  if (p.canal) return channels.find((c) => c.id === p.canal)?.name ?? 'Canal'
  if (p.actor) return `${METRICAS[p.metrica as string]} · ${ACTORES[p.actor]}`
  if (p.clave.startsWith('metrica:')) return METRICAS[p.metrica as string]
  return TITULOS[p.clave]
}

// The URL with one panel open, one tab of it, or none. `consulta` is the page's
// own query: the period and the channels stay as they are.
export function conPanel(consulta: string, clave: string | null, pestana?: Pestana, sub?: Subpestana): string {
  const p = new URLSearchParams(consulta)
  for (const k of ['panel', 'pestana', 'sub', 'centro', 'filtro', 'ajustes', 'alerta']) p.delete(k)
  if (clave) p.set('panel', clave)
  if (clave && pestana && pestana !== 'actividad') p.set('pestana', pestana)
  if (clave && pestana === 'configuracion' && sub && sub !== 'umbrales') p.set('sub', sub)
  const q = p.toString()
  return q ? `/?${q}` : '/'
}

// `cuando`: an instant, written by the browser in the reader's own time zone.
export type Fila = { etiqueta: string; cuando?: string; valores: Paint[] }
export type Bloque =
  | { tipo: 'tabla'; titulo: string; columnas: string[]; filas: Fila[] }
  | { tipo: 'nota'; titulo?: string; texto: string }

// What a metric's panel reads on top of the dashboard.
export type DetalleMetrica = {
  porCanal: { channel_id: string; actor_type: string; value: number }[]
  recientes: { channel_id: string; bucket_start: Date; value: number; open: boolean }[]
}

// The limits as they are configured. `evalua`: the engine compares averaged
// durations with them (BOb-engine 0.2); before that nothing does.
export type Limites = {
  evalua: boolean
  filas: Pick<ThresholdRow, 'id' | 'metric_id' | 'scope_kind' | 'scope_ref' | 'upper_bound' | 'lower_bound'>[]
}

function limiteDeDuracion(limites: Limites | null | undefined, channels: TableroRead['channels'], a: Audience): Bloque {
  if (!limites) return sinDato('Límite', 'No se pudieron leer los límites en este momento.')
  if (!limites.evalua) return sinDato('Límite', 'BOb todavía no evalúa límites de duración.')
  const mios = limites.filas.filter((t) => t.metric_id === 'interaction_duration')
  if (mios.length === 0) return sinDato('Límite', 'Tiempo Prom. no tiene límite.')
  const cota = (n: number | null): Paint => (n === null
    ? { tone: 'noRow', text: '—', title: 'Sin límite.' }
    : { tone: 'value', text: cifraLimite(n, true) })
  return {
    tipo: 'tabla', titulo: 'Límite', columnas: ['Alcance', 'Superior', 'Inferior'],
    filas: mios.map((t) => ({ etiqueta: alcanceTexto(t, channels, a), valores: [cota(t.upper_bound), cota(t.lower_bound)] })),
  }
}

const cifra = (v: number, title?: string): Paint => ({ tone: v === 0 ? 'zero' : 'value', text: String(v), title })
const SIN_FILA: Paint = { tone: 'noRow', text: '—', title: 'No hay registros en este periodo.' }
const sinDato = (titulo: string, texto = 'BOb todavía no recibe este dato.'): Bloque => ({ tipo: 'nota', titulo, texto })

export function actividad(
  p: Panel, read: TableroRead, a: Audience, detalle: DetalleMetrica | null, limites?: Limites | null,
): Bloque[] {
  const nombre = (id: string) => read.channels.find((c) => c.id === id)?.name ?? 'Canal'
  const porActor = (id: string): Bloque => {
    const r = rendimientoView(read, a).find((x) => x.id === id)!
    return {
      tipo: 'tabla', titulo: 'Por actor', columnas: ['', 'Cifra'],
      filas: VISIBLE_ACTORS.map((x) => ({ etiqueta: ACTORES[x], valores: [r.cells[x]] })),
    }
  }
  const canales = () => interactionsView(read, a).channels

  if (p.canal) {
    const c = canales().find((x) => x.id === p.canal)
    if (!c) return [{ tipo: 'nota', texto: 'Ese canal no existe.' }]
    const solo = interactionsView({ ...read, selected: read.channels.filter((x) => x.id === p.canal) }, a).average
    return [
      {
        tipo: 'tabla', titulo: 'En el periodo', columnas: ['', 'Cifra'],
        filas: [
          { etiqueta: 'Conversaciones cerradas', valores: [c.count] },
          { etiqueta: `Tiempo promedio${solo.unit ? ` (${solo.unit})` : ''}`, valores: [solo.value] },
        ],
      },
      sinDato('Salud técnica', 'Rendimiento, latencia, errores, disponibilidad y desconexiones: sin dato.'),
    ]
  }
  if (p.metrica && p.clave.startsWith('metrica:')) {
    if (p.metrica === 'response_time') return [porActor('response_time')]
    const out: Bloque[] = [porActor(p.metrica)]
    if (sinCanales(read)) return out
    if (!detalle) return [...out, sinDato('Por canal', 'No se pudo leer el detalle.')]
    out.push({
      tipo: 'tabla', titulo: 'Por canal', columnas: ['Canal', ...VISIBLE_ACTORS.map((x) => ACTORES[x])],
      filas: read.selected.map((c) => ({
        etiqueta: c.name,
        valores: VISIBLE_ACTORS.map((x) => {
          const hit = detalle.porCanal.find((d) => d.channel_id === c.id && d.actor_type === x)
          return hit ? cifra(hit.value) : SIN_FILA
        }),
      })),
    })
    out.push(detalle.recientes.length === 0
      ? sinDato('Últimos tramos', 'No hay registros en este periodo.')
      : {
        tipo: 'tabla', titulo: 'Últimos tramos de 5 minutos', columnas: ['Hora y canal', 'Cuántas'],
        filas: detalle.recientes.map((r) => ({
          etiqueta: nombre(r.channel_id),
          cuando: r.bucket_start.toISOString(),
          valores: [{ ...cifra(r.value), open: r.open ? 'El periodo aún no cierra.' : undefined }],
        })),
      })
    out.push(sinDato('Conversación por conversación', 'Tema y resultado de cada conversación: sin dato.'))
    return out
  }
  if (p.clave === 'tiempo') {
    const t = rendimientoView(read, a).find((x) => x.id === 'response_time')!
    return [
      {
        tipo: 'tabla', titulo: 'Duración promedio por canal', columnas: ['Canal', 'Minutos'],
        filas: read.selected.map((c) => {
          const d = read.durations.find((x) => x.channel_id === c.id)
          return { etiqueta: c.name, valores: [d && d.n > 0 ? { tone: 'value', text: `${durationParts(d.sum_ms / d.n).value} ${durationParts(d.sum_ms / d.n).unit}` } : SIN_FILA] }
        }),
      },
      {
        tipo: 'tabla', titulo: 'Tiempo de respuesta: IA contra humano', columnas: ['', 'Promedio'],
        filas: (['asa', 'human'] as const).map((x) => ({ etiqueta: ACTORES[x], valores: [t.cells[x]] })),
      },
      limiteDeDuracion(limites, read.channels, a),
    ]
  }
  if (p.clave === 'sentimiento') {
    const s = sentimientoView(read, a)
    if (s.kind === 'sin_dato') return [sinDato('Cinco estados', s.porque)]
    const stem = (v: { share: number } | null): Paint => (v ? { tone: 'value', text: `${Math.round(v.share * 100)} %` } : SIN_FILA)
    return [
      {
        tipo: 'tabla', titulo: 'Cinco estados', columnas: ['Estado', 'ORGA', 'MECA', 'Mezcla'],
        filas: s.estados.map((e) => ({ etiqueta: e.name, valores: [stem(e.orga), stem(e.meca), { tone: 'value', text: e.mezcla.text, title: e.mezcla.title }] })),
      },
      ...s.notas.map((n): Bloque => ({ tipo: 'nota', texto: n.text })),
      sinDato('Causas y frustración'),
    ]
  }
  if (p.clave === 'disponibles') {
    return [
      porActor('available'),
      { tipo: 'nota', titulo: 'Cómo se calcula', texto: 'Lo responde BOb en vivo para los canales elegidos: personas en turno e instancias de IA activas. No se suman entre actores.' },
    ]
  }
  if (p.clave === 'sesiones') return [sinDato('Sesiones')]
  return [sinDato(TITULOS[p.clave])]
}

// The figure the header shows, the same one the board shows for what was
// clicked. null: that piece has no single figure, or BOb does not receive it.
export function cifraDe(p: Panel, read: TableroRead, a: Audience): { valor: Paint; unidad?: string } | null {
  if (p.canal) {
    const c = interactionsView(read, a).channels.find((x) => x.id === p.canal)
    return c ? { valor: c.count } : null
  }
  if (p.clave === 'tiempo') {
    const { value, unit } = interactionsView(read, a).average
    return { valor: value, unidad: value.tone === 'value' ? unit : undefined }
  }
  if (!p.metrica) return null
  const fila = rendimientoView(read, a).find((r) => r.id === p.metrica)
  const valor = fila && (p.actor ? fila.cells[p.actor] : fila.total)
  return valor && valor.tone !== 'empty' ? { valor } : null
}
