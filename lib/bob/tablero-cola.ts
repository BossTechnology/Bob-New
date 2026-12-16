// BOB-50 2.5: the queue of one kind of response. bob.outbound_queue holds the
// intentions of alerts, alarms and actions alike; the kind is the rule's. Read
// as bob_app under the box's org claim.
import type { Pool } from 'pg'
import { toActionItem, type ActionItem } from './actions-db.ts'
import { asBobApp } from './db.ts'

export type TipoRespuesta = 'alert' | 'alarm' | 'action'
export const MAX_COLA = 500

export async function readCola(
  orgId: string, tipo: TipoRespuesta, source?: Pool, limit = MAX_COLA,
): Promise<{ items: ActionItem[]; truncated: boolean }> {
  return asBobApp(orgId, async (db) => {
    const { rows } = await db.query(`
      SELECT q.id, q.alert_log_id, q.state, q.created_at, q.drained_at,
             a.alert_type, a.metric_id, a.metric_name, c.display_name AS channel_name
        FROM bob.outbound_queue q
        JOIN bob.response_rules r ON r.id = q.response_rule_id AND r.org_id = q.org_id
        JOIN bob.alert_log a ON a.id = q.alert_log_id AND a.org_id = q.org_id
        LEFT JOIN bob.channels c ON c.id = a.channel_id
       WHERE r.type = $1
       ORDER BY q.created_at DESC, q.id
       LIMIT $2`, [tipo, limit + 1])
    return { items: rows.slice(0, limit).map(toActionItem), truncated: rows.length > limit }
  }, source)
}
