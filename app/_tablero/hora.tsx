'use client'
// An instant in the reader's own time zone: the server's would be another
// one, so it is written after mounting.
import { useSyncExternalStore } from 'react'

const none = () => () => {}

export function Hora({ iso, conFecha = false }: { iso: string; conFecha?: boolean }) {
  const text = useSyncExternalStore(
    none,
    () => new Date(iso).toLocaleString('es-CO', conFecha ? { dateStyle: 'short', timeStyle: 'short' } : { hour: '2-digit', minute: '2-digit' }),
    () => '…',
  )
  return <time dateTime={iso}>{text}</time>
}
