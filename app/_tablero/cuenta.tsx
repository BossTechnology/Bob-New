// The menu's own section: who is signed in, the language, and the channels the
// organization really has. No industry, volume or speed: those are the demo's.
import type { ReactNode } from 'react'
import { rolVisible } from '@/lib/bob/tablero-ajustes.ts'
import { Nota } from './centros'
import styles from './tablero.module.css'

type Props = {
  organizacion: string | null
  correo: string | null
  role: string | null
  canales: { id: string; display_name: string; active: boolean; key_unset: boolean }[]
  // Where each channel's signal comes from, and its editor: admin only.
  origen?: ReactNode
}

export function Cuenta({ organizacion, correo, role, canales, origen }: Props) {
  return (
    <>
      <section className={styles.bloque}>
        <h3>Identidad</h3>
        <p>{organizacion ?? 'Organización sin nombre'}</p>
        <p>{correo ?? 'Cuenta sin correo'} · {rolVisible(role)}</p>
      </section>
      <section className={styles.bloque}>
        <h3>Idioma</h3>
        <Nota>Español. Por ahora es el único.</Nota>
      </section>
      <section className={styles.bloque}>
        <h3>Canales</h3>
        {canales.length === 0 && <Nota>No hay canales configurados.</Nota>}
        <ul className={styles.tarjetas}>
          {canales.map((c) => (
            <li key={c.id} className={styles.tarjeta}>
              <p><b>{c.display_name}</b></p>
              <p>{!c.active ? 'Apagado' : c.key_unset ? 'Configurado, todavía no envía datos' : 'Activo'}</p>
            </li>
          ))}
        </ul>
      </section>
      {origen && (
        <section className={styles.bloque}>
          <h3>Canales de origen</h3>
          {origen}
        </section>
      )}
    </>
  )
}
