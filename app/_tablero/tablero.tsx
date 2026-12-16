// The dashboard at `/` (BOB-50): the demo's screen painted from bob. The demo
// is the visual reference (BOb-engine docs/demo-bob/). A piece with no data
// keeps its place and says so: nothing here is invented.
import { boxOrgId } from '@/lib/bob/runtime.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { bobeeConfigured, interactionsView, rendimientoView, sentimientoView, type TableroRead } from '@/lib/bob/tablero.ts'
import { readContadores } from '@/lib/bob/tablero-contadores.ts'
import { readTablero } from '@/lib/bob/tablero-db.ts'
import { Barra } from './barra'
import { Interacciones } from './interacciones'
import { Refresco } from './refresco'
import { Rendimiento } from './rendimiento'
import { Sentimiento } from './sentimiento'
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
  const audience = audienceFor(gate.role)

  let read: TableroRead
  try {
    // «Ahora», the frame the demo opens on.
    read = await readTablero(boxOrgId(), { range: 'now' })
  } catch (e) {
    console.error('tablero: read failed', e)
    // The page keeps trying; meanwhile no figure of another moment is shown.
    return <><Refresco /><Aviso texto="BOb no puede leer sus datos en este momento. Se reintenta solo." /></>
  }

  const contadores = await readContadores(boxOrgId())

  return (
    <div className={styles.root}>
      {/* The demo's face, from the origin the box's CSP already allows. */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" precedence="default" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700;800&display=swap" />
      <Barra bobee={bobeeConfigured()} hasta={read.watermark?.toISOString() ?? null} contadores={contadores} />
      <Refresco />
      <main className={styles.grid}>
        <div className={styles.izquierda}>
          <Interacciones view={interactionsView(read, audience)} />
          <section className={styles.crece}>
            <div className={styles.calidadTop}>
              <h2 className={styles.seccion}>Calidad y experiencia</h2>
              <span className={styles.nps} title="BOb todavía no recibe encuestas NPS.">NPS: sin dato</span>
            </div>
            <Sentimiento view={sentimientoView(read, audience)} />
          </section>
        </div>
        <div className={styles.derecha}>
          <h2 className={styles.seccion}>Rendimiento</h2>
          <Rendimiento
            rows={rendimientoView(read, audience)}
            aviso={read.status === 'unreadable' ? 'No se pudieron evaluar los límites en este momento.' : undefined}
          />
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
