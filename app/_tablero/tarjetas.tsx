'use client'
// The demo's alert cards: red, amber and green with their dot. «Ver detalle»
// opens inside the board and keeps what is open under it (the page's query).
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { conAjustes } from '@/lib/bob/tablero-ajustes.ts'
import { conAlerta, type Destino, type Tarjeta } from '@/lib/bob/tablero-centros.ts'
import { Hora } from './hora'
import styles from './tablero.module.css'

export const hrefDe = (consulta: string, d: Destino) => ('alerta' in d ? conAlerta(consulta, d.alerta) : conAjustes(consulta, d.ajustes))

export function Tarjetas({ tarjetas, vacio }: { tarjetas: Tarjeta[]; vacio: string }) {
  const consulta = useSearchParams().toString()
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
          {t.destino && <Link href={hrefDe(consulta, t.destino)} scroll={false}>Ver detalle</Link>}
        </li>
      ))}
    </ul>
  )
}
