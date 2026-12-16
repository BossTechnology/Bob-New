// BOB-50 wave 3: the settings the menu opens on top of the board (?ajustes=).
// Pure.
export const SECCIONES = { autocomm: 'AutoComm · quién se entera' } as const
export type Seccion = keyof typeof SECCIONES

type Search = Record<string, string | string[] | undefined>
export function leerAjustes(search: Search): Seccion | null {
  const s = Array.isArray(search.ajustes) ? search.ajustes[0] : search.ajustes
  return s && Object.hasOwn(SECCIONES, s) ? s as Seccion : null
}

export function conAjustes(consulta: string, seccion: Seccion | null): string {
  const p = new URLSearchParams(consulta)
  for (const k of ['ajustes', 'panel', 'pestana', 'centro', 'filtro']) p.delete(k)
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
