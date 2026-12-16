// What the dashboard at `/` (BOB-50) reads, as bob_app under the box's org
// claim, with the same readers as the /bob screens. One transaction, so every
// piece of the page is of the same moment.
import type { Pool, PoolClient } from 'pg'
import { asBobApp } from './db.ts'
import { readDrilldown, type DrilldownRead } from './drilldown-reader.ts'
import type { Instancias } from './tablero-quien.ts'
import { readAvailable } from './available-db.ts'
import { readCellStates, readRowTotals } from './cell-state.ts'
import { readInteractionDurations, readMetricCounts, readResponseTimes, readScope, type Query } from './projection-reader.ts'
import { readSentimentRollup } from './sentiment-db.ts'
import { readStatusRows } from './thresholds-db.ts'
import type { StatusRow } from './thresholds.ts'
import { BUCKET_MS } from './matrix.ts'
import { elegidos } from './tablero-filtros.ts'
import type { DetalleMetrica } from './tablero-panel.ts'
import type { TableroRead } from './tablero.ts'

// The last hour of buckets: a breached subject whose newest bucket is absent
// stays breached (§4), so the newest evaluated one has to be in the frame.
const STATUS_BUCKETS = 12

// The metrics limited in seconds; none on a base without BOb-engine 0.2.
async function readDuraciones(db: PoolClient): Promise<string[]> {
  return (await db.query(`
    SELECT DISTINCT k.metric FROM bob.cell_catalog k WHERE to_jsonb(k)->>'threshold_unit' = 'seconds'`))
    .rows.map((r) => r.metric as string)
}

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
    const duraciones = status ? await readDuraciones(db) : []
    return {
      duraciones,
      channels: scope.channels, selected, window: w, watermark: scope.watermark,
      durations, previous, cells, sinEstados, counts, responseTimes, totals, available, sentiment, status,
    }
  }, source)
}

// A metric's panel: its counts per channel and actor, and its newest buckets.
const RECIENTES = 12
export async function readDetalleMetrica(
  orgId: string, metric: string, w: { from: Date; to: Date; channelIds: string[] }, source?: Pool,
): Promise<DetalleMetrica> {
  return asBobApp(orgId, async (db) => {
    const frame = [metric, w.from, w.to, w.channelIds]
    const where = 'WHERE metric_id = $1 AND bucket_start >= $2 AND bucket_start < $3 AND channel_id = ANY($4::uuid[])'
    const porCanal = (await db.query(`
      SELECT channel_id, actor_type, sum(event_count)::int AS value FROM bob.proj_metric_counts ${where}
       GROUP BY channel_id, actor_type`, frame)).rows as DetalleMetrica['porCanal']
    const recientes = (await db.query(`
      SELECT channel_id, bucket_start, sum(event_count)::int AS value, bool_or(NOT sealed) AS open
        FROM bob.proj_metric_counts ${where}
       GROUP BY channel_id, bucket_start ORDER BY bucket_start DESC, channel_id LIMIT ${RECIENTES}`, frame)).rows as DetalleMetrica['recientes']
    return { porCanal, recientes }
  }, source)
}

// Who is behind one count: the drill-down the /bob screen reads, plus the
// instances each AI agent reports.
export async function readQuien(
  orgId: string, metric: string, actorType: string, w: { from: Date; to: Date }, source?: Pool,
): Promise<{ read: DrilldownRead; instancias: Instancias[] }> {
  const read = await readDrilldown(orgId, { metric, actor_type: actorType, from: w.from.toISOString(), to: w.to.toISOString() }, source)
  const ids = read.actors.map((x) => x.id)
  const instancias = ids.length === 0 ? [] : await asBobApp(orgId, async (db) => (await db.query(
    'SELECT id, instances_live, instances_total FROM bob.actors WHERE id = ANY($1::uuid[])', [ids])).rows as Instancias[], source)
  return { read, instancias }
}
