// Configuración · Canales de origen: the reads and writes of bob.channels as
// bob_app under the box's org claim (db.ts). Never the service role, and never
// the `config` column: it is where a provider's keys may live, so this screen
// neither reads nor writes it.
//
// SR-1 is checked inside the same transaction as the write, against the slug
// the base holds at that moment: a write that would declare a channel nobody
// can ever fill is refused before it reaches the table.
import type { Pool } from 'pg'
import { asBobApp, type Tx } from './db.ts'
import { ApiError } from '../api-response.ts'
import { sr1, sr1Refusal, type AdapterKind, type ChannelPatch, type NewChannel, type Sr1 } from './channel-sources.ts'

type Env = Record<string, string | undefined>

export type ChannelSourceRow = {
  id: string
  channel_type: string
  display_name: string
  source_key: string
  // bob_source_key_unset(source_key): configured, not yet emitting (D-19).
  key_unset: boolean
  lag_seconds: number | null
  adapter_kind: AdapterKind | null
  active: boolean
}

export type ChannelSourcesRead = { sr1: Sr1; channels: ChannelSourceRow[] }

const COLUMNS = `id, channel_type, display_name, source_key, public.bob_source_key_unset(source_key) AS key_unset,
                 lag_seconds, adapter_kind, coalesce(active, true) AS active`

async function slugOf(db: Tx, orgId: string): Promise<string | null> {
  const { rows } = await db.query('SELECT slug FROM bob.organizations WHERE id = $1', [orgId])
  return rows[0]?.slug ?? null
}

const row = (r: Record<string, unknown>): ChannelSourceRow => ({
  id: r.id as string, channel_type: r.channel_type as string, display_name: r.display_name as string,
  source_key: r.source_key as string, key_unset: r.key_unset === true,
  lag_seconds: r.lag_seconds === null ? null : Number(r.lag_seconds),
  adapter_kind: (r.adapter_kind as AdapterKind | null) ?? null, active: r.active === true,
})

export async function readChannelSources(orgId: string, env: Env = process.env, source?: Pool): Promise<ChannelSourcesRead> {
  return asBobApp(orgId, async (db) => {
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM bob.channels ORDER BY display_order, display_name, id`)
    return { sr1: sr1(await slugOf(db, orgId), env.BOB_VECINOS_TENANT), channels: rows.map(row) }
  }, source)
}

async function holdSr1(db: Tx, orgId: string, env: Env): Promise<void> {
  const refusal = sr1Refusal(sr1(await slugOf(db, orgId), env.BOB_VECINOS_TENANT))
  if (refusal) throw new ApiError(409, refusal)
}

// The unique (org_id, source_key) of SR-2: said in words, not as «Already exists».
function duplicateKey(e: unknown): never {
  const code = typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : ''
  const constraint = typeof e === 'object' && e && 'constraint' in e ? String((e as { constraint: unknown }).constraint) : ''
  if (code === '23505' && constraint === 'channels_source_key_unique') {
    throw new ApiError(409, 'Ya hay un canal con esa clave de fuente en esta organización.')
  }
  throw e
}

export async function createChannelSource(orgId: string, c: NewChannel, env: Env = process.env, source?: Pool): Promise<ChannelSourceRow> {
  return asBobApp(orgId, async (db) => {
    await holdSr1(db, orgId, env)
    const { rows } = await db.query(`
      INSERT INTO bob.channels (org_id, channel_type, display_name, source_key, lag_seconds, adapter_kind)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING ${COLUMNS}`,
    [orgId, c.channel_type, c.display_name, c.source_key, c.lag_seconds, c.adapter_kind]).catch(duplicateKey)
    return row(rows[0])
  }, source, { write: true })
}

export async function updateChannelSource(
  orgId: string, id: string, p: ChannelPatch, env: Env = process.env, source?: Pool,
): Promise<ChannelSourceRow> {
  return asBobApp(orgId, async (db) => {
    await holdSr1(db, orgId, env)
    // RLS hides another org's row: zero rows updated is «not found», never a write elsewhere.
    const { rows } = await db.query(`
      UPDATE bob.channels
         SET lag_seconds = $3, adapter_kind = $4, source_key = coalesce($5, source_key)
       WHERE id = $1 AND org_id = $2
      RETURNING ${COLUMNS}`,
    [id, orgId, p.lag_seconds, p.adapter_kind, p.source_key ?? null]).catch(duplicateKey)
    if (rows.length === 0) throw new ApiError(404, 'Not found')
    return row(rows[0])
  }, source, { write: true })
}
