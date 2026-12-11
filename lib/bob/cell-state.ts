// Slice 3 (BOb-engine, docs/slice-3-absent-not-zero.md): the cell states.
//
// The states (not_applicable, not_configured, pending, not_observed, observed)
// and their reasons are resolved in the database, by bob.bob_cell_state and
// rolled up over channels and time by bob.bob_cell_rollup: one implementation
// for every consumer (SR-2). This file reads the rollup and paints it: state ->
// painting, reason -> sentence (§7, "the application only paints").
//
// Until the functions exist on the database this app reads, readCellStates
// returns null and the screens keep painting what they read (no row, a written
// zero, a value), saying that the states are pending.
import type { PoolClient } from 'pg'

export const CELL_STATES = ['not_applicable', 'not_configured', 'pending', 'not_observed', 'observed'] as const
export type CellStateName = (typeof CELL_STATES)[number]

export type Coverage = {
  n: number
  m: number
  excluded: { channel_id: string; state: CellStateName; reasons: string[] }[]
}

// One row of bob.bob_cell_rollup: per (metric, actor_type) over the selection
// and the window. actor_type is null for the channel figures (sentiment, health).
export type CellState = {
  metric: string
  actor_type: string | null
  state: CellStateName
  reasons: string[]
  value: number | null
  provisional: boolean
  coverage: Coverage
}

// What a painted cell carries from Slice 3.
export type StateInfo = Pick<CellState, 'state' | 'reasons' | 'provisional' | 'coverage' | 'value'>

const ROLLUP = 'bob.bob_cell_rollup(uuid, uuid[], timestamptz, timestamptz)'

export async function hasCellStates(db: PoolClient): Promise<boolean> {
  const { rows } = await db.query('SELECT to_regprocedure($1) IS NOT NULL AS present', [ROLLUP])
  return rows[0]?.present === true
}

// The rollup over [from, to) for the selected channels, or null when this
// database does not have Slice 3 yet. Runs inside the caller's bob_app
// transaction, so RLS and the org claim apply.
export async function readCellStates(
  db: PoolClient, orgId: string, w: { from: Date; to: Date; channelIds: string[] },
): Promise<CellState[] | null> {
  if (!(await hasCellStates(db))) return null
  const { rows } = await db.query(`
    SELECT metric, actor_type, state, reasons, value, provisional, coverage
      FROM bob.bob_cell_rollup($1::uuid, $2::uuid[], $3, $4)`,
  [orgId, w.channelIds, w.from, w.to])
  return rows.map((r) => ({
    metric: r.metric,
    actor_type: r.actor_type,
    state: r.state,
    reasons: r.reasons ?? [],
    value: r.value === null ? null : Number(r.value),
    provisional: r.provisional === true,
    coverage: r.coverage,
  }))
}

// One row of bob.bob_cell_row_total (BOb-engine #103): the total of a matrix
// row, per metric, over the selection, the window and the actor types. It is
// §6 in the database; bob-web paints it and decides nothing (§7).
export type RowTotal = StateInfo & { metric: string }

const ROW_TOTAL = 'bob.bob_cell_row_total(uuid, uuid[], timestamptz, timestamptz)'

// A row as the database gives it. An observed total that is not zero can carry
// none_observed: it gathers the reasons of every observed cell, and some of
// them are zeros (contract amendment of #103). That reason means «the figure is
// zero» on a cell; on such a total it would say what is not so, and it goes.
export function rowTotalOf(r: {
  metric: string; state: CellStateName; reasons: string[] | null; value: unknown; provisional: boolean | null; coverage: Coverage
}): RowTotal {
  const value = r.value === null || r.value === undefined ? null : Number(r.value)
  const reasons = r.reasons ?? []
  return {
    metric: r.metric,
    state: r.state,
    reasons: r.state === 'observed' && value !== 0 ? reasons.filter((x) => x !== 'none_observed') : reasons,
    value,
    provisional: r.provisional === true,
    coverage: r.coverage,
  }
}

// What the reader got: rows, null (the database has no bob_cell_row_total, an
// engine before #103), or 'unreadable' (the function failed, e.g. the statement
// timeout on a long frame; the rest of the screen still reads).
export type RowTotalsRead = RowTotal[] | null | 'unreadable'

// The row totals over [from, to) for the selected channels. Runs inside the
// caller's bob_app transaction (RLS and the org claim apply), behind a
// savepoint, as the queue read does. Zero rows for a metric is not a zero: the
// matrix paints that total as no data, and so it paints every total when the
// read failed.
export async function readRowTotals(
  db: PoolClient, orgId: string, w: { from: Date; to: Date; channelIds: string[] },
): Promise<RowTotalsRead> {
  await db.query('SAVEPOINT bob_row_total_read')
  let rows
  try {
    const { rows: present } = await db.query('SELECT to_regprocedure($1) IS NOT NULL AS present', [ROW_TOTAL])
    if (present[0]?.present !== true) {
      await db.query('RELEASE SAVEPOINT bob_row_total_read')
      return null
    }
    rows = (await db.query(`
      SELECT metric, state, reasons, value, provisional, coverage
        FROM bob.bob_cell_row_total($1::uuid, $2::uuid[], $3, $4)`,
    [orgId, w.channelIds, w.from, w.to])).rows
    await db.query('RELEASE SAVEPOINT bob_row_total_read')
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT bob_row_total_read')
    console.error('bob/cell-state: bob_cell_row_total failed', e)
    return 'unreadable'
  }
  return rows.map(rowTotalOf)
}

export function stateOf(
  cells: CellState[] | null, metric: string | undefined, actor: string | null,
): StateInfo | undefined {
  if (!cells || !metric) return undefined
  const c = cells.find((x) => x.metric === metric && x.actor_type === actor)
  if (!c) return undefined
  return { state: c.state, reasons: c.reasons, provisional: c.provisional, coverage: c.coverage, value: c.value }
}

// One channel's standing inside a rollup: excluded channels carry their own
// state and reasons; a selected channel that is not excluded is observed.
export function stateForChannel(info: StateInfo | undefined, channelId: string): StateInfo | undefined {
  if (!info) return undefined
  const ex = info.coverage.excluded.find((e) => e.channel_id === channelId)
  if (ex) return { state: ex.state, reasons: ex.reasons, provisional: false, coverage: { n: 0, m: 1, excluded: [ex] }, value: null }
  if (info.coverage.n === 0) return undefined
  return { state: 'observed', reasons: [], provisional: info.provisional, coverage: { n: 1, m: 1, excluded: [] }, value: null }
}

// ── Painting: state -> label, reason -> sentence ─────────────────────────────

// CONTEXT.md names. not_observed is painted as the em dash (G14, D-14).
export const STATE_LABEL: Record<CellStateName, string> = {
  not_applicable: 'No aplica',
  not_configured: 'No configurado',
  pending: 'Pendiente',
  not_observed: 'No observado',
  observed: 'Observado',
}

const CAPABILITY_LABEL: Record<string, string> = {
  orga_conversation: 'conversación (ORGA)', meca_rum: 'RUM (MECA)', response_time: 'tiempo de respuesta',
  resolution: 'resolución', coherence: 'coherencia', hallucination: 'alucinación',
  health_latency: 'latencia', health_errors: 'errores', health_uptime: 'disponibilidad',
  health_disconnects: 'desconexiones', disambiguation: 'desambiguación', escalation: 'derivación', queue: 'cola',
}

const REASON_TEXT: Record<string, string> = {
  telemetry_not_started: 'La organización todavía no empezó a enviar telemetría.',
  source_key_unset: 'El canal no tiene source_key: nada puede llegar.',
  mix_not_declared: 'El canal no declara qué actores tiene (channel_actor_mix).',
  idle_bound_not_declared: 'El canal no declara idle_bound_seconds.',
  no_ground_truth: 'No hay conocimiento de referencia contra el cual medirlo.',
  actor_not_present: 'El canal declara que este actor no está: cero por declaración.',
  lag_not_declared: 'El canal no declara su lag: sus buckets nunca sellan.',
  not_sealed: 'El bucket todavía no está sellado.',
  no_liveness: 'Sin fila y sin evidencia de que el canal estuviera vivo.',
  none_observed: 'Observado: ninguno.',
  no_channels_selected: 'No hay canales seleccionados.',
  // Slice 7 (BOb-engine, docs/slice-7-drilldowns.md §3, §4).
  not_on_shift: 'El agente no estaba de turno en ese bucket.',
  no_actor_row: 'Sin fila de este actor, y nada permite derivar un cero.',
  unattributed: 'Eventos del tipo de actor que no se pudieron atribuir a un agente.',
  actor_sum_exceeds_channel: 'Los actores suman más que la celda del canal: defecto del alimentador.',
  // Slice 4 (BOb-engine, docs/slice-4-sentiment.md §5, §13).
  accounting_gap: 'Las cuentas no cuadran: etiquetados + abstenciones + clasificador caído + etiqueta perdida no da los turnos del cliente. No se ajusta nada.',
  // D55 (BOb-engine 20261130100100): the switch per channel is off until the customer's written acceptance.
  sentiment_switch_off: 'El sentimiento está apagado en este canal hasta registrar la aceptación escrita del cliente.',
}

const BLEND_SOURCE: Record<string, string> = { orga: 'ORGA (lo que dijo el cliente)', meca: 'MECA (lo que mostró la interfaz)' }

export function reasonText(reason: string): string {
  if (REASON_TEXT[reason]) return REASON_TEXT[reason]
  const [code, arg] = reason.split(':', 2)
  if (code === 'capability_not_declared') return `Ningún canal declara la capacidad ${CAPABILITY_LABEL[arg] ?? arg}.`
  if (code === 'no_definition') return `La cifra no tiene definición hasta que se decida ${arg}.`
  if (code === 'blend_source_absent') return `Sin mezcla: falta ${BLEND_SOURCE[arg] ?? arg} observada y con lecturas.`
  return reason
}

// The interface shows the first reason and "and N more" (§2, G5).
export function reasonSummary(reasons: string[]): string {
  if (reasons.length === 0) return ''
  const more = reasons.length > 1 ? ` (y ${reasons.length - 1} más)` : ''
  return reasonText(reasons[0]) + more
}

// The full cause, for a tooltip: every reason, then the coverage when some
// selected channel did not contribute (F-30).
export function stateTitle(info: StateInfo): string {
  const lines = [STATE_LABEL[info.state], ...info.reasons.map(reasonText)]
  if (info.coverage.m > 1 && info.coverage.excluded.length > 0) {
    lines.push(`${info.coverage.n} de ${info.coverage.m} canales observados`)
  }
  if (info.provisional) lines.push('Incluye buckets sin sellar.')
  return lines.join('\n')
}
