// The header's figures, each read on its own: one that fails is absent, not zero.
import type { Pool } from 'pg'
import { readActions } from './actions-db.ts'
import { readAlerts } from './alerts-db.ts'
import { readAnomaliesScreen } from './anomalies-db.ts'
import { alertasAbiertas, type Contador, type Contadores } from './tablero-alertas.ts'

const MAX = 500

async function leer(nombre: string, f: () => Promise<Contador>): Promise<Contador> {
  try {
    return await f()
  } catch (e) {
    console.error(`tablero: ${nombre} count failed`, e)
    return null
  }
}

export async function readContadores(orgId: string, source?: Pool): Promise<Contadores> {
  return {
    anomalias: await leer('anomaly', async () => {
      const s = await readAnomaliesScreen(orgId, {}, source)
      // Source not confirmed up to now: there may be more than these.
      if (!s.present || (s.sourceAbsent && s.detections.length === 0)) return null
      return { n: s.detections.length, mas: s.sourceAbsent, que: 'anomalías en las últimas 24 horas' }
    }),
    alertas: await leer('alert', async () => {
      const r = await readAlerts(orgId, { limit: MAX }, source)
      return { n: alertasAbiertas(r.alerts), mas: r.truncated, que: 'alertas sin recuperar' }
    }),
    acciones: await leer('action', async () => {
      const r = await readActions(orgId, { limit: MAX }, source)
      const n = r.actions.filter((a) => a.state === 'queued' || a.state === 'awaiting_approval').length
      return { n, mas: r.truncated, que: 'acciones en cola, sin enviar' }
    }),
  }
}
