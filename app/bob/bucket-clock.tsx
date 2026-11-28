'use client'
// A bucket on the clock of the bucket (Slice 5, spec §7): the instant it starts
// and the one it ends, never "when the evaluator wrote the row". The server
// renders UTC (it cannot know the browser's zone); the viewer's browser repaints
// it local. The technical reader keeps UTC.
import { useSyncExternalStore } from 'react'
import { formatWindow } from '@/lib/bob/screen-copy.ts'

const subscribe = () => () => {}
const BUCKET_MS = 300_000

const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')}Z`

// Epoch milliseconds, not ISO strings: the viewer's payload carries no ISO instant.
export function BucketClock({ start, technical, end = start + BUCKET_MS }: { start: number; technical: boolean; end?: number }) {
  const local = useSyncExternalStore(
    subscribe,
    () => formatWindow(new Date(start), new Date(end)),
    () => `${formatWindow(new Date(start), new Date(end), 'UTC')} (UTC)`,
  )
  if (technical) return <span>{utc(start)} → {utc(end)}</span>
  return <span>{local}</span>
}

// One instant of the bucket clock (breached_since, last_fired_at, ...).
export function InstantClock({ at, technical }: { at: number; technical: boolean }) {
  const f = (timeZone?: string) => new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(at))
  const local = useSyncExternalStore(subscribe, () => f(), () => `${f('UTC')} (UTC)`)
  return <span>{technical ? utc(at) : local}</span>
}
