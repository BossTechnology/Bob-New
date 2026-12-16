'use client'
// The demo's time frame: Ahora, Hoy, Esta Semana, Este Mes, Personalizado. It
// writes the URL; the server reads the whole page for it.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { PERIODOS, type Periodo } from '@/lib/bob/tablero-filtros.ts'
import styles from './tablero.module.css'

export function Marco({ periodo, consulta }: { periodo: Periodo; consulta: string }) {
  const router = useRouter()
  const [abierto, setAbierto] = useState(periodo === 'personalizado')

  const ir = (cambios: Record<string, string>) => {
    const p = new URLSearchParams(consulta)
    p.delete('desde')
    p.delete('hasta')
    for (const [k, v] of Object.entries(cambios)) p.set(k, v)
    // The day, week and month start at this browser's midnight.
    p.set('tz', String(new Date().getTimezoneOffset()))
    router.push(`/?${p}`)
  }

  return (
    <span className={styles.marco}>
      <select
        className={styles.periodo} aria-label="Marco de tiempo" value={abierto ? 'personalizado' : periodo}
        onChange={(e) => {
          const v = e.target.value
          setAbierto(v === 'personalizado')
          if (v !== 'personalizado') ir({ periodo: v })
        }}
      >
        {PERIODOS.map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}
      </select>
      {abierto && (
        <form
          className={styles.rango}
          onSubmit={(e) => {
            e.preventDefault()
            const d = new FormData(e.currentTarget)
            ir({
              periodo: 'personalizado',
              desde: new Date(String(d.get('desde'))).toISOString(),
              hasta: new Date(String(d.get('hasta'))).toISOString(),
            })
          }}
        >
          <label>Desde <input type="datetime-local" name="desde" required /></label>
          <label>Hasta <input type="datetime-local" name="hasta" required /></label>
          <button type="submit">Aplicar</button>
        </form>
      )}
    </span>
  )
}
