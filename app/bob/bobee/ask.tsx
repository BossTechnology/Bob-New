'use client'
// The question box and what came back. The question travels in the body of a
// POST, never in the URL, and nothing here keeps or logs it.
import { useState } from 'react'
import { BOBEE_UNAVAILABLE, MAX_QUESTION, type BobeeAnswer, type BobeeCell } from '@/lib/bob/bobee.ts'
import { paintBobeeCell } from '@/lib/bob/bobee-paint.ts'
import { STATE_LABEL } from '@/lib/bob/cell-state.ts'
import { ACTOR_LABEL } from '@/lib/bob/matrix.ts'
import type { Audience, Tone } from '@/lib/bob/screen-copy.ts'
import styles from '../performance/matrix.module.css'

type Shown = BobeeAnswer | { status: 'forbidden' } | { status: 'session' } | null

const TONE: Record<Tone, string | undefined> = {
  value: undefined, zero: styles.zero, noRow: styles.noRow, notConfigured: styles.notConfigured,
  notMeasured: `${styles.noRow} ${styles.notMeasured}`, empty: styles.noRow,
}

async function ask(question: string): Promise<Shown> {
  try {
    const res = await fetch('/api/bob/bobee', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question }), cache: 'no-store',
    })
    if (res.status === 403) return { status: 'forbidden' }
    if (res.status === 401) return { status: 'session' }
    const json = await res.json()
    return res.ok && json?.ok ? json.data as BobeeAnswer : { status: 'unavailable' }
  } catch {
    return { status: 'unavailable' }
  }
}

function Cells({ cells, a }: { cells: BobeeCell[]; a: Audience }) {
  if (cells.length === 0) return null
  const tech = a === 'technical'
  return (
    <>
      <div className={styles.sectionLabel}>En qué se basa</div>
      <table className={styles.table}>
        <thead><tr><th>Cifra</th><th>Actor</th><th>Canal</th>{tech ? <th>Estado</th> : null}<th>Valor</th></tr></thead>
        <tbody>
          {cells.map((c, i) => {
            const p = paintBobeeCell(c, a)
            return (
              <tr key={i}>
                <td>{c.metric}</td>
                <td>{c.actor_type === null ? '—' : ACTOR_LABEL[c.actor_type as keyof typeof ACTOR_LABEL] ?? c.actor_type}</td>
                <td>{c.channel_id ?? 'Toda la organización'}</td>
                {tech ? <td>{STATE_LABEL[c.state]}</td> : null}
                <td><span className={TONE[p.tone]} title={p.title} aria-label={p.label}>{p.text}</span></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className={styles.legend}>«—»: dato que no llegó, no un cero.</p>
    </>
  )
}

export function BobeeAsk({ a }: { a: Audience }) {
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<Shown>(null)
  const q = question.trim()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!q || busy) return
    setBusy(true)
    setShown(await ask(q))
    setBusy(false)
  }

  return (
    <>
      <form onSubmit={submit} className={styles.facts}>
        <label htmlFor="bobee-question">Pregunta</label>
        <textarea id="bobee-question" value={question} maxLength={MAX_QUESTION} rows={3}
          onChange={(e) => setQuestion(e.target.value)} />
        <span />
        <button type="submit" disabled={!q || busy}>{busy ? 'Preguntando…' : 'Preguntar'}</button>
      </form>
      {shown?.status === 'unavailable' ? <p className={styles.error}>{BOBEE_UNAVAILABLE}</p> : null}
      {shown?.status === 'forbidden' ? <p className={styles.error}>Esta cuenta no puede preguntarle a BObee.</p> : null}
      {shown?.status === 'session' || shown?.status === 'unauthorized' ? <p className={styles.error}>La sesión terminó. Vuelve a entrar.</p> : null}
      {shown?.status === 'rejected' ? <p className={styles.meta}>{shown.message}</p> : null}
      {shown?.status === 'answered'
        ? <>
          <div className={styles.sectionLabel}>Respuesta</div>
          <p>{shown.answer}</p>
          <Cells cells={shown.cells} a={a} />
        </>
        : null}
    </>
  )
}
