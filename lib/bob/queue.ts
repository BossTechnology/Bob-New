// The PBX queue snapshot (contract §6.9): one row per channel and queue.
//
// bob.bob_queue_state decides everything: the latest snapshot of each queue,
// `observed` when it is less than 10 min old, else `not_observed` with
// `snapshot_stale` and no figures; a queue with no snapshot in 24 h is not
// returned at all. This file only orders the rows and paints them.
//
// Never a total across queues: an agent in two queues is in both snapshots,
// and summing them is the FR-20 defect. The Human «Disponibles» row of the
// matrix stays FR-20 and does not read this (amendment of 1 Dec).
import type { PoolClient } from 'pg'
import type { Channel } from './matrix.ts'
import type { Audience, Note, Paint } from './screen-copy.ts'

export type QueueStateRow = {
  channel_id: string
  queue_ref: string
  state: 'observed' | 'not_observed'
  reasons: string[]
  observed_at: Date | null
  // NULL: the snapshot did not carry it (PR-10), or it is stale. Never 0.
  waiting: number | null
  agents_logged_in: number | null
  agents_available: number | null
  agents_on_call: number | null
}

export type QueueFigure = 'waiting' | 'agents_logged_in' | 'agents_available' | 'agents_on_call'

export const QUEUE_FIGURES: { key: QueueFigure; label: string }[] = [
  { key: 'waiting', label: 'En espera' },
  { key: 'agents_logged_in', label: 'Agentes conectados' },
  { key: 'agents_available', label: 'Agentes disponibles' },
  { key: 'agents_on_call', label: 'Agentes en llamada' },
]

export type QueueRow = QueueStateRow & { channel: Channel }

// What the reader got: rows, null (the database has no bob_queue_state), or
// 'unreadable' (the function failed; the rest of the screen still reads).
export type QueueRead = QueueStateRow[] | null | 'unreadable'

export type QueueBlock =
  | { present: false }
  | { present: 'unreadable' }
  | { present: true; at: Date; queues: QueueRow[]; declaredBy: string[] }

const FN = 'bob.bob_queue_state(uuid, uuid[], timestamptz)'

const int = (v: unknown) => (v === null || v === undefined ? null : Number(v))

// The queues of the selected channels at `at`, or null when this database does
// not have the function (a box before 20261201110000). `at` is now, never the
// window's end: the default window ends at the feeders' watermark, and with a
// stopped feeder an old snapshot would read as fresh (review of #87).
//
// Runs inside the caller's bob_app transaction, so RLS and the org claim
// apply, behind a savepoint: a failure here (a missing grant, the statement
// timeout) is 'unreadable' and logged, and the matrix still reads.
export async function readQueueStates(
  db: PoolClient, orgId: string, channelIds: string[], at: Date,
): Promise<QueueRead> {
  await db.query('SAVEPOINT bob_queue_read')
  let rows
  try {
    const { rows: present } = await db.query('SELECT to_regprocedure($1) IS NOT NULL AS present', [FN])
    if (present[0]?.present !== true) {
      await db.query('RELEASE SAVEPOINT bob_queue_read')
      return null
    }
    rows = (await db.query(`
      SELECT channel_id, queue_ref, state, reasons, observed_at,
             waiting, agents_logged_in, agents_available, agents_on_call
        FROM bob.bob_queue_state($1::uuid, $2::uuid[], $3)`, [orgId, channelIds, at])).rows
    await db.query('RELEASE SAVEPOINT bob_queue_read')
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT bob_queue_read')
    console.error('bob/queue: bob_queue_state failed', e)
    return 'unreadable'
  }
  return rows.map((r) => ({
    channel_id: r.channel_id, queue_ref: r.queue_ref, state: r.state, reasons: r.reasons ?? [],
    observed_at: r.observed_at === null ? null : new Date(r.observed_at),
    waiting: int(r.waiting), agents_logged_in: int(r.agents_logged_in),
    agents_available: int(r.agents_available), agents_on_call: int(r.agents_on_call),
  }))
}

// Rows in the order of the selected channels, then by queue name. A row of a
// channel outside the selection is dropped.
export function buildQueues(rows: QueueRead | undefined, channels: Channel[], at: Date): QueueBlock {
  if (rows === 'unreadable') return { present: 'unreadable' }
  if (!rows) return { present: false }
  const order = new Map(channels.map((c, i) => [c.id, i]))
  const queues = rows
    .filter((r) => order.has(r.channel_id))
    .map((r) => ({ ...r, channel: channels[order.get(r.channel_id)!] }))
    .sort((x, y) => order.get(x.channel_id)! - order.get(y.channel_id)! || x.queue_ref.localeCompare(y.queue_ref))
  return {
    present: true, at, queues,
    declaredBy: channels.filter((c) => c.capabilities.includes('queue')).map((c) => c.name),
  }
}

// ── What the screen says ─────────────────────────────────────────────────────

export function paintQueueFigure(q: QueueStateRow, key: QueueFigure, a: Audience): Paint {
  const v = q[key]
  if (q.state !== 'observed') {
    return { tone: 'noRow', text: '—', title: a === 'technical' ? 'no observado: sin cifras' : 'Sin foto reciente de esta cola.' }
  }
  if (v === null) {
    return { tone: 'noRow', text: '—', title: a === 'technical' ? 'la foto no trae esta cifra (NULL, PR-10)' : 'La central no envió esta cifra.' }
  }
  return v === 0 ? { tone: 'zero', text: '0' } : { tone: 'value', text: String(v) }
}

// How recent the snapshot is. The viewer reads its age, never an instant.
export function queueSeen(q: QueueStateRow, at: Date, a: Audience): Paint {
  const iso = q.observed_at ? q.observed_at.toISOString() : 'sin instante'
  if (q.state !== 'observed') {
    return a === 'technical'
      ? { tone: 'noRow', text: `no observado (${q.reasons.join(', ') || 'sin motivo'}) · última ${iso}` }
      : { tone: 'noRow', text: 'Sin foto reciente', title: 'La última foto de esta cola tiene 10 minutos o más.' }
  }
  if (a === 'technical') return { tone: 'value', text: `observado · ${iso}` }
  const min = q.observed_at ? Math.floor((at.getTime() - q.observed_at.getTime()) / 60_000) : 0
  return { tone: 'value', text: min < 1 ? 'hace menos de 1 min' : `hace ${min} min` }
}

// Why the block has no row: no selected channel declares a queue, or none
// sent a snapshot in the last 24 h.
export function queueUnreadable(a: Audience): Note {
  return a === 'technical'
    ? { tone: 'notConfigured', text: 'bob_queue_state falló: ver el registro del servidor' }
    : { tone: 'notConfigured', text: 'No se pudo leer la cola. Vuelve a intentarlo en un momento.' }
}

export function queueEmpty(b: Extract<QueueBlock, { present: true }>, a: Audience, selectedCount: number): Note {
  const tech = a === 'technical'
  if (b.declaredBy.length === 0) {
    return tech
      ? { tone: 'notConfigured', text: 'capacidad queue: no configurado en la selección' }
      : { tone: 'notMeasured', text: `No se mide ${selectedCount === 1 ? 'en este canal' : 'en estos canales'}` }
  }
  return tech
    ? { tone: 'source', text: `capacidad queue: ${b.declaredBy.join(', ')} · ninguna foto en las últimas 24 h` }
    : { tone: 'source', text: 'No hay fotos de la cola en las últimas 24 horas.' }
}

export function queueTitle(a: Audience): string {
  return a === 'technical'
    ? 'Cola, ahora · bob.bob_queue_state en el instante de la lectura, no el periodo elegido (una fila por cola, nunca un total)'
    : 'Cola, ahora'
}
