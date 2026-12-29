export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'

const BACKEND_URL = process.env.QA_BACKEND_URL || ''

function checkAuth(request: NextRequest): boolean {
  const pw = request.headers.get('x-admin-password') ?? ''
  return pw === (process.env.ADMIN_PASSWORD ?? '')
}

// POST - Toggle active/inactive
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  if (!checkAuth(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const body = await request.json()
    const res = await fetch(`${BACKEND_URL}/onboarding/admin/campaigns/${params.id}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.QA_BACKEND_API_KEY ?? '' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    return NextResponse.json(data, { status: res.status })
  } catch (error: any) {
    console.error('Admin campaign toggle error:', error?.message ?? error)
    return NextResponse.json({ success: false, error: 'Failed to toggle campaign' }, { status: 500 })
  }
}
