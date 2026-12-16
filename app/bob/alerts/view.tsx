// The alerts screen (Slice 5): the list and the detail of an alert. Fired,
// escalated, recovered and suppressed, on the bucket's clock: the sealed bucket
// the alert is about, never the instant the evaluator wrote the row (spec §7).
// Read only: alerts are written by the evaluator alone (F-53).
import Link from 'next/link'
import { ACTOR_LABEL } from '@/lib/bob/matrix.ts'
import { cifraLimite, ALERT_KIND_LABEL, bucketEnd, clearsAtBucketEnd, durationLabel, intentionReasonText, metricLabel,
  type AlertKind, } from '@/lib/bob/thresholds.ts'
import type { AlertDetail, AlertItem, FilterKind } from '@/lib/bob/alerts-db.ts'
import type { EvaluationCycle } from '@/lib/bob/evaluation-cycle.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { ScreenNav } from '../screen-parts'
import { CycleLine } from '../cycle-line'
import { BucketClock, InstantClock } from '../bucket-clock'
import matrix from '../performance/matrix.module.css'
import styles from '../umbrales.module.css'

const KIND_CLASS: Record<AlertKind, string | undefined> = {
  fired: styles.kindFired, escalated: styles.kindEscalated, recovered: styles.kindRecovered,
  suppressed: styles.kindSuppressed, other: undefined,
}

export const FILTERS: [FilterKind | undefined, string][] = [
  [undefined, 'Todas'], ['fired', 'Disparadas'], ['escalated', 'Escaladas'], ['recovered', 'Recuperadas'], ['suppressed', 'Suprimidas'],
]

export function KindBadge({ kind }: { kind: AlertKind }) {
  return <span className={`${styles.kind} ${KIND_CLASS[kind] ?? ''}`}>{ALERT_KIND_LABEL[kind]}</span>
}

const actorText = (actor: string | null) => (actor ? ACTOR_LABEL[actor as keyof typeof ACTOR_LABEL] ?? actor : 'Canal')
const severityText = (s: string | null) => (s === 'critical' ? 'crítica' : s === 'warning' ? 'advertencia' : '—')

export function AlertsListView({ a, alerts, truncated, filter, cycle }: {
  a: Audience; alerts: AlertItem[]; truncated: boolean; filter?: FilterKind; cycle: EvaluationCycle
}) {
  const tech = a === 'technical'
  return (
    <main className={matrix.page}>
      <ScreenNav current="alerts" />
      <div className={matrix.sectionLabel}>{tech ? 'Alertas · alert_log' : 'Alertas'}</div>
      <nav className={matrix.channels}>
        {FILTERS.map(([k, label]) => (
          <Link key={label} href={k ? `/bob/alerts?kind=${k}` : '/bob/alerts'} className={k === filter ? matrix.on : undefined}>{label}</Link>
        ))}
      </nav>
      <CycleLine cycle={cycle} />
      {alerts.length === 0
        ? cycle.last === null ? null : <p className={matrix.legend}>No hay alertas{filter ? ' de este tipo' : ''}.</p>
        : (
          <table className={matrix.table}>
            <thead><tr><th>Tipo</th><th>Métrica</th><th>Canal · actor</th><th>Bucket</th><th>Valor / límite</th><th>Severidad</th></tr></thead>
            <tbody>
              {alerts.map((al) => (
                <tr key={al.id}>
                  <td><KindBadge kind={al.kind} /></td>
                  <td><Link className={styles.link} href={`/bob/alerts/${al.id}`}>{metricLabel(al.metric_id, a)}</Link></td>
                  <td>{al.channel_name ?? '—'} · {actorText(al.actor_type)}</td>
                  <td>{al.bucket_start ? <BucketClock start={al.bucket_start.getTime()} technical={tech} /> : '—'}</td>
                  <td>{cifraLimite(al.value, al.duration === true)} / {cifraLimite(al.threshold, al.duration === true)}</td>
                  <td>{severityText(al.severity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {truncated ? <p className={matrix.legend}>Se muestran las más recientes; hay más.</p> : null}
      <p className={matrix.legend}>
        El bucket es el reloj de la alerta: el periodo sellado del que habla, no el instante en que se escribió.
        {' · '}Suprimida: la alerta existe y sus límites de salida (D-31) rechazaron la intención; el motivo está en el detalle.
        {' · '}Una infracción dentro de una ventana pico no escribe alerta.
      </p>
    </main>
  )
}

export function AlertDetailView({ a, d }: { a: Audience; d: AlertDetail }) {
  const tech = a === 'technical'
  const al = d.alert
  const start = al.bucket_start
  const end = start ? bucketEnd(start) : null
  return (
    <main className={matrix.page}>
      <ScreenNav current="alerts" />
      <div className={matrix.sectionLabel}><Link href="/bob/alerts">Alertas</Link> / {metricLabel(al.metric_id, a)}</div>
      <section className={styles.card}>
        <div className={styles.cardHead}>
          <span className={styles.cardTitle}><KindBadge kind={al.kind} /> {metricLabel(al.metric_id, a)}</span>
          <span className={styles.dim}>{al.channel_name ?? '—'} · {actorText(al.actor_type)}</span>
        </div>
        <dl className={styles.clock}>
          <dt>Bucket</dt>
          <dd>{start ? <BucketClock start={start.getTime()} technical={tech} /> : 'sin bucket'}</dd>
          <dt>Valor / límite</dt><dd>{cifraLimite(al.value, al.duration === true)} / {cifraLimite(al.threshold, al.duration === true)}</dd>
          <dt>Severidad</dt><dd>{severityText(al.severity)}</dd>
          {tech ? <><dt>Escrita</dt><dd><InstantClock at={al.created_at.getTime()} technical /></dd></> : null}
          {tech && al.subject_key ? <><dt>Sujeto</dt><dd><code>{al.subject_key}</code></dd></> : null}
        </dl>
        {d.escalates
          ? <p className={matrix.meta}>Escala la alerta <Link className={styles.link} href={`/bob/alerts/${d.escalates.id}`}>{ALERT_KIND_LABEL[d.escalates.kind].toLowerCase()} del {d.escalates.bucket_start ? <BucketClock start={d.escalates.bucket_start.getTime()} technical={tech} /> : 'mismo sujeto'}</Link>: una vez por incumplimiento, un paso arriba.</p>
          : null}
      </section>

      {d.effective ? (
        <section className={styles.card}>
          <div className={styles.cardTitle}>Reloj de bucket</div>
          <dl className={styles.clock}>
            <dt>Enfriamiento</dt>
            <dd>
              {durationLabel(d.effective.cooldown_seconds)}
              {end && (al.kind === 'fired' || al.kind === 'suppressed')
                ? <> · puede volver a disparar desde el bucket que termina <InstantClock at={clearsAtBucketEnd(end, d.effective.cooldown_seconds).getTime()} technical={tech} /></>
                : null}
            </dd>
            <dt>Escalamiento</dt><dd>{durationLabel(d.effective.escalation_after_seconds)} de incumplimiento sostenido</dd>
            <dt>Recuperación</dt><dd>{durationLabel(d.effective.recovery_dwell_seconds)} dentro del límite</dd>
            {d.state?.breached_since ? <><dt>Incumplimiento desde</dt><dd><InstantClock at={d.state.breached_since.getTime()} technical={tech} /></dd></> : null}
            {d.state?.last_fired_at ? <><dt>Último disparo</dt><dd><InstantClock at={d.state.last_fired_at.getTime()} technical={tech} /></dd></> : null}
            {d.state?.inside_since ? <><dt>Dentro del límite desde</dt><dd><InstantClock at={d.state.inside_since.getTime()} technical={tech} /></dd></> : null}
            {tech && d.state?.last_bucket_evaluated ? <><dt>Último bucket evaluado</dt><dd><InstantClock at={d.state.last_bucket_evaluated.getTime()} technical /></dd></> : null}
          </dl>
          <p className={styles.dim}>Todos los plazos se cuentan en buckets de 5 minutos: un plazo pasó cuando el fin del bucket actual menos el instante de referencia lo alcanza.</p>
        </section>
      ) : null}

      {d.intentions.length > 0 ? (
        <section className={styles.card}>
          <div className={styles.cardTitle}>Intenciones</div>
          <ul className={styles.list}>
            {d.intentions.map((i) => (
              <li key={i.id}>
                {i.state === 'suppressed'
                  ? <><span className={`${styles.kind} ${styles.kindSuppressed}`}>Suprimida</span> {i.suppressed_reason ? intentionReasonText(i.suppressed_reason) : ''}</>
                  : i.state === 'drained' ? 'Entregada al ejecutor.' : i.state === 'awaiting_approval' ? 'Espera aprobación.' : 'En cola.'}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={styles.card}>
        <div className={styles.cardTitle}>Historia del sujeto</div>
        <ul className={styles.list}>
          {d.timeline.map((t) => (
            <li key={t.id}>
              <KindBadge kind={t.kind} />{' '}
              {t.id === al.id ? <strong>esta alerta</strong> : <Link className={styles.link} href={`/bob/alerts/${t.id}`}>ver</Link>}
              {' · '}{t.bucket_start ? <BucketClock start={t.bucket_start.getTime()} technical={tech} /> : '—'}
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
