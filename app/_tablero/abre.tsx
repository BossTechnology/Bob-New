// Anything on the board that opens the Actionables panel: a link, so it works
// with the keyboard and keeps the period and channels of the page.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { conPanel } from '@/lib/bob/tablero-panel.ts'
import styles from './tablero.module.css'

export function Abre({ clave, consulta, nombre, children }: { clave: string; consulta: string; nombre: string; children: ReactNode }) {
  return (
    <Link href={conPanel(consulta, clave)} scroll={false} className={styles.abre} title={nombre} aria-label={`Ver detalle: ${nombre}`}>
      {children}
    </Link>
  )
}
