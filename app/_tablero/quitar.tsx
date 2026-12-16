'use client'
// The demo's ×, with its confirmation inside the row (no browser window):
// «¿Quitar X? … No se puede deshacer.» and Quitar / Cancelar.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { escribir } from './escribir'
import styles from './tablero.module.css'

export function Quitar({ url, que, usos, children }: { url: string; que: string; usos?: number; children?: React.ReactNode }) {
  const router = useRouter()
  const [pregunta, setPregunta] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  return (
    <>
      {pregunta && (
        <div className={styles.confirma} role="alertdialog" aria-label={`Quitar ${que}`}>
          <p>
            ¿Quitar <b>{que}</b>?{usos !== undefined && usos > 0 ? ` La usan ${usos} ${usos === 1 ? 'respuesta' : 'respuestas'}.` : ''} No se puede deshacer.
          </p>
          <div className={styles.botones}>
            <button
              type="button" className={styles.peligro} disabled={ocupado}
              onClick={async () => {
                setOcupado(true)
                const fallo = await escribir(url, 'DELETE')
                setOcupado(false)
                setError(fallo)
                if (!fallo) router.refresh()
              }}
            >Quitar</button>
            <button type="button" onClick={() => { setPregunta(false); setError(null) }}>Cancelar</button>
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
        </div>
      )}
      {children}
      <button type="button" className={styles.equis} aria-label={`Quitar ${que}`} onClick={() => setPregunta(true)}>×</button>
    </>
  )
}
