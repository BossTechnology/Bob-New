// What the dashboard at `/` (BOB-50) reads, as bob_app under the box's org
// claim, with the same readers as the /bob screens. One transaction, so every
// piece of the page is of the same moment.
import type { Pool } from 'pg'
import { asBobApp } from './db.ts'
import { readCellStates } from './cell-state.ts'
import { readInteractionDurations, readScope, type Query } from './projection-reader.ts'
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
    return {
      channels: scope.channels, selected: scope.selected, window: w, watermark: scope.watermark,
      durations, previous, cells,
    }
  }, source)
}
