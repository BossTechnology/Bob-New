// Pieces the two drill-down screens share. Painting only: no rule lives here.
import Link from 'next/link'
import {
  alertComparison, rebuiltText, unvouchedText, unvouchedTitle, instantText, hourText,
  type AlertRow, type Marker,
} from '@/lib/bob/drilldown.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import styles from './performance/matrix.module.css'
import { LocalInstant } from './local-time'

// A time: technical reads UTC, as the technical screens read ISO instants; the
// viewer reads it in the browser's own zone.
export function Hour({ at, a }: { at: Date; a: Audience }) {
  return a === 'viewer' ? <LocalInstant at={at.getTime()} kind="hour" /> : <span title={instantText(at, 'UTC')}>{hourText(at, 'UTC')} UTC</span>
}

export function Instant({ at, a }: { at: Date; a: Audience }) {
  return a === 'viewer' ? <LocalInstant at={at.getTime()} kind="instant" /> : <span>{instantText(at, 'UTC')}</span>
}

// D-33: «reconstruido a las <hora>, después de sellarse este bucket», and
// «unvouched», each only when the database says so.
export function Markers({ m, a }: { m: Pick<Marker, 'rebuilt_at' | 'unvouched'> | undefined; a: Audience }) {
  if (!m || (!m.rebuilt_at && !m.unvouched)) return null
  return (
    <>
      {m.rebuilt_at
        ? (
          <span className={styles.marker} title={a === 'technical' ? instantText(m.rebuilt_at, 'UTC') : undefined}>
            {a === 'viewer' ? <LocalInstant at={m.rebuilt_at.getTime()} kind="rebuilt" /> : rebuiltText(m.rebuilt_at, a, 'UTC')}
          </span>
        )
        : null}
      {m.unvouched ? <span className={styles.marker} title={unvouchedTitle(a)}>{unvouchedText(a)}</span> : null}
    </>
  )
}

// The alert's detail: the figure it fired on beside the one the cell shows now.
export function Alerts({ alerts, a, bucketHref }: { alerts: AlertRow[]; a: Audience; bucketHref?: (r: AlertRow) => string }) {
  if (alerts.length === 0) return null
  return (
    <>
      <div className={styles.sectionLabel}>{a === 'technical' ? 'Alertas de la celda' : 'Alertas'}</div>
      {alerts.map((r) => {
        const c = alertComparison(r, a)
        return (
          <div key={r.alert_id} className={styles.alertBox}>
            <span>
              {a === 'technical' ? `${r.alert_type} · ${r.severity}` : `Alerta (${r.severity})`}
              {' · '}
              {bucketHref
                ? <Link href={bucketHref(r)} className={styles.drillLink}><Hour at={r.bucket_start} a={a} /></Link>
                : <Hour at={r.bucket_start} a={a} />}
              {a === 'technical' && r.escalates_alert_id ? ` · escala la alerta ${r.escalates_alert_id.slice(0, 8)}` : null}
            </span>
            <span>
              Cifra al disparar: <b>{c.atFiring}</b> · Cifra actual: <b>{c.now}</b>
              {r.bound !== null ? <> · Límite: <b>{r.bound}</b></> : null}
            </span>
            {c.note ? <span className={styles.alertNote}>{c.note}</span> : null}
          </div>
        )
      })}
    </>
  )
}
