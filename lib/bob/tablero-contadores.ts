// The header's figures, each read on its own: one that fails is absent, not zero.
import type { Pool } from 'pg'
import { readAlerts } from './alerts-db.ts'
import { readAnomaliesScreen } from './anomalies-db.ts'
import type { Query } from './projection-reader.ts'
import { enCola } from './tablero-centros.ts'
import { readCola } from './tablero-cola.ts'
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

// Anomalies follow the period; alerts and actions are what is open now.
export async function readContadores(orgId: string, source?: Pool, periodo: Query = {}): Promise<Contadores> {
  return {
    anomalias: await leer('anomaly', async () => {
      const s = await readAnomaliesScreen(orgId, periodo, source)
      // Source not confirmed up to now: there may be more than these.
      if (!s.present || (s.sourceAbsent && s.detections.length === 0)) return null
      return { n: s.detections.length, mas: s.sourceAbsent, que: 'anomalías en el periodo' }
    }),
    alertas: await leer('alert', async () => {
      const r = await readAlerts(orgId, { limit: MAX }, source)
      return { n: alertasAbiertas(r.alerts), mas: r.truncated, que: 'alertas sin recuperar' }
    }),
    alarmas: await leer('alarm', async () => {
      const r = await readCola(orgId, 'alarm', source)
      return { n: r.items.filter(enCola).length, mas: r.truncated, que: 'alarmas en cola, sin enviar' }
    }),
    acciones: await leer('action', async () => {
      const r = await readCola(orgId, 'action', source)
      return { n: r.items.filter(enCola).length, mas: r.truncated, que: 'acciones en cola, sin enviar' }
    }),
  }
}
