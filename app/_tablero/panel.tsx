// Actionables: seven tabs over what was clicked. Only what really happened is
// shown (RS-20); a tab with nothing behind it says so.
import Link from 'next/link'
import { conPanel, PESTANAS, type Bloque, type Panel } from '@/lib/bob/tablero-panel.ts'
import { Cifra } from './cifra'
import { Hora } from './hora'
import { PanelMarco } from './panel-marco'
import styles from './tablero.module.css'

export function Bloques({ bloques }: { bloques: Bloque[] }) {
  return bloques.map((b, i) => (
    <section key={i} className={styles.bloque}>
      {b.titulo && <h3>{b.titulo}</h3>}
      {b.tipo === 'nota' ? <p className={styles.nota}>{b.texto}</p> : (
        <table className={styles.tabla}>
          <thead><tr>{b.columnas.map((c, j) => <th key={j} scope="col">{c}</th>)}</tr></thead>
          <tbody>
            {b.filas.map((f, j) => (
              <tr key={j}><th scope="row">{f.cuando && <><Hora iso={f.cuando} /> · </>}{f.etiqueta}</th>{f.valores.map((v, k) => <td key={k}><Cifra p={v} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  ))
}

export function Actionables({ panel, titulo, consulta, contenido }: { panel: Panel; titulo: string; consulta: string; contenido: React.ReactNode }) {
  return (
    <PanelMarco titulo={titulo} cerrar={conPanel(consulta, null)}>
      <nav className={styles.pestanas} aria-label="Pestañas">
        {PESTANAS.map(([id, texto]) => (
          <Link
            key={id} href={conPanel(consulta, panel.clave, id)} scroll={false} replace
            aria-current={id === panel.pestana ? 'page' : undefined}
          >{texto}</Link>
        ))}
      </nav>
      <div className={styles.cuerpo}>{contenido}</div>
    </PanelMarco>
  )
}
