// Test support only: nothing in the app imports this file.
//
// A pool-shaped object whose every "transaction" is a savepoint inside one
// outer transaction that the test rolls back. The code under test runs
// unchanged through asBobApp (SET LOCAL ROLE bob_app, the org claim, its own
// BEGIN and COMMIT), and the rows the test planted as the stack's owner, and
// the ones the code wrote, never reach the database other test files read in
// parallel. `owner` is the same connection before the role switch; `plant`
// inserts as the owner with foreign keys and triggers off, for rows only the
// evaluator may write (alerts), and puts them back on before it returns, so the
// code under test meets every constraint and trigger the base has.
import pg from 'pg'
import type { Pool } from 'pg'

export type RollbackPool = {
  pool: Pool
  owner: pg.PoolClient
  plant: (text: string, params?: unknown[]) => Promise<pg.QueryResult>
  end: () => Promise<void>
}

export async function rollbackPool(url: string): Promise<RollbackPool> {
  const real = new pg.Pool({ connectionString: url, max: 1 })
  const owner = await real.connect()
  await owner.query('BEGIN')
  const wrapper = {
    query: async (text: string, params?: unknown[]) => {
      if (/^BEGIN/.test(text)) return owner.query('SAVEPOINT bobtx')
      if (text === 'COMMIT') { const r = await owner.query('RELEASE SAVEPOINT bobtx'); await owner.query('RESET ROLE'); return r }
      if (text === 'ROLLBACK') { const r = await owner.query('ROLLBACK TO SAVEPOINT bobtx'); await owner.query('RESET ROLE'); return r }
      return owner.query(text, params)
    },
    release: () => {},
  }
  const pool = { connect: async () => wrapper } as unknown as Pool
  return {
    pool, owner,
    plant: async (text, params) => {
      await owner.query("SET LOCAL session_replication_role = 'replica'")
      try { return await owner.query(text, params) } finally { await owner.query("SET LOCAL session_replication_role = 'origin'") }
    },
    end: async () => { await owner.query('ROLLBACK'); owner.release(); await real.end() },
  }
}
