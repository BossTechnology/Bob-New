'use client'
// The demo's fixed top bar (52 px): menu, logo, the intelligence centres and
// BObee. A control with nothing behind it says so and does nothing. The menu
// opens the settings sections on top of the board; there are no other pages.
import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import { conAjustes, SECCIONES, type Seccion } from '@/lib/bob/tablero-ajustes.ts'
import { conCentro, type Centro } from '@/lib/bob/tablero-centros.ts'
import type { Contador, Contadores } from '@/lib/bob/tablero-alertas.ts'
import { SignOut } from './sign-out'
import { Hora } from './hora'
import styles from './tablero.module.css'

export const MENU_AJUSTES = Object.entries(SECCIONES) as [Seccion, string][]

// BObee answers inside the board one day; until then its button is off.
export const BOBEE_APAGADO = 'BObee todavía no está en el tablero'

const BOTONES: readonly (readonly [Centro, string])[] = [
  ['anomalias', 'Anomalías'],
  ['alertas', 'Alertas'],
  ['alarmas', 'Alarmas'],
  ['acciones', 'Acciones'],
]

// A plain <img>: a 20 px icon from this origin needs no optimiser.
// eslint-disable-next-line @next/next/no-img-element
export const Icono = ({ src, size, alt = '' }: { src: string; size: number; alt?: string }) => <img src={src} width={size} height={size} alt={alt} className={styles.icono} />

// What the badge says in words. Absent is not zero.
const enPalabras = (nombre: string, c: Contador) =>
  c === null ? `${nombre}: sin dato` : `${nombre}: ${c.n}${c.mas ? ' o más' : ''} ${c.que}`

export function Barra({ hasta = null, contadores, marco, consulta = '' }: { hasta?: string | null; contadores?: Contadores; marco?: ReactNode; consulta?: string }) {
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (!menu) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [menu])

  return (
    <header className={styles.barra}>
      <button type="button" className={styles.hamburguesa} aria-label="Menú" aria-expanded={menu} onClick={() => setMenu(true)}>
        <span /><span /><span />
      </button>
      <button type="button" className={styles.logo} aria-label="Configuración general" onClick={() => setMenu(true)}>
        <Icono src="/tablero/bobee.png" size={26} />
      </button>
      {marco}
      {BOTONES.map(([icono, nombre]) => {
        const c = contadores ? contadores[icono] : null
        const texto = contadores ? enPalabras(nombre, c) : nombre
        return (
          <Link key={icono} href={conCentro(consulta, icono)} scroll={false} className={styles.centro} title={texto} aria-label={texto}>
            <Icono src={`/tablero/${icono}.png`} size={18} />
            {c && c.n > 0 && <span className={styles.contador}>{c.n}{c.mas ? '+' : ''}</span>}
          </Link>
        )
      })}
      <span className={styles.espacio} />
      {hasta && <span className={styles.hasta}>Datos hasta <Hora iso={hasta} /></span>}
      <span className={styles.bobeeApagado} title={BOBEE_APAGADO} aria-disabled="true"><Icono src="/tablero/bobee.png" size={26} />BOb</span>

      <div className={menu ? styles.veloAbierto : styles.velo} onClick={() => setMenu(false)} />
      <nav className={menu ? styles.menuAbierto : styles.menu} aria-label="Configuración general" inert={!menu}>
        <div className={styles.menuCabeza}>
          <h2>Configuración</h2>
          <button type="button" aria-label="Cerrar" onClick={() => setMenu(false)}>✕</button>
        </div>
        <ul>
          {MENU_AJUSTES.map(([id, texto]) => (
            <li key={id}><Link href={conAjustes(consulta, id)} scroll={false} onClick={() => setMenu(false)}>{texto}</Link></li>
          ))}
        </ul>
        <div className={styles.menuPie}><SignOut /></div>
      </nav>
    </header>
  )
}
