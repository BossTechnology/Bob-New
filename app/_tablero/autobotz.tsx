// AutoBotz: what a response can run. The box reads them; registering and
// verifying one is not open here, and BOb does not run actions yet.
import { referenciaVisible, TIPOS_BOT, verificacion, type Bot } from '@/lib/bob/tablero-ajustes.ts'
import { Nota } from './centros'
import styles from './tablero.module.css'

export function AutoBotz({ bots, ahora, tecnico }: { bots: Bot[]; ahora: Date; tecnico: boolean }) {
  return (
    <>
      <Nota>BOb todavía no ejecuta acciones. Aquí se ven las registradas; desde esta pantalla no se crean ni se verifican.</Nota>
      {bots.length === 0 && <Nota>No hay ningún AutoBotz registrado.</Nota>}
      <ul className={styles.tarjetas}>
        {bots.map((b) => (
          <li key={b.id} className={styles.tarjeta}>
            <p><b>{b.label}</b> · {TIPOS_BOT[b.type] ?? b.type}{b.enabled ? '' : ' · apagado'}</p>
            {tecnico && <p>{b.provider} · {referenciaVisible(b.reference)}</p>}
            <p>{verificacion(b.verify_state, b.verified_at, ahora)}{b.requires_approval ? ' · pide aprobación' : ''}</p>
            <p>{b.usos === 0 ? 'Ninguna respuesta lo usa.' : `Lo usan ${b.usos} ${b.usos === 1 ? 'respuesta' : 'respuestas'}.`}</p>
            <div className={styles.botones}>
              <button type="button" disabled title="BOb todavía no verifica ni ejecuta acciones.">Verificar</button>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
