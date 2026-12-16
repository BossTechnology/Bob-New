'use client'
// A channel's checkbox: it changes the URL and the whole dashboard is read again.
import { useRouter } from 'next/navigation'
import { conCanal } from '@/lib/bob/tablero-filtros.ts'

export function Casilla({ id, nombre, todos, marcados, consulta }: { id: string; nombre: string; todos: string[]; marcados: string[]; consulta: string }) {
  const router = useRouter()
  return (
    <input
      type="checkbox" checked={marcados.includes(id)} aria-label={`Incluir ${nombre}`}
      onChange={() => {
        const q = conCanal(consulta, todos, marcados, id)
        router.push(q ? `/?${q}` : '/', { scroll: false })
      }}
    />
  )
}
