// The actions screen: the outbox of BOb, one row per intention with the alert
// that caused it, its state and its date. Read only: no form, no button; BOb
// writes intentions and never transmits them. The intention's content is not
// read, so it cannot be painted.
import Link from 'next/link'
import { ALERT_KIND_LABEL, alertKind, metricLabel } from '@/lib/bob/thresholds.ts'
import type { ActionItem } from '@/lib/bob/actions-db.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { ScreenNav } from '../screen-parts'
import { InstantClock } from '../bucket-clock'
import matrix from '../performance/matrix.module.css'
import styles from '../umbrales.module.css'

const STATE_LABEL: Record<string, string> = {
  queued: 'Pendiente', awaiting_approval: 'Espera aprobación', drained: 'Drenada', suppressed: 'Suprimida',
}
const stateText = (state: string, tech: boolean) => {
  const label = STATE_LABEL[state] ?? 'Otro estado'
  return tech ? `${label} · ${state}` : label
}

export function ActionsView({ a, actions, truncated }: { a: Audience; actions: ActionItem[]; truncated: boolean }) {
  const tech = a === 'technical'
  return (
    <main className={matrix.page}>
      <ScreenNav current="actions" />
      <div className={matrix.sectionLabel}>{tech ? 'Acciones · outbound_queue' : 'Acciones'}</div>
      {actions.length === 0
        ? <p className={matrix.legend}>Sin acciones en cola</p>
        : (
          <table className={matrix.table}>
            <thead><tr><th>Alerta de origen</th><th>Tipo</th><th>Estado</th><th>Fecha</th></tr></thead>
            <tbody>
              {actions.map((x) => (
                <tr key={x.id}>
                  <td>
                    <Link className={styles.link} href={`/bob/alerts/${x.alert_log_id}`}>{metricLabel(x.metric_id, a)}</Link>
                    {x.channel_name ? ` · ${x.channel_name}` : ''}
                  </td>
                  <td>{ALERT_KIND_LABEL[alertKind(x.alert_type, x.state === 'suppressed')]}</td>
                  <td>{stateText(x.state, tech)}</td>
                  <td><InstantClock at={x.created_at.getTime()} technical={tech} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {truncated ? <p className={matrix.legend}>Se muestran las más recientes; hay más.</p> : null}
      <p className={matrix.legend}>
        Solo lectura. BOb escribe cada acción en la cola y no la transmite; aquí se ve la alerta que la causó y su estado.
        {tech ? ' · Fuente: bob.outbound_queue (bob_app), sin el contenido de la intención.' : ''}
      </p>
    </main>
  )
}
