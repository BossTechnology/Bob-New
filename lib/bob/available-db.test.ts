// Disponibles (Slice 3 §4): bob.bob_available_state read as bob_app. The read
// asks with the session's organization and the selected channels and nothing
// else, and a function that is missing or fails never breaks the screen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readAvailable } from './available-db.ts'

const ORG = '00000000-0000-4000-8000-000000000001'
const CH = ['00000000-0000-4000-8000-0000000000c1']

type Call = { text: string; values?: unknown[] }
function fake(handler: (text: string, values?: unknown[]) => unknown) {
  const calls: Call[] = []
  return {
    calls,
    db: { query: async (text: string, values?: unknown[]) => { calls.push({ text, values }); return handler(text, values) } },
  }
}

test('the rows come back as the database resolved them', async () => {
  const { db } = fake((text) => text.includes('to_regprocedure')
    ? { rows: [{ present: true }] }
    : text.includes('bob_available_state')
      ? { rows: [
        { actor_type: 'asa', state: 'observed', reasons: [], value: '3' },
        { actor_type: 'human', state: 'not_configured', reasons: ['mix_not_declared'], value: null },
      ] }
      : { rows: [] })
  const read = await readAvailable(db as never, ORG, CH)
  assert.deepEqual(read, [
    { actor_type: 'asa', state: 'observed', reasons: [], value: 3 },
    { actor_type: 'human', state: 'not_configured', reasons: ['mix_not_declared'], value: null },
  ])
})

test('the query carries the session organization and the selected channels', async () => {
  const { db, calls } = fake((text) => text.includes('to_regprocedure') ? { rows: [{ present: true }] } : { rows: [] })
  await readAvailable(db as never, ORG, CH)
  const q = calls.find((c) => c.text.includes('bob_available_state('))!
  assert.deepEqual(q.values, [ORG, CH])
  assert.doesNotMatch(q.text, /service_role/i)
})

test('a database without the function reads as null, and asks nothing else', async () => {
  const { db, calls } = fake(() => ({ rows: [{ present: false }] }))
  assert.equal(await readAvailable(db as never, ORG, CH), null)
  assert.equal(calls.some((c) => c.text.includes('FROM bob.bob_available_state')), false)
})

test('a failing function is rolled back to its savepoint and reads as unreadable', async () => {
  const { db, calls } = fake((text) => {
    if (text.includes('to_regprocedure')) return { rows: [{ present: true }] }
    if (text.includes('FROM bob.bob_available_state')) throw new Error('canceling statement due to statement timeout')
    return { rows: [] }
  })
  const quiet = console.error
  console.error = () => {}
  try {
    assert.equal(await readAvailable(db as never, ORG, CH), 'unreadable')
  } finally { console.error = quiet }
  assert.match(calls[0].text, /^SAVEPOINT/)
  assert.match(calls.at(-1)!.text, /^ROLLBACK TO SAVEPOINT/)
})
