// Configuración · Canales de origen: declaring a channel in bob.channels with
// the three columns the feeder joins on (BOb-engine 20260902100200): source_key
// (SR-2), lag_seconds (PR-9, D-25) and adapter_kind (D-16). Until this screen
// they could only be written with an INSERT. Pure: the reads and writes are
// channel-sources-db.ts.
//
// Not to be confused with /api/config/channels, which writes
// notification_channels: where an alert is SENT, not where signal COMES FROM.

// SR-2: source_key MUST equal the bzzz.source tag of every signal of the
// channel. A source in a Bzzz box is named with this shape (Bzzz
// scripts/alta-fuente.sh, SLUG; also scripts/generar-hojas-fuentes.py): a key
// with any other shape can never equal one, so it would read as a quiet channel.
export const SOURCE_KEY = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/

// The unset sentinel (D-19) is not re-implemented here: the read asks the
// base's bob_source_key_unset(), the one definition the feeder and the cell
// states use (contract-amendments, S1). This screen shows it and never writes it.

// D-16. `synthetic` is capture by synthetic probe, not autobotz `synthetics`.
export const ADAPTER_KINDS = ['native_otel', 'signal_maker', 'external', 'synthetic'] as const
export type AdapterKind = (typeof ADAPTER_KINDS)[number]

// channels_channel_type_check (BOb-engine 20260903100400). The live test
// compares this list with the constraint in the base.
export const CHANNEL_TYPES = [
  'bot', 'whatsapp', 'voice', 'app', 'forms', 'email', 'social', 'retail', 'google', 'tickets', 'chat', 'reddit',
  'website',
] as const

export const DISPLAY_NAME_MAX = 120
// lag_seconds is an INTEGER column.
const INT_MAX = 2_147_483_647

export type NewChannel = {
  channel_type: string
  display_name: string
  source_key: string
  lag_seconds: number | null
  adapter_kind: AdapterKind | null
}

export type ChannelPatch = {
  source_key?: string
  lag_seconds: number | null
  adapter_kind: AdapterKind | null
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const blank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

// NULL is "not declared" (D-25): blank never becomes 0, because 0 says LIVE.
function lag(v: unknown): Parsed<number | null> {
  if (blank(v)) return { ok: true, value: null }
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''
  if (!/^\d{1,10}$/.test(s) || Number(s) > INT_MAX) {
    return { ok: false, error: 'El retraso tiene que ser un número entero de segundos, 0 o más, o en blanco (no declarado).' }
  }
  return { ok: true, value: Number(s) }
}

function adapter(v: unknown): Parsed<AdapterKind | null> {
  if (blank(v)) return { ok: true, value: null }
  if (typeof v === 'string' && (ADAPTER_KINDS as readonly string[]).includes(v)) return { ok: true, value: v as AdapterKind }
  return { ok: false, error: `El tipo de adaptador tiene que ser uno de: ${ADAPTER_KINDS.join(', ')}, o en blanco.` }
}

function sourceKey(v: unknown): Parsed<string> {
  if (typeof v === 'string' && SOURCE_KEY.test(v)) return { ok: true, value: v }
  return {
    ok: false,
    error: 'La clave de fuente tiene que ser el nombre de la fuente en la caja: minúsculas, cifras y guiones, de 1 a 32, sin guion al principio ni al final.',
  }
}

const isObject = (b: unknown): b is Record<string, unknown> => typeof b === 'object' && b !== null && !Array.isArray(b)

// A field the screen does not own is refused, not dropped: `config` can hold a
// provider's keys, and org_id is the box's, never the request's.
function onlyKeys(b: Record<string, unknown>, allowed: string[]): string | null {
  const extra = Object.keys(b).filter((k) => !allowed.includes(k))
  return extra.length ? `Campos no admitidos: ${extra.join(', ')}` : null
}

export function parseNewChannel(body: unknown): Parsed<NewChannel> {
  if (!isObject(body)) return { ok: false, error: 'Cuerpo inválido' }
  const extra = onlyKeys(body, ['channel_type', 'display_name', 'source_key', 'lag_seconds', 'adapter_kind'])
  if (extra) return { ok: false, error: extra }
  const type = body.channel_type
  if (typeof type !== 'string' || !(CHANNEL_TYPES as readonly string[]).includes(type)) {
    return { ok: false, error: 'Tipo de canal desconocido.' }
  }
  const name = typeof body.display_name === 'string' ? body.display_name.trim() : ''
  if (!name || name.length > DISPLAY_NAME_MAX) {
    return { ok: false, error: `El nombre del canal va de 1 a ${DISPLAY_NAME_MAX} caracteres.` }
  }
  const k = sourceKey(body.source_key)
  if (!k.ok) return k
  const l = lag(body.lag_seconds)
  if (!l.ok) return l
  const a = adapter(body.adapter_kind)
  if (!a.ok) return a
  return { ok: true, value: { channel_type: type, display_name: name, source_key: k.value, lag_seconds: l.value, adapter_kind: a.value } }
}

export function parseChannelPatch(body: unknown): Parsed<ChannelPatch> {
  if (!isObject(body)) return { ok: false, error: 'Cuerpo inválido' }
  const extra = onlyKeys(body, ['source_key', 'lag_seconds', 'adapter_kind'])
  if (extra) return { ok: false, error: extra }
  const l = lag(body.lag_seconds)
  if (!l.ok) return l
  const a = adapter(body.adapter_kind)
  if (!a.ok) return a
  if (!('source_key' in body)) return { ok: true, value: { lag_seconds: l.value, adapter_kind: a.value } }
  const k = sourceKey(body.source_key)
  if (!k.ok) return k
  return { ok: true, value: { source_key: k.value, lag_seconds: l.value, adapter_kind: a.value } }
}

// SR-1: the organization's slug equals the bzzz.tenant tag at ingestion. In a
// box that tag is BOB_VECINOS_TENANT of config/caja.env, the one the feeder
// asks bzzz-vecinos with. If they differ, every (tenant, source_key) the
// feeder sees fails to resolve and no channel declared here ever fills.
// Exact comparison: a tenant that only matches after trimming is a mismatch.
export type Sr1 =
  | { kind: 'match'; slug: string }
  | { kind: 'mismatch'; slug: string; tenant: string }
  | { kind: 'undeclared'; slug: string }
  | { kind: 'no_org' }

export function sr1(slug: string | null, tenant: string | undefined): Sr1 {
  if (slug === null) return { kind: 'no_org' }
  if (tenant === undefined || tenant.trim() === '') return { kind: 'undeclared', slug }
  return tenant === slug ? { kind: 'match', slug } : { kind: 'mismatch', slug, tenant }
}

// Why a write is refused under SR-1, or null when it holds.
export function sr1Refusal(s: Sr1): string | null {
  switch (s.kind) {
    case 'match': return null
    case 'mismatch':
      return `SR-1 no se cumple: el identificador de la organización («${s.slug}») no es el tenant de la caja («${s.tenant}»). Ningún canal se llenaría; se corrige en la caja, no aquí.`
    case 'undeclared':
      return 'SR-1 no se puede comprobar: la caja no declara BOB_VECINOS_TENANT. No se guarda un canal que quizá nunca se llene.'
    case 'no_org':
      return 'La organización de la caja no existe en BOb.'
  }
}
