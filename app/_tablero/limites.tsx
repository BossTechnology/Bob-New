// The panel's Configuración tab: the limit and responses of one metric, drawn as
// the demo draws them and saved through the same write routes as /bob/thresholds.
import { metricLabel } from '@/lib/bob/thresholds.ts'
import { readThresholds } from '@/lib/bob/thresholds-db.ts'
import { NewThreshold } from '../bob/thresholds/threshold-editor'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { Nota } from './centros'
import { Respuestas } from './respuestas'
import { Umbral } from './umbral'
import styles from './tablero.module.css'

export async function limitesDePanel(orgId: string, metrica: string | null, a: Audience, canEdit: boolean) {
  if (!metrica) return <Nota>Esta pieza no tiene límites propios.</Nota>
  try {
    const read = await readThresholds(orgId)
    if (!read.metrics.includes(metrica)) return <Nota>BOb todavía no evalúa límites de duración.</Nota>
    const t = read.thresholds.find((x) => x.metric_id === metrica && x.scope_kind === 'company')
    if (!t) {
      return (
        <div className={styles.limites}>
          <Nota>Esta métrica no tiene límite.</Nota>
          {canEdit && (
            <section>
              <h3>Nuevo umbral</h3>
              <NewThreshold metrics={[{ id: metrica, label: metricLabel(metrica, a), duration: read.durations?.includes(metrica) }]} defaults={read.defaults} />
            </section>
          )}
        </div>
      )
    }
    return (
      <div className={styles.limites}>
        <Umbral
          puedeEditar={canEdit}
          t={{
            metricId: t.metric_id, duracion: read.durations?.includes(t.metric_id) === true, upper: t.upper_bound, lower: t.lower_bound,
            peakMode: t.peak_mode, windows: t.peak_windows, zonas: read.zonas === true, zona: t.peak_timezone ?? null,
            cooldown: t.cooldown_seconds, escalation: t.escalation_after_seconds, dwell: t.recovery_dwell_seconds,
          }}
        >
          <Respuestas lista={read.responses.filter((r) => r.threshold_id === t.id)} puedeEditar={canEdit} duracion={read.durations?.includes(t.metric_id) === true} />
        </Umbral>
      </div>
    )
  } catch (e) {
    console.error('tablero: thresholds tab failed', e)
    return <Nota>No se pudieron leer los límites en este momento.</Nota>
  }
}
