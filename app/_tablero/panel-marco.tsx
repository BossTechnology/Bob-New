'use client'
// The panel's frame (440 px, from the right). It closes with ×, a click outside
// or Escape, all three by taking it out of the URL.
import { useRouter } from 'next/navigation'
import { useEffect, type ReactNode } from 'react'
import styles from './tablero.module.css'

// `cabeza`: what the header shows in place of the plain title.
export function PanelMarco({ titulo, cerrar, centro = false, cabeza, children }: { titulo: string; cerrar: string; centro?: boolean; cabeza?: ReactNode; children: ReactNode }) {
  const router = useRouter()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') router.push(cerrar, { scroll: false }) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [router, cerrar])
  const salir = () => router.push(cerrar, { scroll: false })
  return (
    <>
      <div className={centro ? styles.veloCentro : styles.veloPanel} onClick={salir} />
      <aside className={centro ? styles.centroIntel : styles.accionables} role="dialog" aria-label={titulo}>
        <div className={styles.menuCabeza}>
          {cabeza ?? <h2>{titulo}</h2>}
          <button type="button" aria-label="Cerrar" onClick={salir}>✕</button>
        </div>
        {children}
      </aside>
    </>
  )
}
