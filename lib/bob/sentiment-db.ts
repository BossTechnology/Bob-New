// Slice 4 on the web: the reads and the one write of the sentiment screen, as
// bob_app under the box's org claim (db.ts). Never the service role.
//
// Reads: bob.bob_sentiment_panel and bob.bob_sentiment_rollup (BOb-engine
// 20261128110200, invoker, so RLS applies), and the organization's row of
// bob.sentiment_config. Write: only mechanical_weight of that row, which the
// base lets bob_app INSERT and UPDATE for its own organization and nothing
// else (no DELETE, no TRUNCATE). proj_sentiment is never written from here:
// the weight is applied when the panel runs.
//
// The base's limits are not repeated: a weight outside 0..1 is its CHECK, and
// the refusal reaches the screen as the base said it (dbRefusal).
import type { Pool, PoolClient } from 'pg'
import { asBobApp } from './db.ts'
import { readScope, type Query, type Scope } from './projection-reader.ts'
import { PANEL_COLUMNS, ROLLUP_COLUMNS, toPanelRow, toRollupRow, type PanelRow, type RollupRow } from './sentiment.ts'

const PANEL = 'bob.bob_sentiment_panel(uuid, uuid[], timestamptz, timestamptz)'
const ROLLUP = 'bob.bob_sentiment_rollup(uuid, uuid[], timestamptz, timestamptz)'

// An older base answers false and the screen says Slice 4 is not there,
// instead of failing.
export async function hasSentimentPanel(db: PoolClient): Promise<boolean> {
  const { rows } = await db.query(`
    SELECT (to_regprocedure($1) IS NOT NULL AND to_regprocedure($2) IS NOT NULL
            AND to_regclass('bob.sentiment_config') IS NOT NULL) AS present`, [PANEL, ROLLUP])
  return rows[0]?.present === true
}

export type SentimentScreen = Scope & {
  orgId: string
  // false: this database has no Slice 4.
  present: boolean
  // NULL, or no row: no blend. 0 is a weight.
  weight: number | null
  weightUpdatedAt: Date | null
  rollup: RollupRow[]
  panel: PanelRow[]
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

async function readWeight(db: PoolClient, orgId: string): Promise<{ weight: number | null; updatedAt: Date | null }> {
  const { rows } = await db.query(
    'SELECT mechanical_weight, updated_at FROM bob.sentiment_config WHERE org_id = $1', [orgId])
  const r = rows[0]
  return { weight: r ? num(r.mechanical_weight) : null, updatedAt: r ? new Date(r.updated_at) : null }
}

// The rollup over a frame, for a reader already inside asBobApp. null: this
// database has no Slice 4. 'unreadable': the read failed; the rest of the
// page still reads (savepoint).
export async function readSentimentRollup(
  db: PoolClient, orgId: string, w: { from: Date; to: Date; channelIds: string[] },
): Promise<RollupRow[] | null | 'unreadable'> {
  await db.query('SAVEPOINT bob_sentiment_read')
  try {
    const rows = (await hasSentimentPanel(db))
      ? (await db.query(`
          SELECT ${ROLLUP_COLUMNS.join(', ')}
            FROM bob.bob_sentiment_rollup($1::uuid, $2::uuid[], $3, $4)`,
        [orgId, w.channelIds, w.from, w.to])).rows.map(toRollupRow)
      : null
    await db.query('RELEASE SAVEPOINT bob_sentiment_read')
    return rows
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT bob_sentiment_read')
    console.error('bob/sentiment: rollup failed', e)
    return 'unreadable'
  }
}

export async function readSentimentScreen(orgId: string, q: Query, source?: Pool): Promise<SentimentScreen> {
  return asBobApp(orgId, async (db) => {
    const scope = await readScope(db, q)
    const base = { ...scope, orgId }
    if (!(await hasSentimentPanel(db))) {
      return { ...base, present: false, weight: null, weightUpdatedAt: null, rollup: [], panel: [] }
    }
    const w = scope.window
    const frame = [orgId, w.channelIds, w.from, w.to]
    const { weight, updatedAt } = await readWeight(db, orgId)
    const rollup = (await db.query(`
      SELECT ${ROLLUP_COLUMNS.join(', ')}
        FROM bob.bob_sentiment_rollup($1::uuid, $2::uuid[], $3, $4)`, frame)).rows.map(toRollupRow)
    const panel = (await db.query(`
      SELECT ${PANEL_COLUMNS.join(', ')}
        FROM bob.bob_sentiment_panel($1::uuid, $2::uuid[], $3, $4)
       ORDER BY channel_id, bucket_start DESC, source`, frame)).rows.map(toPanelRow)
    return { ...base, present: true, weight, weightUpdatedAt: updatedAt, rollup, panel }
  }, source)
}

export type SavedWeight = { mechanical_weight: number | null; updated_at: Date }

// One statement: the organization's row is created the first time and updated
// after. RLS's WITH CHECK keeps it on the claim's organization.
export async function saveSentimentWeight(orgId: string, weight: number | null, source?: Pool): Promise<SavedWeight> {
  return asBobApp(orgId, async (db) => {
    const { rows } = await db.query(`
      INSERT INTO bob.sentiment_config (org_id, mechanical_weight) VALUES ($1, $2)
      ON CONFLICT (org_id) DO UPDATE SET mechanical_weight = EXCLUDED.mechanical_weight
      RETURNING mechanical_weight, updated_at`, [orgId, weight])
    return { mechanical_weight: num(rows[0].mechanical_weight), updated_at: new Date(rows[0].updated_at) }
  }, source, { write: true })
}
