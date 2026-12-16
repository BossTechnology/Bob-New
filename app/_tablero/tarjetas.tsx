// The demo's alert cards: red, amber and green with their dot.
import Link from 'next/link'
import type { Tarjeta } from '@/lib/bob/tablero-centros.ts'
import { Hora } from './hora'
import styles from './tablero.module.css'

export function Tarjetas({ tarjetas, vacio }: { tarjetas: Tarjeta[]; vacio: string }) {
  if (tarjetas.length === 0) return <p className={styles.nota}>{vacio}</p>
  return (
    <ul className={styles.tarjetas}>
      {tarjetas.map((t) => (
        <li key={t.id} className={`${styles.tarjeta} ${styles[t.tono] ?? ''}`} data-tono={t.tono}>
          <p className={styles.tarjetaCabeza}>
            <b>{t.titulo}</b><span>{t.tipo}</span>
            {t.cuando && <Hora iso={t.cuando} conFecha />}
          </p>
          {t.lineas.map((l) => <p key={l}>{l}</p>)}
          {t.enlace && <Link href={t.enlace}>Ver detalle</Link>}
        </li>
      ))}
    </ul>
  )
}
