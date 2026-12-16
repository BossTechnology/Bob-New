'use client'
// The demo's fixed top bar (52 px): menu, logo, the intelligence centres and
// BObee. A control with nothing behind it says so and does nothing.
import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import type { Contador, Contadores } from '@/lib/bob/tablero-alertas.ts'
import { SignOut } from '../bob/sign-out'
import { Hora } from './hora'
import styles from './tablero.module.css'

export const MENU_LINKS: readonly (readonly [string, string])[] = [
  ['/bob/thresholds', 'Umbrales'],
  ['/bob/settings', 'Canales de origen'],
  ['/bob/performance', 'Rendimiento'],
  ['/bob/interactions', 'Interacciones'],
  ['/bob/quality', 'Calidad'],
  ['/bob/sentiment', 'Sentimiento'],
]

const CENTROS: readonly (readonly [string, string, string | null])[] = [
  ['anomalias', 'Anomalías', '/bob/anomalies'],
  ['alertas', 'Alertas', '/bob/alerts'],
  ['alarmas', 'Alarmas', null],
  ['acciones', 'Acciones', '/bob/actions'],
]

// A plain <img>: a 20 px icon from this origin needs no optimiser.
// eslint-disable-next-line @next/next/no-img-element
export const Icono = ({ src, size, alt = '' }: { src: string; size: number; alt?: string }) => <img src={src} width={size} height={size} alt={alt} className={styles.icono} />

// What the badge says in words. Absent is not zero.
const enPalabras = (nombre: string, c: Contador) =>
  c === null ? `${nombre}: sin dato` : `${nombre}: ${c.n}${c.mas ? ' o más' : ''} ${c.que}`

export function Barra({ bobee, hasta = null, contadores, marco }: { bobee: boolean; hasta?: string | null; contadores?: Contadores; marco?: ReactNode }) {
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
      {CENTROS.map(([icono, nombre, href]) => {
        if (!href) {
          return (
            <span key={icono} className={styles.centroApagado} title={`${nombre}: todavía no disponible`} aria-label={`${nombre}: todavía no disponible`}>
              <Icono src={`/tablero/${icono}.png`} size={18} />
            </span>
          )
        }
        const c = contadores ? contadores[icono as keyof Contadores] : null
        const texto = contadores ? enPalabras(nombre, c) : nombre
        return (
          <Link key={icono} href={href} className={styles.centro} title={texto} aria-label={texto}>
            <Icono src={`/tablero/${icono}.png`} size={18} />
            {c && c.n > 0 && <span className={styles.contador}>{c.n}{c.mas ? '+' : ''}</span>}
          </Link>
        )
      })}
      <span className={styles.espacio} />
      {hasta && <span className={styles.hasta}>Datos hasta <Hora iso={hasta} /></span>}
      {bobee
        ? <Link href="/bob/bobee" className={styles.bobee}><Icono src="/tablero/bobee.png" size={26} />BOb</Link>
        : <span className={styles.bobeeApagado} title="BObee está apagado en esta caja"><Icono src="/tablero/bobee.png" size={26} />BOb</span>}

      <div className={menu ? styles.veloAbierto : styles.velo} onClick={() => setMenu(false)} />
      <nav className={menu ? styles.menuAbierto : styles.menu} aria-label="Configuración general" inert={!menu}>
        <div className={styles.menuCabeza}>
          <h2>BOb Configuration</h2>
          <button type="button" aria-label="Cerrar" onClick={() => setMenu(false)}>✕</button>
        </div>
        <ul>
          {MENU_LINKS.map(([href, texto]) => <li key={href}><Link href={href}>{texto}</Link></li>)}
        </ul>
        <div className={styles.menuPie}><SignOut /></div>
      </nav>
    </header>
  )
}
