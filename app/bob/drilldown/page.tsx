// Slice 7, the actor level: from one cell of the Performance matrix (a metric
// and an actor type over a window), who is behind it. The database resolves every
// cell (bob.bob_actor_cell_state and its siblings); this page only paints them.
// A human on shift with no events is a 0 the database derived; a human off shift,
// an actor nobody observed and an unconfigured channel are never a 0. What the
// channel counted and no actor claims is its own line, with its figure.
//
// Same gate as the three screens: the box's GoTrue session, and a read as bob_app.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor, readError, technicalMeta, type Audience } from '@/lib/bob/screen-copy.ts'
import { ACTOR_LABEL, type ActorType } from '@/lib/bob/matrix.ts'
import { BobConfigError, UnknownChannelError, boxOrgId } from '@/lib/bob/projection-reader.ts'
import { checkCell, readDrilldown, type ActorInfo, type DrilldownRead } from '@/lib/bob/drilldown-reader.ts'
import {
  markerOf, metricLabel, paintActorTotal, remainderLines, remainderOf, summarizeActors, tallyText,
  type ActorSummary,
} from '@/lib/bob/drilldown.ts'
import { Forbidden, PaintView, ReadError, ScreenNav, Unavailable, windowQs } from '../screen-parts'
import { LocalWindow } from '../local-window'
import { Alerts, Hour, Markers } from '../drilldown-parts'
import styles from '../performance/matrix.module.css'

export const dynamic = 'force-dynamic'

type Search = Promise<{ from?: string; to?: string; channel?: string; metric?: string; actor_type?: string }>

// The newest periods of each channel get a link to their detail.
const BUCKETS_SHOWN = 24

export default async function DrilldownPage({ searchParams }: { searchParams: Search }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  const q = await searchParams

  try { checkCell(q) } catch { notFound() }

  let read: DrilldownRead
  try {
    read = await readDrilldown(boxOrgId(), q)
  } catch (e) {
    if (e instanceof UnknownChannelError) notFound()
    if (!(e instanceof BobConfigError)) console.error('bob/drilldown: read failed', e)
    const err = readError('performance', a, e instanceof BobConfigError ? e.message : null)
    return <ReadError label={err.label} message={err.message} />
  }

  const { from, to } = read.window
  const actorLabel = ACTOR_LABEL[read.actorType as ActorType] ?? read.actorType
  const title = `${a === 'technical' ? 'Detalle por actor' : 'Detalle por agente'} · ${metricLabel(read.metric)} · ${actorLabel}`
  const back = `/bob/performance${windowQs(from, to)(q.channel)}`

  const header = (
    <>
      <ScreenNav current="performance" />
      <div className={styles.sectionLabel}>{title}</div>
      <p className={styles.meta}>
        <Link href={back} className={styles.back}>← Volver a Rendimiento</Link>{' · '}
        {a === 'viewer'
          ? <LocalWindow from={from.getTime()} to={to.getTime()} />
          : technicalMeta({ from, to }, { orgId: read.orgId }).map((m, i) => (
            <span key={m.label}>{i > 0 ? ' · ' : null}{m.label} <code>{m.value}</code></span>
          ))}
      </p>
    </>
  )

  if (!read.present) {
    return (
      <main className={styles.page}>
        {header}
        <p className={styles.error}>
          {a === 'technical'
            ? 'Esta base no tiene el detalle por actor (Slice 7 de BOb-engine).'
            : 'El detalle por agente no está disponible.'}
        </p>
      </main>
    )
  }

  const summaries = summarizeActors(read.cells)
  const names = new Map(read.actors.map((x) => [x.id, x]))
  const channels = read.selected.filter((c) =>
    summaries.some((s) => s.channel_id === c.id)
    || read.unattributed.some((u) => u.channel_id === c.id)
    || read.markers.some((m) => m.channel_id === c.id))

  return (
    <main className={styles.page}>
      {header}

      {channels.length === 0
        ? <p className={styles.meta}>No hay celdas por agente para esta métrica en este periodo.</p>
        : channels.map((c) => {
          const mine = summaries.filter((s) => s.channel_id === c.id).sort((x, y) => nameOf(names.get(x.actor_id), a).localeCompare(nameOf(names.get(y.actor_id), a), 'es'))
          const rem = remainderLines(remainderOf(read.unattributed, c.id), a)
          const buckets = read.markers.filter((m) => m.channel_id === c.id)
          return (
            <section key={c.id}>
              <div className={styles.subLabel}>{c.name}</div>
              {mine.length === 0
                ? <p className={styles.meta}>Sin celdas por agente en este canal.</p>
                : <ActorTable rows={mine} names={names} a={a} />}
              {rem.map((t) => <p key={t} className={styles.remainder}>{t}</p>)}
              {buckets.length === 0 ? null : (
                <table className={styles.dTable}>
                  <thead><tr><th>{a === 'technical' ? 'Bucket' : 'Periodo'}</th><th /></tr></thead>
                  <tbody>
                    {buckets.slice(0, BUCKETS_SHOWN).map((m) => (
                      <tr key={m.bucket_start.toISOString()}>
                        <td>
                          <Link href={bucketUrl(c.id, read, m.bucket_start)} className={styles.drillLink}>
                            <Hour at={m.bucket_start} a={a} />
                          </Link>
                        </td>
                        <td><Markers m={markerOf(read.markers, c.id, m.bucket_start)} a={a} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {buckets.length > BUCKETS_SHOWN
                ? <p className={styles.meta}>Se muestran los {BUCKETS_SHOWN} más recientes de {buckets.length}.</p> : null}
            </section>
          )
        })}

      <Alerts alerts={read.alerts} a={a} bucketHref={(r) => bucketUrl(r.channel_id, read, r.bucket_start)} />
    </main>
  )
}

const bucketUrl = (channel: string, read: DrilldownRead, bucket: Date) =>
  `/bob/drilldown/bucket?${new URLSearchParams({
    channel, metric: read.metric, actor_type: read.actorType, bucket: bucket.toISOString(),
  })}`

// The technical audience reads the name and the id; the viewer, the name.
function nameOf(x: ActorInfo | undefined, a: Audience): string {
  return x?.display_name ?? (a === 'technical' ? (x?.display_id ?? 'actor desconocido') : 'Sin nombre')
}

function ActorTable({ rows, names, a }: { rows: ActorSummary[]; names: Map<string, ActorInfo>; a: Audience }) {
  return (
    <table className={styles.dTable}>
      <thead>
        <tr>
          <th>{a === 'technical' ? 'Actor' : 'Agente'}</th>
          <th>Total</th>
          {a === 'technical' ? <th>Buckets por estado</th> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => {
          const info = names.get(s.actor_id)
          return (
            <tr key={s.actor_id}>
              <td>
                {nameOf(info, a)}
                {a === 'technical' && info?.display_name ? <span className={styles.sub}>{info.display_id}</span> : null}
              </td>
              <td className={styles.num}><PaintView p={paintActorTotal(s, a)} /></td>
              {a === 'technical' ? <td>{tallyText(s)}</td> : null}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
