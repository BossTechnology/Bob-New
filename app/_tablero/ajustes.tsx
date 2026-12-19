// The content of each settings section the menu opens.
import { readChannelSources } from '@/lib/bob/channel-sources-db.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import { readThresholdsScreen } from '@/lib/bob/thresholds-db.ts'
import type { Seccion } from '@/lib/bob/tablero-ajustes.ts'
import { readBots, readContactos, readOrganizacion } from '@/lib/bob/tablero-ajustes-db.ts'
import { AutoBotz } from './autobotz'
import { AutoComm } from './autocomm'
import { CanalesDeOrigen } from './canales'
import { Nota } from './centros'
import { Cuenta } from './cuenta'
import { Umbrales } from './umbrales'

export async function contenidoDeAjustes(seccion: Seccion, orgId: string, role: string | null) {
  const puedeEditar = role === 'admin' || role === 'analyst'
  const a = audienceFor(role)
  try {
    if (seccion === 'umbrales') return <Umbrales a={a} canEdit={puedeEditar} read={await readThresholdsScreen(orgId, {})} />
    if (seccion === 'autobotz') return <AutoBotz bots={await readBots(orgId)} ahora={new Date()} tecnico={a === 'technical'} />
    if (seccion === 'cuenta') {
      // Loaded here: it reads the request's cookies, and only this section asks.
      const { boxSession } = await import('@/lib/bob/box-auth.ts')
      const [organizacion, sesion, fuentes] = await Promise.all([readOrganizacion(orgId), boxSession(), readChannelSources(orgId)])
      return (
        <Cuenta
          organizacion={organizacion} correo={sesion.kind === 'user' ? sesion.user.email : null} role={role} canales={fuentes.channels}
          origen={role === 'admin' ? <CanalesDeOrigen a={a} canEdit read={fuentes} /> : undefined}
        />
      )
    }
    return <AutoComm contactos={await readContactos(orgId)} puedeEditar={puedeEditar} />
  } catch (e) {
    console.error(`tablero: ${seccion} settings failed`, e)
    return <Nota>No se pudo leer esta sección en este momento.</Nota>
  }
}
