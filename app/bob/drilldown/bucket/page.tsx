// Slice 7, the bucket level: one cell of one channel in one five-minute bucket.
// What bob.bob_cell_detail says (state, figure, where it came from, the D-33
// markers) and the alerts that fired on it, the figure at firing beside the
// current one. Painting only. The viewer reads the figure, the markers and the
// alerts; the provenance and the frame for affected_members are technical.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor, readError } from '@/lib/bob/screen-copy.ts'
import { reasonText } from '@/lib/bob/cell-state.ts'
import { ACTOR_LABEL, type ActorType } from '@/lib/bob/matrix.ts'
import { BobConfigError, UnknownChannelError, boxOrgId } from '@/lib/bob/projection-reader.ts'
import { checkCell, readBucket, type BucketRead } from '@/lib/bob/drilldown-reader.ts'
import { ACTOR_STATE_LABEL, metricLabel, paintActorCell, type CellDetail } from '@/lib/bob/drilldown.ts'
import { Forbidden, PaintView, ReadError, ScreenNav, Unavailable } from '../../screen-parts'
import { Alerts, Instant, Markers } from '../../drilldown-parts'
import styles from '../../performance/matrix.module.css'

export const dynamic = 'force-dynamic'

type Search = Promise<{ channel?: string; metric?: string; actor_type?: string; bucket?: string }>

const LIVENESS: Record<string, string> = {
  traffic: 'el actor tiene fila (tráfico)',
  shift: 'cero derivado del turno (no se escribe en ninguna proyección)',
}

export default async function BucketPage({ searchParams }: { searchParams: Search }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  const q = await searchParams

  try {
    checkCell(q)
    if (!q.bucket || Number.isNaN(new Date(q.bucket).getTime())) throw new BobConfigError('bucket inválido')
  } catch { notFound() }

  let read: BucketRead
  try {
    read = await readBucket(boxOrgId(), q)
  } catch (e) {
    if (e instanceof UnknownChannelError) notFound()
    if (!(e instanceof BobConfigError)) console.error('bob/drilldown/bucket: read failed', e)
    const err = readError('performance', a, e instanceof BobConfigError ? e.message : null)
    return <ReadError label={err.label} message={err.message} />
  }

  const actorLabel = ACTOR_LABEL[read.actorType as ActorType] ?? read.actorType
  const back = `/bob/drilldown?${new URLSearchParams({
    metric: read.metric, actor_type: read.actorType, channel: read.channel.id,
    from: new Date(read.bucket.getTime() - 3_600_000).toISOString(), to: new Date(read.bucket.getTime() + 3_600_000).toISOString(),
  })}`

  const d = read.detail
  return (
    <main className={styles.page}>
      <ScreenNav current="performance" />
      <div className={styles.sectionLabel}>
        {metricLabel(read.metric)} · {actorLabel} · {read.channel.name}
      </div>
      <p className={styles.meta}>
        <Link href={back} className={styles.back}>← Volver al detalle</Link>{' · '}
        <Instant at={read.bucket} a={a} />
      </p>

      {!read.present
        ? (
          <p className={styles.error}>
            {a === 'technical' ? 'Esta base no tiene el detalle por actor (Slice 7 de BOb-engine).' : 'El detalle no está disponible.'}
          </p>
        )
        : !d
          ? <p className={styles.meta}>No hay datos de este periodo.</p>
          : (
            <>
              <p>
                <span className={styles.bigFigure}><PaintView p={paintActorCell(d, a)} /></span>
                <Markers m={d} a={a} />
              </p>
              {a === 'technical' ? <Facts d={d} /> : null}
            </>
          )}

      <Alerts alerts={read.alerts} a={a} />
    </main>
  )
}

function Facts({ d }: { d: CellDetail }) {
  const frame = d.affected_frame as Record<string, string> | null
  return (
    <dl className={styles.facts}>
      <dt>Estado</dt><dd>{ACTOR_STATE_LABEL[d.state]}</dd>
      {d.reasons.length ? <><dt>Razones</dt><dd>{d.reasons.map((r) => <div key={r}>{reasonText(r)}</div>)}</dd></> : null}
      {d.liveness_source ? <><dt>Fuente</dt><dd>{LIVENESS[d.liveness_source] ?? d.liveness_source}</dd></> : null}
      <dt>Sellado</dt><dd>{d.sealed === null ? '—' : d.sealed ? 'sí' : 'no'}</dd>
      <dt>Calculado</dt><dd>{d.computed_at ? <Instant at={d.computed_at} a="technical" /> : '—'}</dd>
      <dt>Watermark</dt><dd>{d.source_watermark ? <Instant at={d.source_watermark} a="technical" /> : '—'}</dd>
      <dt>Alimentador</dt><dd>{d.feeder_version ?? '—'}</dd>
      <dt>Lag</dt><dd>{d.lag_seconds === null ? 'lag no declarado' : `${d.lag_seconds} s`}</dd>
      {frame ? (
        <>
          <dt>Marco</dt>
          <dd>
            <code>{frame.tenant_slug}</code> · <code>{frame.source_key}</code> · <code>{String(frame.from)} → {String(frame.to)}</code>
            {' · '}<code>{frame.metric_id}</code> · <code>{frame.actor_type ?? 'sin actor'}</code>
          </dd>
        </>
      ) : null}
    </dl>
  )
}
