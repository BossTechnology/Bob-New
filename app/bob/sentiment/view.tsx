// The sentiment screen (Slice 4): the five states of ORGA and of MECA, the
// read-time blend with the organization's mechanical weight, and the label
// failures beside each ORGA distribution. Painting only: whether a cell is
// observed is bob_cell_state's, the blend is bob_sentiment_panel's, the
// weight's range is the base's CHECK. A share is count / labelled, taken here;
// a source that is not observed has no figure, never a 0.
//
// Nothing of D55 (who produces the label, the per-source switch, the
// auto-off): the technical reader is told it is pending, and no switch exists.
import type { Channel } from '@/lib/bob/matrix.ts'
import { paintNotApplicable, sentimentLabel, type Audience } from '@/lib/bob/screen-copy.ts'
import type { SentimentScreen } from '@/lib/bob/sentiment-db.ts'
import {
  D55_PENDING, SENTIMENT_STATES, blendPartialText, failureCells, provisionalTitle, shareText, sourceView, weightLine,
  type PanelRow, type SourceName, type SourceRow,
} from '@/lib/bob/sentiment.ts'
import { ChannelPicker, PaintView, ScreenHeader, ScreenNav, windowQs } from '../screen-parts'
import { BucketClock, InstantClock } from '../bucket-clock'
import { WeightEditor } from './weight-editor'
import styles from '../performance/matrix.module.css'
import umbrales from '../umbrales.module.css'

const SOURCE_LABEL: Record<SourceName, string> = { orga: 'ORGA', meca: 'MECA', blended: 'Mezcla' }
const ORDER: SourceName[] = ['orga', 'meca', 'blended']

// The newest periods of each channel.
const BUCKETS_SHOWN = 12

function Provisional({ on, a }: { on: boolean; a: Audience }) {
  return on ? <sup title={provisionalTitle(a)}>*</sup> : null
}

// The five states and «Lecturas»: six cells, or one across them when there is
// no distribution to draw.
function StateCells({ r, a, siblings }: { r: SourceRow; a: Audience; siblings: SourceRow[] }) {
  const v = sourceView(r, a, siblings)
  if (v.kind === 'absent') return <td colSpan={6}><PaintView p={v.paint} /></td>
  if (v.kind === 'no_readings') {
    return <><td colSpan={5}><PaintView p={v.paint} /><Provisional on={r.provisional} a={a} /></td><td>{r.labelled ?? '—'}</td></>
  }
  return (
    <>
      {v.items.map((i) => (
        <td key={i.state}>
          {i.count === null ? <span>{shareText(i.share)}</span> : <>{i.count}<span className={styles.share}> {shareText(i.share)}</span></>}
        </td>
      ))}
      <td>
        {r.labelled ?? (r.source === 'blended' ? '' : '—')}
        <Provisional on={v.provisional} a={a} />
        {v.gap ? <div className={styles.notConfigured} title={a === 'technical' ? 'accounting_gap' : undefined}>{v.gap}</div> : null}
      </td>
    </>
  )
}

function StateHeads({ a }: { a: Audience }) {
  return <>{SENTIMENT_STATES.map((s) => <th key={s}>{sentimentLabel(s, a)}</th>)}<th>Lecturas</th></>
}

function Summary({ read, a }: { read: SentimentScreen; a: Audience }) {
  const rows = ORDER.map((s) => read.rollup.find((r) => r.source === s)).filter((r) => r !== undefined)
  const partial = blendPartialText(read.rollup.find((r) => r.source === 'blended')?.blend_partial ?? null, read.channels)
  return (
    <>
      <table className={styles.table}>
        <thead><tr><th>Fuente</th><StateHeads a={a} /></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.source}><td>{SOURCE_LABEL[r.source]}</td><StateCells r={r} a={a} siblings={rows} /></tr>)}
        </tbody>
      </table>
      {partial ? <p className={styles.meta}>{partial}</p> : null}
    </>
  )
}

// One period: ORGA with its failures beside it, then MECA, then the blend.
function Bucket({ rows, a }: { rows: PanelRow[]; a: Audience }) {
  const sorted = ORDER.map((s) => rows.find((r) => r.source === s)).filter((r) => r !== undefined)
  const tech = a === 'technical'
  return (
    <>
      {sorted.map((r, i) => (
        <tr key={r.source}>
          {i === 0
            ? <td className="period" rowSpan={sorted.length}><BucketClock start={r.bucket_start.getTime()} technical={tech} /></td>
            : null}
          <td>{SOURCE_LABEL[r.source]}</td>
          <StateCells r={r} a={a} siblings={sorted} />
          {r.source === 'orga'
            ? failureCells(r, a).map((f) => <td key={f.key} title={f.title}>{f.text}</td>)
            : <td colSpan={4}><PaintView p={paintNotApplicable(a)} /></td>}
        </tr>
      ))}
    </>
  )
}

function ChannelPanel({ channel, rows, a }: { channel: Channel; rows: PanelRow[]; a: Audience }) {
  const starts = [...new Set(rows.map((r) => r.bucket_start.getTime()))].sort((x, y) => y - x).slice(0, BUCKETS_SHOWN)
  return (
    <section className={umbrales.card}>
      <div className={umbrales.cardTitle}>{channel.name}</div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Periodo</th><th>Fuente</th><StateHeads a={a} />
            <th>Abstenciones</th><th>Clasificador caído</th><th>Etiqueta perdida</th><th>Turnos del cliente</th>
          </tr>
        </thead>
        <tbody>
          {starts.map((t) => <Bucket key={t} rows={rows.filter((r) => r.bucket_start.getTime() === t)} a={a} />)}
        </tbody>
      </table>
    </section>
  )
}

function Legend({ a }: { a: Audience }) {
  if (a === 'viewer') {
    return (
      <p className={styles.legend}>
        ORGA: lo que dijo el cliente · MECA: lo que mostró la interfaz
        {' · '}<span className={styles.noRow}>—</span>: no hay lecturas en este periodo
        {' · '}<span className={styles.zero}>Sin lecturas</span>: hubo periodo, pero ningún turno se clasificó
        {' · '}<span className={styles.notConfigured}>No activo</span>: la medición no está activada en el canal
        {' · '}<span className={`${styles.noRow} ${styles.notMeasured}`}>No se mide aquí</span>: ninguno de los canales elegidos mide esta fuente
        {' · '}<span className={styles.noRow}>Pendiente</span>: el periodo aún se está cerrando
        {' · '}<sup>*</sup>: cifra provisional
        {' · '}% = parte de las lecturas de esa fuente
      </p>
    )
  }
  return (
    <p className={styles.legend}>
      Cuentas por estado de bob_sentiment_panel; el % lo calcula la pantalla sobre las lecturas etiquetadas de esa fuente.
      {' · '}<span className={styles.noRow}>—</span>: sin fila, no es un cero
      {' · '}<span className={styles.zero}>Sin lecturas</span>: observado con labelled = 0, sin distribución
      {' · '}MECA sin meca_rum declarada: no configurado (FR-35). Los fallos de etiqueta son de ORGA; MECA no tiene.
      {' · '}La mezcla se calcula al leer sobre porcentajes, con el peso de bob.sentiment_config; cambiarlo no reescribe lecturas.
      {' · '}<sup>*</sup>: incluye buckets sin sellar
      {' · '}{D55_PENDING}
    </p>
  )
}

export type SentimentViewProps = {
  a: Audience
  canEdit: boolean
  read: SentimentScreen
  currentChannel?: string
}

export function SentimentView({ a, canEdit, read, currentChannel }: SentimentViewProps) {
  const tech = a === 'technical'
  const { from, to } = read.window
  const head = (
    <>
      <ScreenNav current="sentiment" />
      <ScreenHeader screen="sentiment" a={a} from={from} to={to} orgId={read.orgId} watermark={false} />
      <ChannelPicker channels={read.channels} current={currentChannel} qs={windowQs(from, to)} />
    </>
  )
  if (!read.present) {
    return (
      <main className={styles.page}>
        {head}
        <p className={styles.error}>
          {tech
            ? 'Estados de sentimiento del Slice 4 pendientes: bob.bob_sentiment_panel no existe en esta base. Se instala con BOb-engine #73.'
            : 'El sentimiento todavía no está disponible.'}
        </p>
      </main>
    )
  }
  const byChannel = read.selected
    .map((c) => ({ channel: c, rows: read.panel.filter((r) => r.channel_id === c.id) }))
    .filter((x) => x.rows.length > 0)
  return (
    <main className={styles.page}>
      {head}

      <section className={umbrales.card}>
        <div className={umbrales.cardTitle}>{tech ? 'Peso mecánico' : 'Mezcla'}</div>
        <p className={styles.meta}>
          {weightLine(read.weight, a)}
          {tech && read.weightUpdatedAt ? <> Último cambio: <InstantClock at={read.weightUpdatedAt.getTime()} technical /></> : null}
        </p>
        {canEdit ? <WeightEditor weight={read.weight} /> : null}
      </section>

      <div className={styles.sectionLabel}>{tech ? 'Toda la selección · bob_sentiment_rollup' : 'Toda la selección'}</div>
      <Summary read={read} a={a} />

      <div className={styles.sectionLabel}>{tech ? 'Por canal y periodo · bob_sentiment_panel' : 'Por canal y periodo'}</div>
      {byChannel.length === 0
        ? <p className={styles.meta}>{tech ? 'El panel no devolvió filas para la selección.' : 'No hay nada que mostrar para lo seleccionado.'}</p>
        : byChannel.map((x) => <ChannelPanel key={x.channel.id} channel={x.channel} rows={x.rows} a={a} />)}

      <Legend a={a} />
    </main>
  )
}
