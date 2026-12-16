import { redirect } from 'next/navigation'
import { tableroOn } from '@/lib/bob/runtime.ts'
import { Tablero } from './_tablero/tablero'

export const dynamic = 'force-dynamic'

type Search = Promise<Record<string, string | string[] | undefined>>

// With the box's switch on (BOB_TABLERO=1, BOB-50) `/` is the dashboard.
// Otherwise the simulator is the entry, in and out of the box: in the box it
// stops inventing and paints bob's projections (public/bob-live.mjs, P-4).
export default async function Home({ searchParams }: { searchParams?: Search }) {
  if (!tableroOn()) redirect('/dashboard.html')
  return <Tablero search={(await searchParams) ?? {}} />
}
