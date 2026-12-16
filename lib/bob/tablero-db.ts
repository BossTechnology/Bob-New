// What the dashboard at `/` (BOB-50) reads, as bob_app under the box's org
// claim, with the same readers as the /bob screens. One transaction, so every
// piece of the page is of the same moment.
import type { Pool, PoolClient } from 'pg'
import { asBobApp } from './db.ts'
import { readAvailable } from './available-db.ts'
import { readCellStates, readRowTotals } from './cell-state.ts'
import { readInteractionDurations, readMetricCounts, readResponseTimes, readScope, type Query } from './projection-reader.ts'
import { readSentimentRollup } from './sentiment-db.ts'
import { readStatusRows } from './thresholds-db.ts'
import type { StatusRow } from './thresholds.ts'
import { BUCKET_MS } from './matrix.ts'
import { elegidos } from './tablero-filtros.ts'
import type { TableroRead } from './tablero.ts'

// The last hour of buckets: a breached subject whose newest bucket is absent
// stays breached (§4), so the newest evaluated one has to be in the frame.
const STATUS_BUCKETS = 12

// Savepoint: without Slice 5, or if it fails, the figures still read.
async function readStatus(db: PoolClient, orgId: string, to: Date, channelIds: string[]): Promise<StatusRow[] | 'unreadable'> {
  await db.query('SAVEPOINT bob_status_read')
  try {
    const rows = await readStatusRows(db, orgId, { from: new Date(to.getTime() - STATUS_BUCKETS * BUCKET_MS), to, channelIds })
    await db.query('RELEASE SAVEPOINT bob_status_read')
    return rows
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT bob_status_read')
    console.error('tablero: threshold status failed', e)
    return 'unreadable'
  }
}

// A long window can outlast the statement timeout inside the base (the rollup
// before BOb-engine #124). The page still reads, without the states: then no
// row total is shown, and it says so.
async function readStates(db: PoolClient, orgId: string, w: { from: Date; to: Date; channelIds: string[] }) {
  await db.query('SAVEPOINT bob_states_read')
  try {
    const cells = await readCellStates(db, orgId, w)
    await db.query('RELEASE SAVEPOINT bob_states_read')
    return { cells, sinEstados: false }
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT bob_states_read')
    console.error('tablero: cell states failed', e)
    return { cells: null, sinEstados: true }
  }
}

export async function readTablero(
  orgId: string, q: Query, source?: Pool, canales: string[] | null = null,
): Promise<TableroRead> {
  return asBobApp(orgId, async (db) => {
    const scope = await readScope(db, q)
    const selected = elegidos(scope.channels, canales)
    const w = { ...scope.window, channelIds: selected.map((c) => c.id) }
    const all = scope.channels.map((c) => c.id)
    const durations = await readInteractionDurations(db, { ...w, channelIds: all })
    // The window just before, of the same length: what the arrow compares with.
    const previous = await readInteractionDurations(db, {
      from: new Date(2 * w.from.getTime() - w.to.getTime()), to: w.from, channelIds: w.channelIds,
    })
    const { cells, sinEstados } = await readStates(db, orgId, w)
    const counts = await readMetricCounts(db, w)
    const responseTimes = await readResponseTimes(db, w)
    const totals = sinEstados ? 'unreadable' as const : await readRowTotals(db, orgId, w)
    const available = await readAvailable(db, orgId, w.channelIds)
    const sentiment = await readSentimentRollup(db, orgId, w)
    // Colours are of the live views only.
    const status = q.range === 'now' || q.range === 'today' ? await readStatus(db, orgId, w.to, w.channelIds) : null
    return {
      channels: scope.channels, selected, window: w, watermark: scope.watermark,
      durations, previous, cells, sinEstados, counts, responseTimes, totals, available, sentiment, status,
    }
  }, source)
}
