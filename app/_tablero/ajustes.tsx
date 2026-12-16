// The content of each settings section the menu opens.
import type { Seccion } from '@/lib/bob/tablero-ajustes.ts'
import { readBots, readContactos, readReglas } from '@/lib/bob/tablero-ajustes-db.ts'
import { AutoBotz } from './autobotz'
import { AutoComm } from './autocomm'
import { Nota } from './centros'
import { Reglas } from './reglas'

export async function contenidoDeAjustes(seccion: Seccion, orgId: string, puedeEditar: boolean, tecnico: boolean) {
  try {
    if (seccion === 'autobotz') return <AutoBotz bots={await readBots(orgId)} ahora={new Date()} tecnico={tecnico} />
    if (seccion === 'reglas') return <Reglas {...await readReglas(orgId)} puedeEditar={puedeEditar} />
    return <AutoComm contactos={await readContactos(orgId)} puedeEditar={puedeEditar} />
  } catch (e) {
    console.error(`tablero: ${seccion} settings failed`, e)
    return <Nota>No se pudo leer esta sección en este momento.</Nota>
  }
}
