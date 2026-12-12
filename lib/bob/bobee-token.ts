// The user's GoTrue access token in the box, to forward to BObee's service (BQ-4).
// The proxy has already checked and refreshed the session on this request.
import { cookies } from 'next/headers'
import { ACCESS_COOKIE } from './session.ts'

export async function bobeeToken(): Promise<string | null> {
  return (await cookies()).get(ACCESS_COOKIE)?.value || null
}
