'use client'
// The panel's frame (440 px, from the right). It closes with ×, a click outside
// or Escape, all three by taking it out of the URL.
import { useRouter } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import styles from './tablero.module.css'

export function PanelMarco({ titulo, cerrar, children }: { titulo: string; cerrar: string; children: ReactNode }) {
  const router = useRouter()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') router.push(cerrar, { scroll: false }) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [router, cerrar])
  const salir = () => router.push(cerrar, { scroll: false })
  return (
    <>
      <div className={styles.veloPanel} onClick={salir} />
      <aside className={styles.accionables} role="dialog" aria-label={titulo}>
        <div className={styles.menuCabeza}>
          <h2>{titulo}</h2>
          <button type="button" aria-label="Cerrar" onClick={salir}>✕</button>
        </div>
        {children}
      </aside>
    </>
  )
}
