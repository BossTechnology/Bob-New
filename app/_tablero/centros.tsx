// The four intelligence centres (580 px): pills that filter, what is urgent,
// patterns, root cause and responses.
import Link from 'next/link'
import { readActions } from '@/lib/bob/actions-db.ts'
import { readAlerts } from '@/lib/bob/alerts-db.ts'
import { readAnomaliesScreen } from '@/lib/bob/anomalies-db.ts'
import type { Query } from '@/lib/bob/projection-reader.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import { readCola } from '@/lib/bob/tablero-cola.ts'
import { readThresholds } from '@/lib/bob/thresholds-db.ts'
import {
  alertasDelTablero, conCentro, enCola, filtrarAlertas, FILTROS_ACCION, FILTROS_ALARMA, FILTROS_ALERTA, FILTROS_ANOMALIA, patrones,
  tarjetaAccion, tarjetaAlerta, tarjetaAnomalia, tarjetaConfigurada, type Centro, type Configurada,
} from '@/lib/bob/tablero-centros.ts'
import type { TableroRead } from '@/lib/bob/tablero.ts'
import { CycleLine } from './cycle-line'
import { Tarjetas } from './tarjetas'
import styles from './tablero.module.css'

const MAX = 200

export const Nota = ({ children }: { children: React.ReactNode }) => <p className={styles.nota}>{children}</p>

export const Seccion = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
  <section className={styles.bloque}><h3>{titulo}</h3>{children}</section>
)

export function Pildoras({ consulta, centro, filtro, pildoras }: {
  consulta: string; centro: Centro; filtro: string; pildoras: readonly (readonly [string, string])[]
}) {
  return (
    <nav className={styles.pildoras} aria-label="Filtro">
      {pildoras.map(([id, texto]) => (
        <Link key={id} href={conCentro(consulta, centro, id)} scroll={false} replace aria-current={id === filtro ? 'true' : undefined}>{texto}</Link>
      ))}
    </nav>
  )
}

async function alertas(orgId: string, read: TableroRead, consulta: string, filtro: string) {
  const r = await readAlerts(orgId, { limit: MAX })
  const { lista, abiertas } = alertasDelTablero(r.alerts, read.window)
  const urgentes = lista.filter((a) => abiertas.has(a.id) && a.severity === 'critical')
  const dichos = patrones(lista)
  const pildoras = <Pildoras consulta={consulta} centro="alertas" filtro={filtro} pildoras={FILTROS_ALERTA} />
  if (filtro === 'respuestas') {
    const acciones = await readActions(orgId, { limit: MAX })
    const ids = new Set(lista.map((a) => a.id))
    return (
      <>
        {pildoras}
        <Seccion titulo="Respuestas">
          <Tarjetas tarjetas={acciones.actions.filter((x) => ids.has(x.alert_log_id)).map(tarjetaAccion)} vacio="Ninguna alerta tiene una respuesta registrada." />
        </Seccion>
      </>
    )
  }
  // Absent is not zero: with nobody evaluating, an empty list is not «none»
  // (before BOB-50 the /bob/alerts screen said it; now the centre does).
  const nunca = r.cycle.last === null
  return (
    <>
      {pildoras}
      <div className={styles.ciclo}><CycleLine cycle={r.cycle} /></div>
      {filtro === 'todas' && urgentes.length > 0 && (
        <Seccion titulo="Urgente"><Tarjetas tarjetas={urgentes.map(tarjetaAlerta)} vacio="" /></Seccion>
      )}
      <Seccion titulo="Alertas">
        <Tarjetas tarjetas={filtrarAlertas(lista, filtro).map(tarjetaAlerta)} vacio={nunca ? '' : 'No hay alertas en este periodo.'} />
        {r.truncated && <Nota>Solo se leen las {MAX} más recientes.</Nota>}
      </Seccion>
      <Seccion titulo="Patrones">{dichos.length ? dichos.map((d) => <Nota key={d}>{d}</Nota>) : <Nota>Sin alertas no hay patrón.</Nota>}</Seccion>
      <Seccion titulo="Causa raíz"><Nota>BOb no la determina para las alertas.</Nota></Seccion>
    </>
  )
}

// The response rules of one kind, with the metric their limit is on.
async function configuradas(orgId: string, tipo: 'action' | 'alarm'): Promise<Configurada[]> {
  const t = await readThresholds(orgId)
  return t.responses.filter((r) => r.type === tipo).map((r) => {
    const limite = t.thresholds.find((x) => x.id === r.threshold_id)
    return { id: r.id, nombre: r.name, metrica: limite?.metric_id ?? '', alcance: limite?.scope_ref ?? null, nivel: r.trigger_level }
  })
}

const nombreDe = (read: TableroRead) => (id: string) => read.channels.find((c) => c.id === id)?.name ?? 'Canal'

async function anomalias(orgId: string, read: TableroRead, consulta: string, filtro: string, periodo: Query, a: Audience) {
  const s = await readAnomaliesScreen(orgId, periodo)
  const pildoras = <Pildoras consulta={consulta} centro="anomalias" filtro={filtro} pildoras={FILTROS_ANOMALIA} />
  if (!s.present) return <>{pildoras}<Nota>La detección de anomalías no está disponible en esta caja.</Nota></>
  if (filtro === 'resueltas') return <>{pildoras}<Nota>BOb no sabe todavía cuándo termina una anomalía.</Nota></>
  if (filtro === 'respuestas') return <>{pildoras}<Nota>Las anomalías se muestran; BOb todavía no responde a ellas.</Nota></>
  const mias = s.detections.filter((d) => d.channel_id === null || read.window.channelIds.includes(d.channel_id))
  const porCanal = new Map<string, number>()
  for (const d of mias) if (d.channel_id) porCanal.set(d.channel_id, (porCanal.get(d.channel_id) ?? 0) + 1)
  return (
    <>
      {pildoras}
      {s.sourceAbsent && <Nota>La fuente de anomalías no está confirmada hasta el final del periodo: puede haber más.</Nota>}
      <Seccion titulo="Anomalías">
        <Tarjetas tarjetas={mias.map((d) => tarjetaAnomalia(d, nombreDe(read), a))} vacio={s.sourceAbsent ? 'Sin dato.' : 'No hay anomalías en este periodo.'} />
      </Seccion>
      <Seccion titulo="Patrones">
        {porCanal.size === 0 ? <Nota>Sin anomalías no hay patrón.</Nota>
          : [...porCanal].sort((x, y) => y[1] - x[1]).map(([id, n]) => <Nota key={id}>{nombreDe(read)(id)}: {n}</Nota>)}
      </Seccion>
      <Seccion titulo="Causa raíz y cadena"><Nota>Sin dato.</Nota></Seccion>
    </>
  )
}

// Alarm: a broadcast to the whole company (RS-10: Company contacts only).
async function alarmas(orgId: string, consulta: string, filtro: string) {
  const pildoras = <Pildoras consulta={consulta} centro="alarmas" filtro={filtro} pildoras={FILTROS_ALARMA} />
  if (filtro === 'respuestas') return <>{pildoras}<Nota>BOb todavía no transmite: ninguna alarma ha tenido respuesta.</Nota></>
  if (filtro === 'disparadas') {
    const r = await readCola(orgId, 'alarm')
    return (
      <>
        {pildoras}
        <Nota>Ninguna difusión está confirmada: BOb todavía no transmite.</Nota>
        <Tarjetas tarjetas={r.items.map(tarjetaAccion)} vacio="Ninguna alarma se ha disparado." />
      </>
    )
  }
  return <>{pildoras}<Tarjetas tarjetas={(await configuradas(orgId, 'alarm')).map(tarjetaConfigurada)} vacio="No hay alarmas configuradas." /></>
}

async function acciones(orgId: string, consulta: string, filtro: string) {
  const pildoras = <Pildoras consulta={consulta} centro="acciones" filtro={filtro} pildoras={FILTROS_ACCION} />
  if (filtro === 'configuradas') {
    return <>{pildoras}<Tarjetas tarjetas={(await configuradas(orgId, 'action')).map(tarjetaConfigurada)} vacio="No hay acciones configuradas." /></>
  }
  const r = await readCola(orgId, 'action')
  const lista = filtro === 'historial' ? r.items.filter((x) => !enCola(x)) : r.items.filter(enCola)
  return (
    <>
      {pildoras}
      <Nota>BOb todavía no transmite: ninguna acción de esta lista está confirmada como hecha.</Nota>
      <Tarjetas tarjetas={lista.map(tarjetaAccion)} vacio={filtro === 'historial' ? 'No hay historial.' : 'No hay acciones en cola.'} />
    </>
  )
}

export async function contenidoDeCentro(
  centro: Centro, filtro: string, orgId: string, read: TableroRead, consulta: string, periodo: Query, a: Audience,
): Promise<React.ReactNode> {
  try {
    if (centro === 'alertas') return await alertas(orgId, read, consulta, filtro)
    if (centro === 'anomalias') return await anomalias(orgId, read, consulta, filtro, periodo, a)
    if (centro === 'alarmas') return await alarmas(orgId, consulta, filtro)
    return await acciones(orgId, consulta, filtro)
  } catch (e) {
    console.error(`tablero: ${centro} centre failed`, e)
    return <Nota>No se pudo leer este centro en este momento.</Nota>
  }
}

// A panel's Anomalías tab: a detection belongs to a channel, never to a metric.
export async function anomaliasDePanel(orgId: string, read: TableroRead, canal: string | null, periodo: Query, a: Audience) {
  if (!canal) return <Nota>Las anomalías no se asignan a una métrica. Se ven en su centro y por canal.</Nota>
  try {
    const s = await readAnomaliesScreen(orgId, periodo)
    if (!s.present) return <Nota>La detección de anomalías no está disponible en esta caja.</Nota>
    const mias = s.detections.filter((d) => d.channel_id === canal)
    return <Tarjetas tarjetas={mias.map((d) => tarjetaAnomalia(d, nombreDe(read), a))} vacio={s.sourceAbsent ? 'Sin dato.' : 'No hay anomalías en este periodo.'} />
  } catch (e) {
    console.error('tablero: anomalies tab failed', e)
    return <Nota>No se pudieron leer las anomalías en este momento.</Nota>
  }
}

// A panel's Alarmas and Acciones tabs: what is configured for the metric and what was queued.
export async function respuestasDePanel(orgId: string, tipo: 'alarm' | 'action', metrica: string | null) {
  const [cosas, ninguna] = tipo === 'alarm' ? ['alarmas', 'Ninguna.'] : ['acciones', 'Ninguna.']
  if (!metrica) return <Nota>Esta pieza no tiene {cosas} propias.</Nota>
  try {
    const reglas = (await configuradas(orgId, tipo)).filter((r) => r.metrica === metrica)
    const r = await readCola(orgId, tipo)
    return (
      <>
        <Seccion titulo="Configuradas"><Tarjetas tarjetas={reglas.map(tarjetaConfigurada)} vacio={`No hay ${cosas} configuradas para esta métrica.`} /></Seccion>
        <Seccion titulo="En cola e historial"><Tarjetas tarjetas={r.items.filter((x) => x.metric_id === metrica).map(tarjetaAccion)} vacio={ninguna} /></Seccion>
      </>
    )
  } catch (e) {
    console.error(`tablero: ${cosas} tab failed`, e)
    return <Nota>No se pudieron leer las {cosas} en este momento.</Nota>
  }
}

// A panel's Alertas tab: the same cards, of one metric or one channel.
export async function alertasDePanel(orgId: string, read: TableroRead, metrica: string | null, canal: string | null) {
  if (!metrica && !canal) return <Nota>Esta pieza no tiene alertas propias.</Nota>
  try {
    const r = await readAlerts(orgId, { limit: MAX })
    const { lista } = alertasDelTablero(r.alerts, read.window)
    const mias = lista.filter((a) => (canal ? a.channel_id === canal : a.metric_id === metrica))
    return <Tarjetas tarjetas={mias.map(tarjetaAlerta)} vacio="No hay alertas en este periodo." />
  } catch (e) {
    console.error('tablero: alerts tab failed', e)
    return <Nota>No se pudieron leer las alertas en este momento.</Nota>
  }
}
