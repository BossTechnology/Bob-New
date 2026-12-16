// The panel's Configuración tab: the limit and responses of one metric, with
// the same cards and editors as /bob/thresholds and the same write routes.
import { metricLabel } from '@/lib/bob/thresholds.ts'
import { readThresholdsScreen } from '@/lib/bob/thresholds-db.ts'
import type { Query } from '@/lib/bob/projection-reader.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { readBots, readContactos } from '@/lib/bob/tablero-ajustes-db.ts'
import { NewThreshold } from '../bob/thresholds/threshold-editor'
import { ThresholdCard } from '../bob/thresholds/view'
import { Nota } from './centros'
import { NuevaRespuesta, Quitar } from './gestion'
import styles from './tablero.module.css'

export async function limitesDePanel(orgId: string, metrica: string | null, a: Audience, canEdit: boolean, periodo: Query) {
  if (!metrica) return <Nota>Esta pieza no tiene límites propios.</Nota>
  try {
    // The status of the last sealed hour, whatever period the board shows.
    const todo = await readThresholdsScreen(orgId, { tz: periodo.tz })
    // ARep exists in the model and is never shown on the dashboard.
    const read = { ...todo, status: todo.status.filter((r) => r.actor_type !== 'arep') }
    if (!read.metrics.includes(metrica)) return <Nota>BOb todavía no evalúa límites de duración.</Nota>
    const mios = read.thresholds.filter((t) => t.metric_id === metrica)
    // Who can be told and what can run: only a writer sees the forms.
    const [contactos, bots] = canEdit ? await Promise.all([readContactos(orgId), readBots(orgId)]) : [[], []]
    return (
      <div className={styles.limites}>
        {mios.length === 0 && <Nota>Esta métrica no tiene límite.</Nota>}
        {mios.map((t) => (
          <ThresholdCard
            key={t.id} t={t} a={a} canEdit={canEdit} read={read} compacto dias
            quitarRespuesta={canEdit ? (id) => <Quitar url={`/api/bob/responses/${id}`} aviso="¿Quitar esta respuesta?" /> : undefined}
            gestion={canEdit ? (
              <>
                <NuevaRespuesta padre="threshold_id" id={t.id} contactos={contactos} bots={bots} />
                {t.scope_kind === 'company' && (
                  <Quitar url={`/api/bob/thresholds/${encodeURIComponent(t.metric_id)}`} texto="Quitar umbral" aviso="¿Quitar este umbral y sus respuestas? BOb deja de evaluarlo." />
                )}
              </>
            ) : undefined}
          />
        ))}
        {canEdit && !mios.some((t) => t.scope_kind === 'company') && (
          <section>
            <h3>Nuevo umbral</h3>
            <NewThreshold metrics={[{ id: metrica, label: metricLabel(metrica, a), duration: read.durations?.includes(metrica) }]} defaults={read.defaults} />
          </section>
        )}
      </div>
    )
  } catch (e) {
    console.error('tablero: thresholds tab failed', e)
    return <Nota>No se pudieron leer los límites en este momento.</Nota>
  }
}
