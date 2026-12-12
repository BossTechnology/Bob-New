// The anomalies screen (Slice 8, phase 1): Flink's detections of the period,
// with the channel they are about («Toda la organización» when they are
// organization-wide) and Flink's confidence. Painting only: whether the source
// was live is bob_detections' to say. When it says absent, this screen says
// it first, and never paints «no anomalies». Read only: no form, no button.
import type { Audience } from '@/lib/bob/screen-copy.ts'
import {
  anomaliesAbsentText, anomaliesMissingText, anomaliesNoneText, confidenceText,
} from '@/lib/bob/screen-copy.ts'
import type { AnomaliesScreen, DetectionRow } from '@/lib/bob/anomalies-db.ts'
import { ChannelPicker, ScreenHeader, ScreenNav, windowQs } from '../screen-parts'
import { InstantClock } from '../bucket-clock'
import styles from '../performance/matrix.module.css'
import umbrales from '../umbrales.module.css'

// The newest detections of the period.
const SHOWN = 200
const EVIDENCE_CHARS = 240

const evidenceText = (r: DetectionRow) => {
  const parts = [r.infra_evidence, r.business_evidence].filter((e) => e !== null && e !== undefined).map((e) => JSON.stringify(e))
  const text = parts.join(' · ')
  return text.length > EVIDENCE_CHARS ? `${text.slice(0, EVIDENCE_CHARS)}…` : text || '—'
}

function Detections({ rows, read, a }: { rows: DetectionRow[]; read: AnomaliesScreen; a: Audience }) {
  const tech = a === 'technical'
  const name = (id: string | null) => (id === null ? 'Toda la organización' : read.channels.find((c) => c.id === id)?.name ?? '—')
  return (
    <section className={umbrales.card}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Cuándo</th><th>Anomalía</th><th>Canal</th><th>Confianza</th>
            {tech ? <><th>Id</th><th>Correlación</th><th>Evidencia</th></> : null}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, SHOWN).map((r, i) => (
            <tr key={r.detection_id ?? i}>
              <td>{r.detected_at ? <InstantClock at={r.detected_at.getTime()} technical={tech} /> : '—'}</td>
              <td>{r.detection ?? '—'}</td>
              <td>{name(r.channel_id)}</td>
              <td>{confidenceText(r.confidence)}</td>
              {tech ? <><td><code>{r.detection_id ?? '—'}</code></td><td><code>{r.correlation_id ?? '—'}</code></td><td><code>{evidenceText(r)}</code></td></> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > SHOWN ? <p className={styles.meta}>{tech ? `Se muestran las ${SHOWN} más recientes de ${rows.length}.` : `Se muestran las ${SHOWN} más recientes.`}</p> : null}
    </section>
  )
}

function Legend({ a }: { a: Audience }) {
  return a === 'viewer'
    ? <p className={styles.legend}>Las anomalías se muestran, no se evalúan: no generan alertas ni respuestas. «—»: dato que no llegó, no un cero.</p>
    : <p className={styles.legend}>
      Detecciones de bob.bob_detections (source = flink), mostradas y nunca evaluadas: sin alert_log, sin respuesta. Una con canal NULL es de toda la organización y sale con cualquier filtro de canal.
      {' · '}detections_source_absent: sin evidencia de que la fuente llegara al fin de la ventana; ausente no es «ninguna».
    </p>
}

export type AnomaliesViewProps = { a: Audience; read: AnomaliesScreen; currentChannel?: string }

export function AnomaliesView({ a, read, currentChannel }: AnomaliesViewProps) {
  const { from, to } = read.window
  return (
    <main className={styles.page}>
      <ScreenNav current="anomalies" />
      <ScreenHeader screen="anomalies" a={a} from={from} to={to} orgId={read.orgId} watermark={false} />
      <ChannelPicker channels={read.channels} current={currentChannel} qs={windowQs(from, to)} />
      {!read.present
        ? <p className={styles.error}>{anomaliesMissingText(a)}</p>
        : (
          <>
            {read.sourceAbsent
              ? <p className={styles.error} role="status">{anomaliesAbsentText(a, read.detections.length > 0)}</p>
              : null}
            {read.detections.length > 0
              ? <Detections rows={read.detections} read={read} a={a} />
              : read.sourceAbsent ? null : <p className={styles.meta}>{anomaliesNoneText(a)}</p>}
            <Legend a={a} />
          </>
        )}
    </main>
  )
}
