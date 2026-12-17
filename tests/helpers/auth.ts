import { encode } from 'next-auth/jwt'
import type { BrowserContext } from '@playwright/test'

// Builds a valid NextAuth session cookie directly (same encode() the server
// uses to read it), so tests can land on an authenticated page without going
// through the real login form or touching the database — the jwt/session
// callbacks in lib/auth.ts are DB-free (session strategy: 'jwt'), they just
// copy fields off the token we hand them here.
export async function addSessionCookie(
  context: BrowserContext,
  baseURL: string,
  user: { id: string; role: 'vendor' | 'admin'; name: string; email: string },
) {
  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('NEXTAUTH_SECRET must be set for tests')

  const token = await encode({
    token: { sub: user.id, id: user.id, role: user.role, name: user.name, email: user.email },
    secret,
    maxAge: 30 * 24 * 60 * 60,
  })

  await context.addCookies([
    {
      name: 'next-auth.session-token',
      value: token,
      url: baseURL,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
}
