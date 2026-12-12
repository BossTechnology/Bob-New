// BObee in bob-web (BOb-engine docs/bobee-inference.md §9, BQ-4; ADR 0002 and
// 0003; BOb-14/D55). bob-web only forwards: the user's question and the user's
// JWT go to the inference service of the box over its internal network, and
// the service validates the token with GoTrue and takes the organization from
// it. bob-web holds no bob_ai_ro, does not talk to the drone, does not know the
// catalog and calls no model provider.
//
// There is no fallback. Without the service address, with the service off,
// down, slow, redirecting or answering anything this file does not recognise,
// the answer is «no disponible», and nothing else is tried.
//
// Nothing here logs the question or the token, and the token never comes back
// to the browser.
import { CELL_STATES, type CellStateName } from './cell-state.ts'

// The address of the service inside the box: an http(s) origin, no default.
export const BOBEE_URL_VAR = 'BOB_BOBEE_URL'
export const BOBEE_PATH = '/preguntar'
// The service's own limit (§3).
export const MAX_QUESTION = 500
export const BOBEE_TIMEOUT_MS = 30_000
export const BOBEE_UNAVAILABLE = 'BObee no disponible.'

// One cell the answer rests on, as the service sends it: Slice 3's state and
// reasons, the figure only when observed. channel_id is the service's own
// (it translates its aliases back before answering, §2).
export type BobeeCell = {
  metric: string
  actor_type: string | null
  channel_id: string | null
  state: CellStateName
  reasons: string[]
  value: number | null
}

export type BobeeAnswer =
  | { status: 'answered'; answer: string; cells: BobeeCell[] }
  | { status: 'rejected'; message: string }
  | { status: 'unavailable' }
  | { status: 'unauthorized' }

type Env = Record<string, string | undefined>
export type BobeeDeps = { env?: Env; fetch?: typeof fetch; timeoutMs?: number }

const UNAVAILABLE: BobeeAnswer = { status: 'unavailable' }

export function bobeeUrl(env: Env = process.env): string | null {
  const raw = env[BOBEE_URL_VAR]?.trim()
  if (!raw) return null
  let u: URL
  try { u = new URL(raw) } catch { return null }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || u.search || u.hash) return null
  return u.origin
}

// The question, and only it: anything else in the body (an org_id among it) is
// dropped here and never reaches the service.
export function questionOf(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const q = (body as { question?: unknown }).question
  if (typeof q !== 'string') return null
  const t = q.trim()
  return t.length > 0 && t.length <= MAX_QUESTION ? t : null
}

const isStr = (v: unknown): v is string => typeof v === 'string'
const isStrOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string'

function cellOf(c: unknown): BobeeCell | null {
  if (!c || typeof c !== 'object') return null
  const r = c as Record<string, unknown>
  if (!isStr(r.metric) || !isStrOrNull(r.actor_type) || !isStrOrNull(r.channel_id)) return null
  if (!(CELL_STATES as readonly unknown[]).includes(r.state)) return null
  if (!Array.isArray(r.reasons) || !r.reasons.every(isStr)) return null
  if (r.value !== null && (typeof r.value !== 'number' || !Number.isFinite(r.value))) return null
  return {
    metric: r.metric, actor_type: r.actor_type, channel_id: r.channel_id,
    state: r.state as CellStateName, reasons: [...r.reasons], value: r.value,
  }
}

// What the service said, or «no disponible» for anything else.
export function answerOf(json: unknown): BobeeAnswer {
  if (!json || typeof json !== 'object') return UNAVAILABLE
  const r = json as Record<string, unknown>
  if (r.status === 'rejected') return isStr(r.message) && r.message.trim() ? { status: 'rejected', message: r.message } : UNAVAILABLE
  if (r.status !== 'answered' || !isStr(r.answer) || !r.answer.trim() || !Array.isArray(r.cells)) return UNAVAILABLE
  const cells = r.cells.map(cellOf)
  if (cells.some((c) => c === null)) return UNAVAILABLE
  return { status: 'answered', answer: r.answer, cells: cells as BobeeCell[] }
}

export async function askBobee(question: string, jwt: string | null, deps: BobeeDeps = {}): Promise<BobeeAnswer> {
  if (!jwt) return { status: 'unauthorized' }
  const base = bobeeUrl(deps.env)
  if (!base) return UNAVAILABLE
  const f = deps.fetch ?? fetch
  let json: unknown
  try {
    const res = await f(base + BOBEE_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({ question }),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(deps.timeoutMs ?? BOBEE_TIMEOUT_MS),
    })
    if (!res.ok) {
      console.error('bobee: service answered', res.status)
      return UNAVAILABLE
    }
    json = await res.json()
  } catch (e) {
    // The kind of failure only: a message could quote what was sent.
    console.error('bobee: service unreachable', e instanceof Error ? e.name : 'error')
    return UNAVAILABLE
  }
  const out = answerOf(json)
  // The token never goes back to the browser, even if the service echoed it.
  if (JSON.stringify(out).includes(jwt)) return UNAVAILABLE
  return out
}
