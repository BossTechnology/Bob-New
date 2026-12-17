// What each tab of the panel shows.
import Link from 'next/link'
import type { Query } from '@/lib/bob/projection-reader.ts'
import type { Audience } from '@/lib/bob/screen-copy.ts'
import type { TableroRead } from '@/lib/bob/tablero.ts'
import { actividad, type DetalleMetrica, type Limites, type Panel, type Subpestana } from '@/lib/bob/tablero-panel.ts'
import { METRICAS_DE_ANOMALIA } from '@/lib/bob/tablero-ajustes.ts'
import { readBots, readContactos, readReglasDeAnomalia } from '@/lib/bob/tablero-ajustes-db.ts'
import { readDetalleMetrica, readQuien } from '@/lib/bob/tablero-db.ts'
import { readThresholds } from '@/lib/bob/thresholds-db.ts'
import { quienDe } from '@/lib/bob/tablero-quien.ts'
import { Anomalias } from './anomalias'
import { AutoBotz } from './autobotz'
import { AutoComm } from './autocomm'
import { alertasDePanel, anomaliasDePanel, respuestasDePanel } from './centros'
import { Bloques } from './panel'
import { limitesDePanel } from './limites'
import { Quien } from './quien'
import styles from './tablero.module.css'

const Nota = ({ children }: { children: React.ReactNode }) => <p className={styles.nota}>{children}</p>

export async function contenidoDe(
  panel: Panel, read: TableroRead, a: Audience, orgId: string, periodo: Query, bobee: boolean, canEdit: boolean,
  sub: Subpestana = 'umbrales',
): Promise<React.ReactNode> {
  if (panel.pestana === 'actividad' && panel.actor && panel.metrica) {
    try {
      const { read: detras, instancias } = await readQuien(orgId, panel.metrica, panel.actor, read.window)
      if (!detras.present) return <Nota>El detalle por agente no está disponible.</Nota>
      return <Quien actor={panel.actor} {...quienDe(detras, read.selected, instancias, a)} />
    } catch (e) {
      console.error('tablero: actor detail failed', e)
      return <Nota>No se pudo leer quién está detrás en este momento.</Nota>
    }
  }
  if (panel.pestana === 'actividad') {
    let detalle: DetalleMetrica | null = null
    if (panel.clave.startsWith('metrica:') && panel.metrica) {
      try {
        detalle = await readDetalleMetrica(orgId, panel.metrica, read.window)
      } catch (e) {
        console.error('tablero: metric detail failed', e)
      }
    }
    let limites: Limites | null = null
    if (panel.clave === 'tiempo') {
      try {
        const t = await readThresholds(orgId)
        limites = { evalua: t.durations?.includes('interaction_duration') ?? false, filas: t.thresholds }
      } catch (e) {
        console.error('tablero: duration limits failed', e)
      }
    }
    return <Bloques bloques={actividad(panel, read, a, detalle, limites)} />
  }
  if (panel.pestana === 'alertas') return alertasDePanel(orgId, read, panel.metrica, panel.canal)
  if (panel.pestana === 'alarmas') return respuestasDePanel(orgId, 'alarm', panel.metrica)
  if (panel.pestana === 'bobee') {
    return bobee
      ? <Nota><Link href="/bob/bobee">Abrir BObee</Link></Nota>
      : <Nota>BObee está apagado en esta caja.</Nota>
  }
  if (panel.pestana === 'anomalias') return anomaliasDePanel(orgId, read, panel.canal, periodo, a)
  if (panel.pestana === 'acciones') return respuestasDePanel(orgId, 'action', panel.metrica)
  if (sub === 'umbrales') return limitesDePanel(orgId, panel.metrica, a, canEdit, panel.clave)
  return configuracion(sub, panel.metrica, orgId, a, canEdit)
}

// Configuración's other tabs. AutoComm and AutoBotz are the organization's,
// the same lists the menu opens; Anomalías is this metric's.
async function configuracion(sub: Exclude<Subpestana, 'umbrales'>, metrica: string | null, orgId: string, a: Audience, canEdit: boolean) {
  try {
    if (sub === 'autocomm') return <AutoComm contactos={await readContactos(orgId)} puedeEditar={canEdit} />
    if (sub === 'autobotz') return <AutoBotz bots={await readBots(orgId)} ahora={new Date()} tecnico={a === 'technical'} />
    if (!metrica || !METRICAS_DE_ANOMALIA.includes(metrica)) return <Nota>Esta pieza todavía no admite reglas de anomalía.</Nota>
    return <Anomalias metrica={metrica} reglas={await readReglasDeAnomalia(orgId, metrica)} puedeEditar={canEdit} />
  } catch (e) {
    console.error(`tablero: ${sub} tab failed`, e)
    return <Nota>No se pudo leer esta sección en este momento.</Nota>
  }
}
