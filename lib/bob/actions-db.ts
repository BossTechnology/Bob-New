// The actions screen: the outbox, bob.outbound_queue, read as bob_app under the
// box's org claim (RLS org_outbound_queue; bob_app holds SELECT on it). Read
// only: the transaction is READ ONLY (db.ts) and this module holds no INSERT,
// UPDATE or DELETE; BOb writes an intention and never transmits it.
//
// Only what exists in the box's engine (7195f91) and nothing about the
// intention's content: the id, the alert that caused it, its state and its
// dates. Its content is never read, and the suppression reason stays on the alert detail.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'

export type ActionItem = {
  id: string
  alert_log_id: string
  // queued, awaiting_approval, drained or suppressed (the engine's states).
  state: string
  // The origin alert, for the row's name.
  alert_type: string
  metric_id: string
  metric_name: string
  channel_name: string | null
  created_at: Date
  drained_at: Date | null
}

export const DEFAULT_LIMIT = 100

const date = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string | number | Date))

export function toActionItem(r: Record<string, unknown>): ActionItem {
  return {
    id: r.id as string, alert_log_id: r.alert_log_id as string, state: r.state as string,
    alert_type: r.alert_type as string, metric_id: r.metric_id as string, metric_name: r.metric_name as string,
    channel_name: (r.channel_name as string | null) ?? null,
    created_at: date(r.created_at) as Date, drained_at: date(r.drained_at),
  }
}

export async function readActions(
  orgId: string, o: { limit?: number } = {}, source?: Pool,
): Promise<{ actions: ActionItem[]; truncated: boolean }> {
  const limit = Math.min(Math.max(1, Math.trunc(o.limit ?? DEFAULT_LIMIT)), 500)
  return asBobApp(orgId, async (db) => {
    const { rows } = await db.query(`
      SELECT q.id, q.alert_log_id, q.state, q.created_at, q.drained_at,
             a.alert_type, a.metric_id, a.metric_name, c.display_name AS channel_name
        FROM bob.outbound_queue q
        JOIN bob.alert_log a ON a.id = q.alert_log_id AND a.org_id = q.org_id
        LEFT JOIN bob.channels c ON c.id = a.channel_id
       ORDER BY q.created_at DESC, q.id
       LIMIT $1`, [limit + 1])
    return { actions: rows.slice(0, limit).map(toActionItem), truncated: rows.length > limit }
  }, source)
}
