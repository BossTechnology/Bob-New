import { redirect } from 'next/navigation'
import { isBox } from '@/lib/bob/runtime.ts'
import { Tablero } from './_tablero/tablero'

export const dynamic = 'force-dynamic'

type Search = Promise<Record<string, string | string[] | undefined>>

// In the box `/` is the dashboard (BOB-50), the only screen. Outside the box
// the simulator is the entry.
export default async function Home({ searchParams }: { searchParams?: Search }) {
  if (!isBox()) redirect('/dashboard.html')
  return <Tablero search={(await searchParams) ?? {}} />
}
