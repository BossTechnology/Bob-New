'use client'
// Reads the page again every minute: the server renders it anew and what is
// open stays open.
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

export const REFRESH_MS = 60_000

export function Refresco() {
  const router = useRouter()
  useEffect(() => {
    const t = setInterval(() => router.refresh(), REFRESH_MS)
    return () => clearInterval(t)
  }, [router])
  return null
}
