// Shared auth check for backend-to-portal onboarding webhooks (campaign-added,
// application-approved, application-rejected, io-countersigned, ...). Without
// this, anyone who knows/guesses an id could POST directly to these routes and
// re-trigger vendor emails - confirmed exploitable during testing.
import { timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'

// Same value as the QA backend's MONITOR_API_KEY - both are already set.
export function requireBackendApiKey(request: NextRequest): NextResponse | null {
  const expected = process.env.QA_BACKEND_API_KEY
  if (!expected) {
    return NextResponse.json({ success: false, error: 'Backend authentication is not configured' }, { status: 503 })
  }
  const provided = request.headers.get('x-api-key') ?? ''
  const expectedBuf = Buffer.from(expected)
  const providedBuf = Buffer.from(provided)
  const matches = expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf)
  if (!matches) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  return null
}
