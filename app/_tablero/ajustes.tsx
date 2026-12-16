// The content of each settings section the menu opens.
import { readChannelSources } from '@/lib/bob/channel-sources-db.ts'
import { audienceFor } from '@/lib/bob/screen-copy.ts'
import type { Seccion } from '@/lib/bob/tablero-ajustes.ts'
import { readBots, readContactos, readOrganizacion, readReglas } from '@/lib/bob/tablero-ajustes-db.ts'
import { AutoBotz } from './autobotz'
import { AutoComm } from './autocomm'
import { Nota } from './centros'
import { Cuenta } from './cuenta'
import { Reglas } from './reglas'

export async function contenidoDeAjustes(seccion: Seccion, orgId: string, role: string | null) {
  const puedeEditar = role === 'admin' || role === 'analyst'
  try {
    if (seccion === 'autobotz') return <AutoBotz bots={await readBots(orgId)} ahora={new Date()} tecnico={audienceFor(role) === 'technical'} />
    if (seccion === 'reglas') {
      const [reglas, contactos, bots] = await Promise.all([readReglas(orgId), puedeEditar ? readContactos(orgId) : [], puedeEditar ? readBots(orgId) : []])
      return <Reglas {...reglas} puedeEditar={puedeEditar} contactos={contactos} bots={bots} />
    }
    if (seccion === 'cuenta') {
      // Loaded here: it reads the request's cookies, and only this section asks.
      const { boxSession } = await import('@/lib/bob/box-auth.ts')
      const [organizacion, sesion, fuentes] = await Promise.all([readOrganizacion(orgId), boxSession(), readChannelSources(orgId)])
      return <Cuenta organizacion={organizacion} correo={sesion.kind === 'user' ? sesion.user.email : null} role={role} canales={fuentes.channels} />
    }
    return <AutoComm contactos={await readContactos(orgId)} puedeEditar={puedeEditar} />
  } catch (e) {
    console.error(`tablero: ${seccion} settings failed`, e)
    return <Nota>No se pudo leer esta sección en este momento.</Nota>
  }
}
