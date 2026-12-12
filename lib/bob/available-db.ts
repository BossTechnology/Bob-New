// Disponibles (Slice 3 §4): the live figure of the Performance matrix.
//
// bob.bob_available_state is not a projection: it is evaluated at read time
// against the live roster, as bob_app, inside the caller's transaction (RLS and
// the org claim apply). The function is called with the organization of the
// session and the selected channels, never with anything the client sent, and
// with no volume or duration: only the asa and human rows are figures of the
// roster; the user row needs inputs this read does not have (see matrix.ts).
// Absent is not zero.
import type { PoolClient } from 'pg'
import type { CellStateName } from './cell-state.ts'

export type AvailableRow = { actor_type: string; state: CellStateName; reasons: string[]; value: number | null }

// Rows, null (the database has no bob_available_state), or 'unreadable' (the
// function failed; the rest of the screen still reads).
export type AvailableRead = AvailableRow[] | null | 'unreadable'

const FN = 'bob.bob_available_state(uuid, uuid[], bigint, numeric, numeric, timestamptz)'

export async function readAvailable(db: PoolClient, orgId: string, channelIds: string[]): Promise<AvailableRead> {
  await db.query('SAVEPOINT bob_available_read')
  let rows
  try {
    const { rows: present } = await db.query('SELECT to_regprocedure($1) IS NOT NULL AS present', [FN])
    if (present[0]?.present !== true) {
      await db.query('RELEASE SAVEPOINT bob_available_read')
      return null
    }
    rows = (await db.query(`
      SELECT actor_type, state, reasons, value
        FROM bob.bob_available_state($1::uuid, $2::uuid[])`, [orgId, channelIds])).rows
    await db.query('RELEASE SAVEPOINT bob_available_read')
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT bob_available_read')
    console.error('bob/available: bob_available_state failed', e)
    return 'unreadable'
  }
  return rows.map((r) => ({
    actor_type: r.actor_type,
    state: r.state,
    reasons: r.reasons ?? [],
    value: r.value === null || r.value === undefined ? null : Number(r.value),
  }))
}
