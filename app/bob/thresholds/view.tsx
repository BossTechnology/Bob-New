// The thresholds screen (Slice 5): each threshold with its limits, its three
// durations (set or inherited), its peak windows, the status of every subject it
// reaches and the level of each response. Painting only: "is it breaching" is
// bob_threshold_status, the floors and the sides are the base's.
import type { ReactNode } from 'react'
import { ACTOR_LABEL, type Channel } from '@/lib/bob/matrix.ts'
import {
  alcanceTexto, cifraLimite, durationLabel, metricLabel, statusPaint, subjectStatuses, ventanasTexto, type StatusRow, type StatusTone,
} from '@/lib/bob/thresholds.ts'
import type { ResponseLevelRow, ThresholdRow, ThresholdsScreen } from '@/lib/bob/thresholds-db.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { ChannelPicker, NoteLine, ScreenNav, windowQs } from '../screen-parts'
import { BucketClock } from '../bucket-clock'
import { CycleLine } from '../cycle-line'
import { LevelEditor, NewThreshold, ThresholdEditor } from './threshold-editor'
import matrix from '../performance/matrix.module.css'
import styles from '../umbrales.module.css'

const TONE: Record<StatusTone, string> = {
  critical: styles.critical, warning: styles.warning, near: styles.near, ok: styles.ok, notEvaluated: styles.notEvaluated,
}
const RESPONSE_TYPE: Record<string, string> = { alert: 'Alerta', alarm: 'Alarma', action: 'Acción' }

function Duration({ label, set, effective, a }: { label: string; set: number | null; effective: number; a: Audience }) {
  return (
    <span>
      {label} {durationLabel(effective)}
      {set === null ? <span className={styles.dim}>{a === 'technical' ? ' (hereda del sistema)' : ' (valor del sistema)'}</span> : null}
    </span>
  )
}

function StatusTable({ rows, channels, a, min }: { rows: StatusRow[]; channels: Channel[]; a: Audience; min: boolean }) {
  const subjects = subjectStatuses(rows).sort((x, y) => x.subject_key.localeCompare(y.subject_key))
  if (subjects.length === 0) {
    return <p className={styles.dim}>{a === 'technical' ? 'Ningún sujeto: el umbral no alcanza ningún canal ni actor de la selección.' : 'Este umbral no alcanza nada de lo seleccionado.'}</p>
  }
  const tech = a === 'technical'
  return (
    <table className={matrix.table}>
      <thead><tr><th>Canal</th><th>Actor</th><th>Estado</th><th>Valor / límite</th><th>Último bucket evaluado</th></tr></thead>
      <tbody>
        {subjects.map((s) => {
          const shown = s.lastEvaluated ?? s.latest
          const latest = statusPaint(s.latest, a)
          const last = s.lastEvaluated ? statusPaint(s.lastEvaluated, a) : null
          // The newest bucket may be absent: absent neither ends a breach nor is a zero.
          const stale = s.lastEvaluated !== null && s.latest.status === 'not_evaluated'
          return (
            <tr key={s.subject_key}>
              <td>{channels.find((c) => c.id === s.channel_id)?.name ?? (tech ? s.channel_id : '—')}</td>
              <td>{s.actor_type ? ACTOR_LABEL[s.actor_type as keyof typeof ACTOR_LABEL] ?? s.actor_type : 'Canal'}</td>
              <td>
                <span className={TONE[(last ?? latest).tone]} title={(last ?? latest).title}>{(last ?? latest).text}</span>
                {stale ? <div className={styles.dim} title={latest.title}>{tech ? `Último bucket: ${latest.text}` : 'El último bucket no tiene dato'}</div> : null}
              </td>
              <td>{cifraLimite(shown.value, min)} / {cifraLimite(shown.bound, min)}</td>
              <td><BucketClock start={shown.bucket_start.getTime()} technical={tech} /></td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function ResponseLine({ r, canEdit, min, quitar }: { r: ResponseLevelRow; canEdit: boolean; min: boolean; quitar?: ReactNode }) {
  const buckets = r.sustained_for_seconds === null ? null : Math.ceil(r.sustained_for_seconds / 300)
  return (
    <li>
      <strong>{RESPONSE_TYPE[r.type] ?? r.type}</strong>{r.name ? ` · ${r.name}` : ''}{' — '}
      Nivel {r.trigger_level === null ? 'el límite' : cifraLimite(r.trigger_level, min)}
      {' · '}
      {buckets === null ? 'dispara en el primer bucket sellado' : `sostenido ${durationLabel(r.sustained_for_seconds!)} (${buckets} ${buckets === 1 ? 'bucket' : 'buckets'})`}
      {canEdit ? <LevelEditor responseId={r.id} level={r.trigger_level} sustained={r.sustained_for_seconds} duration={min} /> : null}
      {quitar}
    </li>
  )
}

// One threshold: its limits, durations, status and responses. Also the panel
// of the dashboard at `/`.
// `quitarRespuesta`, `gestion` (create and delete) and `dias` (days and time zone in the peak windows) are the
// dashboard's. Left out, the card is what /bob/thresholds shows, which is frozen.
export function ThresholdCard({ t, a, canEdit, read, compacto = false, dias = false, quitarRespuesta, gestion }: {
  t: ThresholdRow; a: Audience; canEdit: boolean; read: ThresholdsScreen; compacto?: boolean; dias?: boolean
  quitarRespuesta?: (id: string) => ReactNode; gestion?: ReactNode
}) {
  const tech = a === 'technical'
  const min = read.durations?.includes(t.metric_id) === true
  const rows = read.status.filter((r) => r.threshold_id === t.id)
  const responses = read.responses.filter((r) => r.threshold_id === t.id)
  return (
            <section className={styles.card}>
              <div className={styles.cardHead}>
                <span className={styles.cardTitle}>{metricLabel(t.metric_id, a)}</span>
                <span className={styles.dim}>{alcanceTexto(t, read.channels, a)}</span>
              </div>
              {!t.in_catalog
                ? <NoteLine note={{ tone: 'notConfigured', text: tech
                  ? `La métrica «${t.metric_id}» no está en el catálogo: la base evalúa por el nombre del catálogo, así que nada evalúa este umbral.`
                  : 'Este umbral no se evalúa.' }} />
                : null}
              <p className={matrix.meta}>
                Límite superior {cifraLimite(t.upper_bound, min)} · inferior {cifraLimite(t.lower_bound, min)}{min ? ' (promedio)' : ''}
                {' · '}<Duration label="Enfriamiento" set={t.cooldown_seconds} effective={t.effective.cooldown_seconds} a={a} />
                {' · '}<Duration label="Escalamiento" set={t.escalation_after_seconds} effective={t.effective.escalation_after_seconds} a={a} />
                {' · '}<Duration label="Recuperación" set={t.recovery_dwell_seconds} effective={t.effective.recovery_dwell_seconds} a={a} />
              </p>
              <p className={matrix.meta}>
                Horas pico: {t.peak_mode === 'off' ? 'sin ventanas' : t.peak_mode === 'observed' ? 'observado (todavía no soportado: no se evalúa)'
                  : t.peak_windows.length === 0 ? 'manual, sin ventanas' : dias && read.zonas ? `manual · ${ventanasTexto(t.peak_windows, t.peak_timezone)}` : `manual · ${t.peak_windows.map((w) => `${w.start}–${w.end}`).join(', ')} UTC`}
              </p>
              {compacto
                ? <details><summary>Estado por canal y actor</summary><StatusTable rows={rows} channels={read.channels} a={a} min={min} /></details>
                : <StatusTable rows={rows} channels={read.channels} a={a} min={min} />}
              {responses.length > 0
                ? <ul className={styles.list}>{responses.map((r) => <ResponseLine key={r.id} r={r} canEdit={canEdit} min={min} quitar={quitarRespuesta?.(r.id)} />)}</ul>
                : <p className={styles.dim}>Sin respuestas: el umbral se pinta, pero no escribe alertas.</p>}
              {canEdit && t.scope_kind === 'company' && t.in_catalog ? (
                <details>
                  <summary>Editar umbral</summary>
                  <ThresholdEditor technical={tech} t={{
                    metricId: t.metric_id, duration: min, upper: t.upper_bound, lower: t.lower_bound, peakMode: t.peak_mode,
                    windows: t.peak_windows, zone: dias && read.zonas ? t.peak_timezone ?? 'UTC' : undefined, cooldown: t.cooldown_seconds, escalation: t.escalation_after_seconds,
                    dwell: t.recovery_dwell_seconds, defaults: read.defaults,
                  }} />
                </details>
              ) : null}
              {gestion}
            </section>
  )
}

export type ThresholdsViewProps = {
  a: Audience
  canEdit: boolean
  read: ThresholdsScreen
  currentChannel?: string
}

export function ThresholdsView({ a, canEdit, read, currentChannel }: ThresholdsViewProps) {
  const tech = a === 'technical'
  const { from, to } = read.window
  const catalog = read.metrics.map((id) => ({ id, label: metricLabel(id, a), duration: read.durations?.includes(id) }))
  return (
    <main className={matrix.page}>
      <ScreenNav current="thresholds" />
      <div className={matrix.sectionLabel}>{tech ? 'Umbrales · estado y configuración' : 'Umbrales'}</div>
      <p className={matrix.meta}>
        Estado en la última hora sellada: <BucketClock start={from.getTime()} end={to.getTime()} technical={tech} />
      </p>
      <CycleLine cycle={read.cycle} />
      <ChannelPicker channels={read.channels} current={currentChannel} qs={windowQs(from, to)} />

      {read.thresholds.length === 0
        ? <p className={matrix.legend}>No hay umbrales configurados.{canEdit ? ' Crea el primero abajo.' : ''}</p>
        : read.thresholds.map((t) => <ThresholdCard key={t.id} t={t} a={a} canEdit={canEdit} read={read} />)}

      {canEdit ? (
        <section className={styles.card}>
          <div className={styles.cardTitle}>Nuevo umbral</div>
          <NewThreshold metrics={catalog} defaults={read.defaults} />
        </section>
      ) : null}

      <p className={matrix.legend}>
        Cerca del límite: dentro del 20 % y del 10 % del límite, solo se pinta aquí, no genera alerta.
        {' · '}Una ventana pico se evalúa, pero no escribe alertas.
        {' · '}Un bucket sin dato no es un cero: no cuenta como incumplimiento ni como recuperación.
        {tech ? ' · Los mínimos de 300 s y las reglas de las ventanas y del nivel los valida la base: su mensaje es el que se muestra.' : ''}
      </p>
    </main>
  )
}
