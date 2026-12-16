// Actionables: seven tabs over what was clicked. Only what really happened is
// shown (RS-20); a tab with nothing behind it says so.
import Link from 'next/link'
import type { Paint } from '@/lib/bob/screen-copy.ts'
import { conPanel, PESTANAS, SUBPESTANAS, type Bloque, type Panel, type Pestana, type Subpestana } from '@/lib/bob/tablero-panel.ts'
import { Icono } from './barra'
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

// The demo draws Actividad as a word and the rest as icons; the name stays as
// the link's label. The gear sits apart, at the right.
const ICONOS: Partial<Record<Pestana, string>> = {
  alertas: '/tablero/alertas.png', alarmas: '/tablero/alarmas.png', acciones: '/tablero/acciones.png',
  anomalias: '/tablero/anomalias.png', bobee: '/tablero/bobee.png',
}

const Engrane = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
)

// The header, as the demo's: the name and the period, «Actionables» under
// them, and at the right the figure the board shows for it.
function Cabeza({ titulo, periodo, cifra }: { titulo: string; periodo: string; cifra: { valor: Paint; unidad?: string } | null }) {
  return (
    <div className={styles.panelCabeza}>
      <div>
        <h2>{titulo} <span className={styles.panelPeriodo}>{periodo}</span></h2>
        <p className={styles.panelMarca}>Actionables</p>
      </div>
      {cifra && <p className={styles.panelCifra}><Cifra p={cifra.valor} />{cifra.unidad && <small> {cifra.unidad}</small>}</p>}
    </div>
  )
}

export function Actionables({ panel, sub, titulo, periodo, cifra, consulta, contenido }: {
  panel: Panel; sub: Subpestana; titulo: string; periodo: string; cifra: { valor: Paint; unidad?: string } | null; consulta: string; contenido: React.ReactNode
}) {
  return (
    <PanelMarco titulo={titulo} cerrar={conPanel(consulta, null)} cabeza={<Cabeza titulo={titulo} periodo={periodo} cifra={cifra} />}>
      <nav className={styles.pestanas} aria-label="Pestañas">
        {PESTANAS.map(([id, texto]) => {
          const icono = ICONOS[id]
          return (
            <Link
              key={id} href={conPanel(consulta, panel.clave, id)} scroll={false} replace
              aria-current={id === panel.pestana ? 'page' : undefined}
              aria-label={id === 'actividad' ? undefined : texto} title={id === 'actividad' ? undefined : texto}
              className={id === 'configuracion' ? styles.pestanaEngrane : undefined}
            >{id === 'actividad' ? texto : id === 'configuracion' ? <Engrane /> : <Icono src={icono as string} size={20} />}</Link>
          )
        })}
      </nav>
      <div className={styles.cuerpo}>
        {panel.pestana === 'configuracion' && (
          <>
            <h3 className={styles.panelSeccion}>Configuración</h3>
            <nav className={styles.subpestanas} aria-label="Configuración">
              {SUBPESTANAS.map(([id, texto]) => (
                <Link
                  key={id} href={conPanel(consulta, panel.clave, 'configuracion', id)} scroll={false} replace
                  aria-current={id === sub ? 'page' : undefined}
                >{texto}</Link>
              ))}
            </nav>
          </>
        )}
        {contenido}
      </div>
    </PanelMarco>
  )
}
