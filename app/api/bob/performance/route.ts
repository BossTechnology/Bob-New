// GET /api/bob/performance — the Performance matrix over bob's projections.
import { buildMatrix } from '@/lib/bob/matrix.ts'
import { readPerformance } from '@/lib/bob/projection-reader.ts'
import { buildQueues } from '@/lib/bob/queue.ts'
import { screenJson } from '@/lib/bob/screen-api.ts'

export const dynamic = 'force-dynamic'

export function GET(request: Request) {
  return screenJson(request, async (orgId, q) => {
    const r = await readPerformance(orgId, q)
    return {
      window: r.window, watermark: r.watermark, channels: r.channels, cellStates: r.cells !== null,
      matrix: buildMatrix(r.counts, r.responseTimes, r.selected, r.cells, r.totals, r.available),
      // Contract §6.9: one row per queue, never a total across queues.
      queues: buildQueues(r.queues, r.selected, r.queueAt),
    }
  })
}
