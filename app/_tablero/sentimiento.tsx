// ÁNIMO & SENTIMIENTO: five states, a stem per source, the blend underneath.
import type { CSSProperties } from 'react'
import type { SentimientoView, Varilla } from '@/lib/bob/tablero.ts'
import { Abre } from './abre'
import { SinDato } from './sin-dato'
import styles from './tablero.module.css'

// The tallest stem a state could have takes 85 % of the column.
const Stem = ({ v, kind }: { v: Varilla; kind: 'orga' | 'meca' }) => v && (
  <span
    className={`${styles.varilla} ${styles[kind]}`} style={{ '--alto': `${v.share * 85}%` } as CSSProperties}
    role="img" aria-label={v.title} title={v.title}
  />
)

export function Sentimiento({ view, consulta }: { view: SentimientoView; consulta: string }) {
  return (
    <div className={styles.sentimiento}>
      <div className={styles.sentimientoCabeza}>
        <h3 className={styles.titulo}><Abre clave="sentimiento" consulta={consulta} nombre="Ánimo y sentimiento">Ánimo &amp; Sentimiento</Abre></h3>
        <p className={styles.leyenda}>
          <span><i className={styles.orga} />ORGA</span><span><i className={styles.meca} />MECA</span>
        </p>
      </div>
      {view.kind === 'sin_dato' ? <SinDato porque={view.porque} /> : (
        <>
          {view.notas.length > 0 && (
            <p className={styles.notas}>
              {view.notas.map((n) => <span key={n.text} className={n.alert ? styles.alerta : undefined} title={n.title}>{n.text}</span>)}
            </p>
          )}
          <ul className={styles.estados}>
            {view.estados.map((e) => (
              <li key={e.id} className={styles.estado}>
                <div className={styles.varillas}><Stem v={e.orga} kind="orga" /><Stem v={e.meca} kind="meca" /></div>
                <p className={styles.mezcla}><b title={e.mezcla.title}>{e.mezcla.text}</b>{e.name}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
