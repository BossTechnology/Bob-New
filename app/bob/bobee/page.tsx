// BObee (BOb-engine docs/bobee-inference.md §9): a question in plain words, the
// answer, and beside it the cells the answer rests on, in Slice 3's words. The
// answer comes from the inference service of the box through /api/bob/bobee;
// switched off, absent or silent, this screen says «no disponible» and nothing
// else answers. Admin and analyst ask (BOb-42); a viewer reads why not.
import Link from 'next/link'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { Forbidden, Unavailable } from '../screen-parts'
import styles from '../performance/matrix.module.css'
import { BobeeAsk } from './ask'

export const dynamic = 'force-dynamic'

const ASKS = ['admin', 'analyst']

export default async function BobeePage() {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Unavailable />
  if (gate === 'forbidden') return <Forbidden />
  const a = audienceFor(gate.role)
  return (
    <main className={styles.page}>
      <nav className={styles.channels}><Link href="/">Inicio</Link></nav>
      <h1 className={styles.metricHeader}>BObee</h1>
      {gate.role && ASKS.includes(gate.role)
        ? <BobeeAsk a={a} />
        : <p className={styles.meta}>Por ahora solo administradores y analistas pueden preguntarle a BObee.</p>}
    </main>
  )
}
