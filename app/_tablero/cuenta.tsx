// The menu's own section: who is signed in, the language, and the channels the
// organization really has. No industry, volume or speed: those are the demo's.
import Link from 'next/link'
import { rolVisible } from '@/lib/bob/tablero-ajustes.ts'
import { Nota } from './centros'
import styles from './tablero.module.css'

type Props = {
  organizacion: string | null
  correo: string | null
  role: string | null
  canales: { id: string; display_name: string; active: boolean; key_unset: boolean }[]
}

export function Cuenta({ organizacion, correo, role, canales }: Props) {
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
        {role === 'admin' && <p><Link href="/bob/settings">Configurar canales de origen</Link></p>}
      </section>
    </>
  )
}
