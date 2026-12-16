// What the dashboard at `/` (BOB-50) reads, as bob_app under the box's org
// claim, with the same readers as the /bob screens. One transaction, so every
// piece of the page is of the same moment.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'
import { readAvailable } from './available-db.ts'
import { readCellStates, readRowTotals } from './cell-state.ts'
import { readInteractionDurations, readMetricCounts, readResponseTimes, readScope, type Query } from './projection-reader.ts'
import { readSentimentRollup } from './sentiment-db.ts'
import type { TableroRead } from './tablero.ts'

export async function readTablero(orgId: string, q: Query, source?: Pool): Promise<TableroRead> {
  return asBobApp(orgId, async (db) => {
    const scope = await readScope(db, q)
    const w = scope.window
    const all = scope.channels.map((c) => c.id)
    const durations = await readInteractionDurations(db, { ...w, channelIds: all })
    // The window just before, of the same length: what the arrow compares with.
    const previous = await readInteractionDurations(db, {
      from: new Date(2 * w.from.getTime() - w.to.getTime()), to: w.from, channelIds: w.channelIds,
    })
    const cells = await readCellStates(db, orgId, w)
    const counts = await readMetricCounts(db, w)
    const responseTimes = await readResponseTimes(db, w)
    const totals = await readRowTotals(db, orgId, w)
    const available = await readAvailable(db, orgId, w.channelIds)
    const sentiment = await readSentimentRollup(db, orgId, w)
    return {
      channels: scope.channels, selected: scope.selected, window: w, watermark: scope.watermark,
      durations, previous, cells, counts, responseTimes, totals, available, sentiment,
    }
  }, source)
}
