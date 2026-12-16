// The dashboard at `/` (BOB-50): the demo's screen painted from bob. The demo
// is the visual reference (BOb-engine docs/demo-bob/). A piece with no data
// keeps its place and says so: nothing here is invented.
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { bobeeConfigured } from '@/lib/bob/tablero.ts'
import { Barra } from './barra'
import { SinDato } from './sin-dato'
import styles from './tablero.module.css'

export type TableroSearch = Record<string, string | string[] | undefined>

const Aviso = ({ texto }: { texto: string }) => (
  <main className={styles.root}><p className={styles.aviso} role="alert">{texto}</p></main>
)

export async function Tablero(props: { search: TableroSearch }) {
  void props
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Aviso texto="BOb no puede leer su base. Vuelve a intentarlo en un momento." />
  if (gate === 'forbidden') return <Aviso texto="Esta cuenta no tiene acceso a BOb en esta caja." />

  return (
    <div className={styles.root}>
      {/* The demo's face, from the origin the box's CSP already allows. */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" precedence="default" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700;800&display=swap" />
      <Barra bobee={bobeeConfigured()} />
      <main className={styles.grid}>
        <div className={styles.izquierda}>
          <section>
            <h2 className={styles.seccion}>Interacciones</h2>
            <div className={styles.interacciones}>
              <div className={styles.panel}><h3 className={styles.titulo}>Sesiones</h3><SinDato /></div>
              <div className={styles.panel}><h3 className={styles.titulo}>Canales</h3><SinDato /></div>
              <div className={styles.panel}><h3 className={styles.titulo}>Tiempo Prom.</h3><SinDato /></div>
            </div>
          </section>
          <section className={styles.crece}>
            <div className={styles.calidadTop}><h2 className={styles.seccion}>Calidad y experiencia</h2></div>
            <div className={styles.sentimiento}><h3 className={styles.titulo}>Ánimo &amp; Sentimiento</h3><SinDato /></div>
          </section>
        </div>
        <div className={styles.derecha}>
          <h2 className={styles.seccion}>Rendimiento</h2>
          <div className={styles.rendimiento}><div className={styles.panel}><h3 className={styles.titulo}>Stats</h3><SinDato /></div></div>
        </div>
        <div className={styles.abajoIzquierda}>
          <div className={styles.listas}>
            <div className={styles.lista}><h3 className={styles.titulo}>Temas</h3><SinDato /></div>
            <div className={styles.lista}><h3 className={styles.titulo}>Acciones</h3><SinDato /></div>
          </div>
        </div>
        <div className={styles.abajoDerecha}>
          <div className={styles.preguntas}>
            <div className={styles.preguntasTitulos}><h3>Preguntas Frecuentes</h3><h3>Palabras Populares</h3></div>
            <SinDato />
          </div>
        </div>
      </main>
    </div>
  )
}
