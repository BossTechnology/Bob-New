// INTERACCIONES: Sesiones, Canales, Tiempo Prom. (demo guide §5).
import type { InteractionsView } from '@/lib/bob/tablero.ts'
import { Abre } from './abre'
import { Icono } from './barra'
import { Casilla } from './casilla'
import { Cifra } from './cifra'
import { SinDato } from './sin-dato'
import { Nivelada } from './rendimiento'
import styles from './tablero.module.css'

export function Interacciones({ view, consulta, quieto }: { view: InteractionsView; consulta: string; quieto: boolean }) {
  const { channels, average, activos } = view
  const todos = channels.map((c) => c.id)
  const marcados = channels.filter((c) => c.checked).map((c) => c.id)
  // As the demo, a channel is its icon. The name is printed only where two share one.
  const repetido = (icon: string) => channels.filter((c) => c.icon === icon).length > 1
  return (
    <section>
      <h2 className={styles.seccion}>Interacciones</h2>
      <div className={styles.interacciones}>
        <div className={styles.panel}>
          <h3 className={styles.titulo}><Abre clave="sesiones" consulta={consulta} nombre="Sesiones">Sesiones</Abre></h3>
          {/* BOB-50: «conversaciones que está atendiendo un agente»; not in the contract yet. */}
          <SinDato porque="Falta definir cómo se cuenta." />
        </div>
        <div className={styles.panel}>
          <h3 className={styles.titulo}>Canales</h3>
          {activos && <p className={styles.activos} role="status">{activos}</p>}
          {channels.length === 0
            ? <SinDato porque="No hay canales declarados." />
            : (
              <ul className={styles.canales}>
                {channels.map((c) => (
                  <li key={c.id} className={styles.canal} title={`${c.name} · conversaciones cerradas en el periodo · salud técnica: sin dato`}>
                    <Abre clave={`canal:${c.id}`} consulta={consulta} nombre={c.name}><Icono src={c.icon} size={20} alt={c.name} /></Abre>
                    <Cifra p={c.count} className={styles.canalCifra} />
                    {repetido(c.icon) && <span className={styles.canalNombre}>{c.name}</span>}
                    <Casilla id={c.id} nombre={c.name} todos={todos} marcados={marcados} consulta={consulta} />
                  </li>
                ))}
              </ul>
            )}
        </div>
        <div className={styles.panel}>
          <h3 className={styles.titulo}><Abre clave="tiempo" consulta={consulta} nombre="Tiempo Prom.">Tiempo Prom.</Abre></h3>
          <p className={styles.promedio}>
            <Nivelada nivel={average.nivel} p={average.value} />
            {average.unit && <span className={styles.unidad}>{average.unit}</span>}
            {average.trend && (
              <span className={`${average.trend === 'sube' ? styles.sube : styles.baja} ${quieto ? styles.atenuada : ''}`} title={`${average.trend === 'sube' ? 'Sube' : 'Baja'} frente al periodo anterior`}>
                {average.trend === 'sube' ? '↑' : '↓'}
              </span>
            )}
          </p>
        </div>
      </div>
    </section>
  )
}
