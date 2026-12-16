'use client'
// The list behind a cell: humans, AI agents or users, by volume, with a search.
import { useState } from 'react'
import type { Persona } from '@/lib/bob/tablero-quien.ts'
import { Cifra } from './cifra'
import styles from './tablero.module.css'

export function Quien({ actor, personas, resto, sueltos }: { actor: 'user' | 'asa' | 'human'; personas: Persona[]; resto: number; sueltos: string[] }) {
  const [texto, setTexto] = useState('')
  const busca = texto.trim().toLocaleLowerCase('es')
  const vistas = busca ? personas.filter((p) => `${p.nombre} ${p.codigo ?? ''}`.toLocaleLowerCase('es').includes(busca)) : personas
  return (
    <>
      {personas.length === 0
        ? <p className={styles.nota}>No hay registros por agente para esta cifra en este periodo.</p>
        : <input className={styles.buscar} type="search" placeholder="Buscar" aria-label="Buscar" value={texto} onChange={(e) => setTexto(e.target.value)} />}
      {vistas.map((p) => (
        <details key={p.id} className={p.fueraDeTurno ? `${styles.persona} ${styles.apagada}` : styles.persona}>
          <summary>
            <span>{p.nombre}<small>{[p.codigo, p.vivas, p.canales.join(', ')].filter(Boolean).join(' · ')}</small></span>
            <Cifra p={p.total} />
          </summary>
          <dl>
            {p.detalle.map((d) => (
              <div key={d.canal}><dt>{d.canal}: <Cifra p={d.total} /></dt><dd>{d.tramos}</dd></div>
            ))}
            <dt>{actor === 'user' ? 'Sesiones, ánimo y abandono por persona' : 'Calidad, historial y asignación actual'}</dt>
            <dd>Sin dato.</dd>
          </dl>
        </details>
      ))}
      {resto > 0 && <p className={styles.nota}>Se muestran los primeros {personas.length}; hay {resto} más.</p>}
      {sueltos.map((s) => <p key={s} className={styles.nota}>{s}</p>)}
    </>
  )
}
