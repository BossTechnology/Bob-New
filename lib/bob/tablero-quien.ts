// BOB-50 2.2: «quién está detrás» of a count and an actor. The database
// resolves every actor cell (Slice 7); this only adds up an actor's channels
// and orders them. Pure.
import type { ActorInfo, DrilldownRead } from './drilldown-reader.ts'
import { paintActorTotal, remainderLines, remainderOf, summarizeActors, tallyText } from './drilldown.ts'
import type { Audience, Paint } from './screen-copy.ts'

export type Instancias = { id: string; instances_live: number | null; instances_total: number | null }

export type Persona = {
  id: string
  nombre: string
  // The code shown beside the name; null when the name already is the code.
  codigo: string | null
  canales: string[]
  total: Paint
  fueraDeTurno: boolean
  vivas: string | null
  detalle: { canal: string; total: Paint; tramos: string }[]
}

// The demo lists the first 40 users.
export const MAX_USUARIOS = 40

// A member's name is never read out here (ID-03: only when asked for, and the
// asking is recorded; BOb has no such action yet). Anyone not identified is ANON.
function identidad(actorType: string, x: ActorInfo | undefined): { nombre: string; codigo: string | null } {
  if (!x) return { nombre: 'Sin nombre', codigo: null }
  if (actorType === 'user') {
    return x.identity_rung === 'identified' ? { nombre: x.display_id, codigo: null } : { nombre: 'ANON', codigo: x.display_id }
  }
  // An actor BOb has no name for reads as its code.
  return x.display_name ? { nombre: x.display_name, codigo: x.display_id } : { nombre: x.display_id, codigo: null }
}

export function quienDe(
  read: DrilldownRead, canales: { id: string; name: string }[], instancias: Instancias[], a: Audience,
): { personas: Persona[]; resto: number; sueltos: string[] } {
  const elegidos = new Set(canales.map((c) => c.id))
  const nombreCanal = new Map(canales.map((c) => [c.id, c.name]))
  const info = new Map(read.actors.map((x) => [x.id, x]))
  const summaries = summarizeActors(read.cells.filter((c) => elegidos.has(c.channel_id)))

  const porActor = new Map<string, typeof summaries>()
  for (const s of summaries) porActor.set(s.actor_id, [...(porActor.get(s.actor_id) ?? []), s])

  const todas = [...porActor].map(([id, mine]) => {
    const vistos = mine.filter((s) => s.total !== null)
    // All its channels read as one actor: states and totals added, nothing made up.
    const junto = {
      ...mine[0],
      total: vistos.length ? vistos.reduce((n, s) => n + (s.total as number), 0) : null,
      provisional: mine.some((s) => s.provisional),
      derivedZeros: mine.reduce((n, s) => n + s.derivedZeros, 0),
      notConfiguredReasons: [...new Set(mine.flatMap((s) => s.notConfiguredReasons))],
      tally: mine.reduce<typeof mine[0]['tally']>((t, s) => {
        for (const [k, v] of Object.entries(s.tally) as [keyof typeof t, number][]) t[k] = (t[k] ?? 0) + v
        return t
      }, {}),
    }
    const i = instancias.find((x) => x.id === id)
    const estados = Object.keys(junto.tally)
    return {
      orden: junto.total ?? -1,
      persona: {
        id,
        ...identidad(read.actorType, info.get(id)),
        canales: mine.map((s) => nombreCanal.get(s.channel_id) ?? 'Canal'),
        total: paintActorTotal(junto, a),
        fueraDeTurno: estados.length === 1 && estados[0] === 'off_shift',
        vivas: i && i.instances_total !== null ? `${i.instances_live} de ${i.instances_total} vivas` : null,
        detalle: mine.map((s) => ({ canal: nombreCanal.get(s.channel_id) ?? 'Canal', total: paintActorTotal(s, a), tramos: tallyText(s) })),
      } satisfies Persona,
    }
  }).sort((x, y) => y.orden - x.orden || x.persona.nombre.localeCompare(y.persona.nombre, 'es'))

  const corte = read.actorType === 'user' ? MAX_USUARIOS : todas.length
  return {
    personas: todas.slice(0, corte).map((t) => t.persona),
    resto: Math.max(0, todas.length - corte),
    // What a channel counted and no actor claims.
    sueltos: canales.flatMap((c) => remainderLines(remainderOf(read.unattributed, c.id), a).map((t) => `${c.name}: ${t}`)),
  }
}
