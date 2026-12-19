// The dashboard at `/` (BOB-50): the demo's screen painted from bob. The demo
// is the visual reference (BOb-engine docs/demo-bob/). A piece with no data
// keeps its place and says so: nothing here is invented.
import Link from 'next/link'
import { BobConfigError, boxOrgId } from '@/lib/bob/runtime.ts'
import { audienceFor, type Audience } from '@/lib/bob/screen-copy.ts'
import { requireScreen } from '@/lib/bob/screen-gate.ts'
import { interactionsView, rendimientoView, sentimientoView, type TableroRead } from '@/lib/bob/tablero.ts'
import { readContadores } from '@/lib/bob/tablero-contadores.ts'
import { readTablero } from '@/lib/bob/tablero-db.ts'
import { leerFiltros, PERIODOS } from '@/lib/bob/tablero-filtros.ts'
import { CENTROS, conAlerta, conCentro, leerAlerta, leerCentro } from '@/lib/bob/tablero-centros.ts'
import { readAlertDetail } from '@/lib/bob/alerts-db.ts'
import { AlertDetailView } from './alerta'
import { Nota } from './centros'
import { cifraDe, leerPanel, leerSubpestana, tituloDe } from '@/lib/bob/tablero-panel.ts'
import { Barra } from './barra'
import { Interacciones } from './interacciones'
import { Abre } from './abre'
import { Actionables } from './panel'
import { contenidoDe } from './pestanas'
import { contenidoDeCentro } from './centros'
import { PanelMarco } from './panel-marco'
import { contenidoDeAjustes } from './ajustes'
import { conAjustes, leerAjustes, SECCIONES } from '@/lib/bob/tablero-ajustes.ts'
import { Marco } from './marco'
import { Refresco } from './refresco'
import { Rendimiento } from './rendimiento'
import { Sentimiento } from './sentimiento'
import { SinDato } from './sin-dato'
import styles from './tablero.module.css'

export type TableroSearch = Record<string, string | string[] | undefined>

const Aviso = ({ texto, volver = false }: { texto: string; volver?: boolean }) => (
  <main className={styles.root}>
    <p className={styles.aviso} role="alert">{texto} {volver && <Link href="/">Volver a Ahora</Link>}</p>
  </main>
)

export async function Tablero({ search }: { search: TableroSearch }) {
  const gate = await requireScreen()
  if (gate === 'unavailable') return <Aviso texto="BOb no puede leer su base. Vuelve a intentarlo en un momento." />
  if (gate === 'forbidden') return <Aviso texto="Esta cuenta no tiene acceso a BOb en esta caja." />
  const audience = audienceFor(gate.role)

  // «Ahora» is the frame the demo opens on.
  const filtros = leerFiltros(search)
  const consulta = new URLSearchParams(
    Object.entries(search).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])),
  ).toString()

  let read: TableroRead
  try {
    read = await readTablero(boxOrgId(), filtros.q, undefined, filtros.canales)
  } catch (e) {
    // A window the reader refuses (backwards, over 31 days): say so and offer the way back.
    if (e instanceof BobConfigError && e.message.startsWith('ventana')) {
      return <Aviso texto={`Ese periodo no se puede leer: ${e.message}.`} volver />
    }
    console.error('tablero: read failed', e)
    // The page keeps trying; meanwhile no figure of another moment is shown.
    return <><Refresco /><Aviso texto="BOb no puede leer sus datos en este momento. Se reintenta solo." /></>
  }

  const contadores = await readContadores(boxOrgId(), undefined, filtros.q)
  // Settings, a centre and a panel are never open together. An alert's detail
  // opens on top of any of them and, while open, is the only thing read.
  const puedeEditar = gate.role === 'admin' || gate.role === 'analyst'
  const alerta = leerAlerta(search)
  const enAlerta = alerta ? await detalleDeAlerta(alerta, audience, consulta) : null
  const ajustes = alerta ? null : leerAjustes(search)
  const enAjustes = ajustes ? await contenidoDeAjustes(ajustes, boxOrgId(), gate.role) : null
  const centro = alerta || ajustes ? null : leerCentro(search)
  const enCentro = centro
    ? await contenidoDeCentro(centro.centro, centro.filtro, boxOrgId(), read, consulta, filtros.q, audience)
    : null
  const panel = alerta || ajustes || centro ? null : leerPanel(search)
  const sub = leerSubpestana(search)
  const contenido = panel
    ? await contenidoDe(panel, read, audience, boxOrgId(), filtros.q, puedeEditar, sub)
    : null

  return (
    <div className={styles.root}>
      {/* The demo's face, from the origin the box's CSP already allows. */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" precedence="default" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700;800&display=swap" />
      <Barra hasta={read.watermark?.toISOString() ?? null} contadores={contadores} consulta={consulta} marco={<Marco periodo={filtros.periodo} consulta={consulta} />} />
      {filtros.vivo && <Refresco />}
      <main className={styles.grid}>
        <div className={styles.izquierda}>
          <Interacciones view={interactionsView(read, audience)} consulta={consulta} quieto={!filtros.vivo} />
          <section className={styles.crece}>
            <div className={styles.calidadTop}>
              <h2 className={styles.seccion}>Calidad y experiencia</h2>
              <Abre clave="nps" consulta={consulta} nombre="NPS"><span className={styles.nps} title="BOb todavía no recibe encuestas NPS.">NPS: sin dato</span></Abre>
            </div>
            <Sentimiento view={sentimientoView(read, audience)} consulta={consulta} />
          </section>
        </div>
        <div className={styles.derecha}>
          <h2 className={styles.seccion}>Rendimiento</h2>
          <Rendimiento
            consulta={consulta}
            rows={rendimientoView(read, audience)}
            aviso={read.sinEstados
              ? 'Este periodo no se pudo calcular completo: no se muestran los totales.'
              : read.status === 'unreadable' ? 'No se pudieron evaluar los límites en este momento.' : undefined}
          />
        </div>
        <div className={styles.abajoIzquierda}>
          <div className={styles.listas}>
            <div className={styles.lista}><h3 className={styles.titulo}><Abre clave="temas" consulta={consulta} nombre="Temas">Temas</Abre></h3><SinDato /></div>
            <div className={styles.lista}><h3 className={styles.titulo}><Abre clave="lista-acciones" consulta={consulta} nombre="Acciones">Acciones</Abre></h3><SinDato /></div>
          </div>
        </div>
        <div className={styles.abajoDerecha}>
          <div className={styles.preguntas}>
            <div className={styles.preguntasTitulos}><h3><Abre clave="preguntas" consulta={consulta} nombre="Preguntas Frecuentes">Preguntas Frecuentes</Abre></h3><h3><Abre clave="palabras" consulta={consulta} nombre="Palabras Populares">Palabras Populares</Abre></h3></div>
            <SinDato />
          </div>
        </div>
      </main>
      {alerta && (
        <PanelMarco centro titulo="Detalle de la alerta" cerrar={conAlerta(consulta, null)}>
          <div className={styles.cuerpo}>{enAlerta}</div>
        </PanelMarco>
      )}
      {ajustes && (
        <PanelMarco titulo={SECCIONES[ajustes]} cerrar={conAjustes(consulta, null)}>
          <div className={styles.cuerpo}>{enAjustes}</div>
        </PanelMarco>
      )}
      {centro && (
        <PanelMarco centro titulo={CENTROS[centro.centro]} cerrar={conCentro(consulta, null)}>
          <div className={styles.cuerpo}>{enCentro}</div>
        </PanelMarco>
      )}
      {panel && (
        <Actionables
          panel={panel} sub={sub} titulo={tituloDe(panel, read.channels)} consulta={consulta} contenido={contenido}
          periodo={PERIODOS.find(([id]) => id === filtros.periodo)?.[1] ?? ''} cifra={cifraDe(panel, read, audience)}
        />
      )}
    </div>
  )
}

async function detalleDeAlerta(id: string, a: Audience, consulta: string) {
  try {
    const d = await readAlertDetail(boxOrgId(), id)
    return d ? <AlertDetailView a={a} d={d} consulta={consulta} /> : <Nota>Esta alerta no existe o ya no se puede ver.</Nota>
  } catch (e) {
    console.error('tablero: alert detail failed', e)
    return <Nota>No se pudo leer la alerta en este momento.</Nota>
  }
}
