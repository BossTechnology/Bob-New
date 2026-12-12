// Configuración · Canales de origen: the reads and writes of bob.channels as
// bob_app under the box's org claim (db.ts). Never the service role, and never
// the `config` column: it is where a provider's keys may live, so this screen
// neither reads nor writes it.
//
// SR-1 is checked inside the same transaction as the write, against the slug
// the base holds at that moment: a write that would declare a channel nobody
// can ever fill is refused before it reaches the table.
//
// The key of a channel that already receives data is locked, the way the slug
// is frozen once organizations.telemetry_started_at is set (D-18): after that,
// another key splits the channel's history in the truth store, so it is a
// migration and not an edit (proposal of the harness, 2026-12-01, until Henry
// decides). A channel on the unset sentinel has never emitted, so its first
// key is still declared here; lag and adapter stay editable.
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
  // The org has telemetry and this channel has a real key: the screen cannot change it.
  key_locked: boolean
  lag_seconds: number | null
  adapter_kind: AdapterKind | null
  active: boolean
  // bob.channel_capabilities holds orga_conversation for this channel (§10 of the
  // sentiment producer spec). Absent when the read failed: the row has no notice.
  orga_conversation?: boolean
}

export type ChannelSourcesRead = { sr1: Sr1; channels: ChannelSourceRow[] }

const COLUMNS = `id, channel_type, display_name, source_key, public.bob_source_key_unset(source_key) AS key_unset,
                 lag_seconds, adapter_kind, coalesce(active, true) AS active`

async function orgOf(db: Tx, orgId: string): Promise<{ slug: string | null; telemetry: boolean }> {
  const { rows } = await db.query(
    'SELECT slug, telemetry_started_at IS NOT NULL AS telemetry FROM bob.organizations WHERE id = $1', [orgId])
  return { slug: rows[0]?.slug ?? null, telemetry: rows[0]?.telemetry === true }
}

const row = (r: Record<string, unknown>, telemetry: boolean): ChannelSourceRow => ({
  id: r.id as string, channel_type: r.channel_type as string, display_name: r.display_name as string,
  source_key: r.source_key as string, key_unset: r.key_unset === true,
  key_locked: telemetry && r.key_unset !== true,
  lag_seconds: r.lag_seconds === null ? null : Number(r.lag_seconds),
  adapter_kind: (r.adapter_kind as AdapterKind | null) ?? null, active: r.active === true,
})

export async function readChannelSources(orgId: string, env: Env = process.env, source?: Pool): Promise<ChannelSourcesRead> {
  return asBobApp(orgId, async (db) => {
    const org = await orgOf(db, orgId)
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM bob.channels ORDER BY display_order, display_name, id`)
    return { sr1: sr1(org.slug, env.BOB_VECINOS_TENANT), channels: rows.map((r) => row(r, org.telemetry)) }
  }, source).then((read) => withOrgaConversation(orgId, read, source))
}

// Read-only, apart from the main read: a failure here must not take the screen
// down, so the rows are returned as they were, with no notice.
async function withOrgaConversation(orgId: string, read: ChannelSourcesRead, source?: Pool): Promise<ChannelSourcesRead> {
  try {
    const declared = await asBobApp(orgId, async (db) => {
      const { rows } = await db.query(
        `SELECT channel_id FROM bob.channel_capabilities WHERE capability = 'orga_conversation'`)
      return new Set(rows.map((r) => r.channel_id as string))
    }, source)
    return { ...read, channels: read.channels.map((c) => ({ ...c, orga_conversation: declared.has(c.id) })) }
  } catch {
    return read
  }
}

async function holdSr1(db: Tx, orgId: string, env: Env): Promise<{ telemetry: boolean }> {
  const org = await orgOf(db, orgId)
  const refusal = sr1Refusal(sr1(org.slug, env.BOB_VECINOS_TENANT))
  if (refusal) throw new ApiError(409, refusal)
  return { telemetry: org.telemetry }
}

export const KEY_LOCKED = 'Este canal ya recibe datos con esta clave de fuente: cambiarla separaría su historia. Se cambia con una migración, no desde la pantalla. El retraso y el adaptador sí se pueden editar.'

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
    const { telemetry } = await holdSr1(db, orgId, env)
    const { rows } = await db.query(`
      INSERT INTO bob.channels (org_id, channel_type, display_name, source_key, lag_seconds, adapter_kind)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING ${COLUMNS}`,
    [orgId, c.channel_type, c.display_name, c.source_key, c.lag_seconds, c.adapter_kind]).catch(duplicateKey)
    return row(rows[0], telemetry)
  }, source, { write: true })
}

export async function updateChannelSource(
  orgId: string, id: string, p: ChannelPatch, env: Env = process.env, source?: Pool,
): Promise<ChannelSourceRow> {
  return asBobApp(orgId, async (db) => {
    const { telemetry } = await holdSr1(db, orgId, env)
    // The current key, locked for the rest of the transaction, so the check and
    // the write see the same row. RLS hides another org's: «not found».
    const cur = (await db.query(`
      SELECT source_key, public.bob_source_key_unset(source_key) AS key_unset
        FROM bob.channels WHERE id = $1 AND org_id = $2 FOR UPDATE`, [id, orgId])).rows[0]
    if (!cur) throw new ApiError(404, 'Not found')
    if (p.source_key !== undefined && p.source_key !== cur.source_key && telemetry && cur.key_unset !== true) {
      throw new ApiError(409, KEY_LOCKED)
    }
    const { rows } = await db.query(`
      UPDATE bob.channels
         SET lag_seconds = $3, adapter_kind = $4, source_key = coalesce($5, source_key)
       WHERE id = $1 AND org_id = $2
      RETURNING ${COLUMNS}`,
    [id, orgId, p.lag_seconds, p.adapter_kind, p.source_key ?? null]).catch(duplicateKey)
    if (rows.length === 0) throw new ApiError(404, 'Not found')
    return row(rows[0], telemetry)
  }, source, { write: true })
}
