// BOB-50 wave 3: the settings the menu opens on top of the board (?ajustes=).
// Pure.
// In the menu's order. Umbrales holds the limits and their cooldown, escalation
// and recovery (before BOB-50, the /bob/thresholds screen).
export const SECCIONES = {
  umbrales: 'Umbrales', autocomm: 'AutoComm · quién se entera', autobotz: 'AutoBotz · qué se hace', cuenta: 'Identidad, idioma y canales',
} as const
export type Seccion = keyof typeof SECCIONES

type Search = Record<string, string | string[] | undefined>
export function leerAjustes(search: Search): Seccion | null {
  const s = Array.isArray(search.ajustes) ? search.ajustes[0] : search.ajustes
  return s && Object.hasOwn(SECCIONES, s) ? s as Seccion : null
}

export function conAjustes(consulta: string, seccion: Seccion | null): string {
  const p = new URLSearchParams(consulta)
  for (const k of ['ajustes', 'panel', 'pestana', 'centro', 'filtro', 'alerta']) p.delete(k)
  if (seccion) p.set('ajustes', seccion)
  const q = p.toString()
  return q ? `/?${q}` : '/'
}

export const TIPOS_CONTACTO = { email: 'Correo', sms: 'SMS', slack: 'Slack', call: 'Llamada' } as const
export type TipoContacto = keyof typeof TIPOS_CONTACTO

const PHONE = /^\+?[0-9 ()-]{7,20}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const SLACK = /^#?[a-z0-9._-]{1,80}$/i

// One destination per line or comma. A Slack destination is a channel's name:
// a webhook URL is a key and does not belong in this list.
export function leerDestinos(tipo: TipoContacto, texto: string): { ok: true; values: string[] } | { ok: false; error: string } {
  const values = [...new Set(texto.split(/[\n,;]+/).map((v) => v.trim()).filter(Boolean))]
  if (values.length === 0) return { ok: false, error: 'Escribe al menos un destino.' }
  if (values.length > 50) return { ok: false, error: 'Máximo 50 destinos.' }
  const re = tipo === 'email' ? EMAIL : tipo === 'slack' ? SLACK : PHONE
  const mal = values.find((v) => !re.test(v))
  if (mal) {
    return {
      ok: false,
      error: tipo === 'email' ? `No es un correo: ${mal}`
        : tipo === 'slack' ? 'Escribe el nombre del canal (#equipo), no una dirección web.'
          : `No es un teléfono: ${mal}`,
    }
  }
  return { ok: true, values }
}

export type Contacto = { id: string; type: string; label: string; values: string[]; usos: number }

export const TIPOS_BOT: Record<string, string> = { webhook: 'Webhook', rpa: 'RPA', synthetics: 'Sintético', agent: 'Agente de IA' }

export type Bot = {
  id: string; type: string; label: string; provider: string; reference: string
  verify_state: string; verified_at: Date | null; enabled: boolean; requires_approval: boolean; usos: number
}

// A verification lasts 30 days (RS-32); editing the bot drops it in the database.
export function verificacion(state: string, verifiedAt: Date | null, ahora: Date): string {
  if (state === 'failed') return 'La verificación falló'
  if (state !== 'ok' || !verifiedAt) return 'Sin verificar'
  return ahora.getTime() - verifiedAt.getTime() > 30 * 86_400_000 ? 'Verificación vencida' : 'Verificado'
}

// A reference written as an address can carry a key in its path or query:
// only the host is shown.
export function referenciaVisible(reference: string): string {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(reference)) return reference
  try {
    return new URL(reference).host || 'dirección oculta'
  } catch {
    return 'dirección oculta'
  }
}

// ── Rules ──────────────────────────────────────────────────────────────────
// Only the counts a detection can judge: not a duration (F-105) and not a
// metric the matrix never materialises.
export const METRICAS_DE_ANOMALIA = ['resolved', 'abandoned', 'disambiguation', 'escalations', 'hallucinations']
export const DIRECCION = { up: 'Sube', down: 'Baja', both: 'Sube o baja' } as const
export const COMPARACION = { none: 'Contra los últimos días', hour_of_day: 'Contra la misma hora de los últimos días' } as const

export type ReglaAnomalia = {
  id: string; metric_id: string; name: string; enabled: boolean; completa: boolean
  direction: string | null; deviation: number | null; baseline_days: number | null; seasonality: string | null
}
export type ReglaContenido = { id: string; metric_id: string; name: string; condition: string; value: string | null }

export type NuevaRegla = {
  metric_id: string; name: string; deviation: number; direction: keyof typeof DIRECCION
  seasonality: keyof typeof COMPARACION; baseline_days: number
}

export function leerRegla(body: unknown): { ok: true; regla: NuevaRegla } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const no = (error: string) => ({ ok: false as const, error })
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  if (!name || name.length > 200) return no('Escribe un nombre (máximo 200 caracteres).')
  if (!METRICAS_DE_ANOMALIA.includes(b.metric_id as string)) return no('Elige una métrica.')
  const deviation = Number(b.deviation)
  if (!Number.isFinite(deviation) || deviation <= 0 || deviation > 100) return no('La desviación debe ser mayor que 0.')
  if (!Object.hasOwn(DIRECCION, String(b.direction))) return no('Elige hacia dónde se desvía.')
  if (!Object.hasOwn(COMPARACION, String(b.seasonality))) return no('Elige contra qué se compara.')
  const baseline_days = Number(b.baseline_days)
  if (!Number.isInteger(baseline_days) || baseline_days < 1 || baseline_days > 28) return no('Los días de referencia van de 1 a 28.')
  return {
    ok: true,
    regla: {
      metric_id: b.metric_id as string, name, deviation, baseline_days,
      direction: b.direction as keyof typeof DIRECCION, seasonality: b.seasonality as keyof typeof COMPARACION,
    },
  }
}

const ROLES: Record<string, string> = { admin: 'Administrador', analyst: 'Analista', viewer: 'Consulta' }
export const rolVisible = (role: string | null) => (role && Object.hasOwn(ROLES, role) ? ROLES[role] : 'Sin rol')

// ── Content rules and responses: what the panel's Configuración tab creates ──
// The panel of each list says which kind of content its rules watch.
export const TEMA_DE_PANEL: Record<string, keyof typeof TEMAS_DE_CONTENIDO> = {
  temas: 'temas', 'lista-acciones': 'acciones', preguntas: 'faq', palabras: 'words',
}
export const TEMAS_DE_CONTENIDO = { temas: 'Temas', acciones: 'Acciones', faq: 'Preguntas', words: 'Palabras' } as const
export const CONDICIONES_DE_CONTENIDO = {
  keyword: 'Palabra clave — avisa cuando esta palabra aparece en la lista',
  ranking: 'Umbral de posición — avisa cuando algo llega a esta posición',
  frequency: 'Pico de frecuencia — avisa cuando algo se repite tantas veces',
  newentry: 'Entrada nueva — avisa cuando aparece algo que no estaba',
} as const

export type NuevaReglaContenido = {
  metric_id: keyof typeof TEMAS_DE_CONTENIDO; name: string; condition: keyof typeof CONDICIONES_DE_CONTENIDO; value: string | null
}

export function leerReglaContenido(body: unknown): { ok: true; regla: NuevaReglaContenido } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const no = (error: string) => ({ ok: false as const, error })
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  if (!name || name.length > 200) return no('Escribe un nombre (máximo 200 caracteres).')
  if (!Object.hasOwn(TEMAS_DE_CONTENIDO, String(b.metric_id))) return no('Elige a qué se aplica.')
  if (!Object.hasOwn(CONDICIONES_DE_CONTENIDO, String(b.condition))) return no('Elige la condición.')
  const condition = b.condition as keyof typeof CONDICIONES_DE_CONTENIDO
  const value = typeof b.value === 'string' ? b.value.trim() : ''
  if (value.length > 200) return no('El valor admite hasta 200 caracteres.')
  if (condition === 'keyword' && !value) return no('Escribe la palabra clave.')
  if (condition === 'ranking' && !/^[1-9][0-9]{0,2}$/.test(value)) return no('Escribe la posición: un número entero mayor que 0.')
  if (condition === 'frequency' && !/^[1-9][0-9]{0,5}$/.test(value)) return no('La frecuencia es un número entero mayor que 0.')
  const conValor = condition !== 'newentry'
  return { ok: true, regla: { metric_id: b.metric_id as keyof typeof TEMAS_DE_CONTENIDO, name, condition, value: conValor ? value : null } }
}

export const TIPOS_DE_RESPUESTA = { alert: 'Alerta', alarm: 'Alarma', action: 'Acción' } as const
export type PadreDeRespuesta = 'threshold_id' | 'text_rule_id'
export const PADRES: PadreDeRespuesta[] = ['threshold_id', 'text_rule_id']

export type NuevaRespuesta = {
  parent: PadreDeRespuesta; parent_id: string; type: keyof typeof TIPOS_DE_RESPUESTA; name: string
  channel_ids: string[]; subject: string; message: string; autobotz_id: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function leerRespuesta(body: unknown): { ok: true; respuesta: NuevaRespuesta } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const no = (error: string) => ({ ok: false as const, error })
  const padres = PADRES.filter((p) => b[p] !== undefined && b[p] !== null)
  if (padres.length !== 1 || typeof b[padres[0]] !== 'string' || !UUID.test(b[padres[0]] as string)) return no('Solicitud no válida.')
  if (!Object.hasOwn(TIPOS_DE_RESPUESTA, String(b.type))) return no('Elige el tipo de respuesta.')
  const type = b.type as keyof typeof TIPOS_DE_RESPUESTA
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  if (name.length > 200) return no('El nombre admite hasta 200 caracteres.')
  const subject = typeof b.subject === 'string' ? b.subject.trim() : ''
  const message = typeof b.message === 'string' ? b.message.trim() : ''
  if (subject.length > 200) return no('El asunto admite hasta 200 caracteres.')
  if (message.length > 2000) return no('El mensaje admite hasta 2000 caracteres.')
  const ids = b.channel_ids === undefined ? [] : b.channel_ids
  if (!Array.isArray(ids) || ids.length > 50 || ids.some((i) => typeof i !== 'string' || !UUID.test(i))) return no('Los contactos no son válidos.')
  const autobotz = typeof b.autobotz_id === 'string' && UUID.test(b.autobotz_id) ? b.autobotz_id : null
  if (type === 'action' && !autobotz) return no('Elige el AutoBotz que ejecuta la acción.')
  if (type !== 'action' && b.autobotz_id) return no('Solo una acción lleva AutoBotz.')
  return {
    ok: true,
    respuesta: { parent: padres[0], parent_id: b[padres[0]] as string, type, name, channel_ids: [...new Set(ids as string[])], subject, message, autobotz_id: autobotz },
  }
}

export type RespuestaFila = {
  id: string; threshold_id: string | null; text_rule_id: string | null; type: string; name: string
  channel_ids: string[]; subject: string; message: string; trigger_level: number | null; sustained_for_seconds: number | null
}
