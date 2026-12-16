// The one way the board writes: JSON, and the route's own message on refusal.
export async function escribir(url: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method, cache: 'no-store', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (res.ok) return null
    const json = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null
    return json?.error ?? `No se pudo guardar (${res.status}).`
  } catch {
    return 'No se pudo guardar: sin conexión con BOb.'
  }
}
