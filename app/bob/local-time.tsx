'use client'
// An instant in the viewer's own time zone. The server renders it in UTC (it
// cannot know the browser's zone); the browser repaints it local. Epoch
// milliseconds in, so the viewer's payload carries no ISO instant (review of PR #66).
import { useSyncExternalStore } from 'react'
import { hourText, instantText, rebuiltText } from '@/lib/bob/drilldown.ts'

const subscribe = () => () => {}

export type InstantKind = 'hour' | 'instant' | 'rebuilt'

export function textOf(kind: InstantKind, at: number, timeZone?: string): string {
  const d = new Date(at)
  const utc = timeZone === 'UTC' ? ' UTC' : ''
  if (kind === 'hour') return `${hourText(d, timeZone)}${utc}`
  if (kind === 'instant') return instantText(d, timeZone)
  return rebuiltText(d, 'viewer', timeZone)
}

export function LocalInstant({ at, kind }: { at: number; kind: InstantKind }) {
  const text = useSyncExternalStore(subscribe, () => textOf(kind, at), () => textOf(kind, at, 'UTC'))
  return <span>{text}</span>
}
