// The four intelligence centres (580 px): pills that filter, what is urgent,
// patterns, root cause and responses.
import Link from 'next/link'
import { readActions } from '@/lib/bob/actions-db.ts'
import { readAlerts } from '@/lib/bob/alerts-db.ts'
import {
  alertasDelTablero, conCentro, filtrarAlertas, FILTROS_ALERTA, patrones, tarjetaAccion, tarjetaAlerta, type Centro,
} from '@/lib/bob/tablero-centros.ts'
import type { TableroRead } from '@/lib/bob/tablero.ts'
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
        <Seccion titulo="Responses">
          <Tarjetas tarjetas={acciones.actions.filter((x) => ids.has(x.alert_log_id)).map(tarjetaAccion)} vacio="Ninguna alerta tiene una respuesta registrada." />
        </Seccion>
      </>
    )
  }
  return (
    <>
      {pildoras}
      {filtro === 'todas' && urgentes.length > 0 && (
        <Seccion titulo="Urgente"><Tarjetas tarjetas={urgentes.map(tarjetaAlerta)} vacio="" /></Seccion>
      )}
      <Seccion titulo="Alertas">
        <Tarjetas tarjetas={filtrarAlertas(lista, filtro).map(tarjetaAlerta)} vacio="No hay alertas en este periodo." />
        {r.truncated && <Nota>Solo se leen las {MAX} más recientes.</Nota>}
      </Seccion>
      <Seccion titulo="Patrones">{dichos.length ? dichos.map((d) => <Nota key={d}>{d}</Nota>) : <Nota>Sin alertas no hay patrón.</Nota>}</Seccion>
      <Seccion titulo="Causa raíz"><Nota>BOb no la determina para las alertas.</Nota></Seccion>
    </>
  )
}

export async function contenidoDeCentro(
  centro: Centro, filtro: string, orgId: string, read: TableroRead, consulta: string,
): Promise<React.ReactNode> {
  try {
    if (centro === 'alertas') return await alertas(orgId, read, consulta, filtro)
  } catch (e) {
    console.error(`tablero: ${centro} centre failed`, e)
    return <Nota>No se pudo leer este centro en este momento.</Nota>
  }
  const [href, texto] = centro === 'anomalias' ? ['/bob/anomalies', 'Anomalías'] : ['/bob/actions', 'Acciones']
  return <Nota>Todavía no está en este centro. <Link href={href}>Abrir {texto}</Link>.</Nota>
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
