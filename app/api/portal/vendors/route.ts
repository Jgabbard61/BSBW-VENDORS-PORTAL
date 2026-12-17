export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'

// Admin-only vendor picker list — a 'vendor' role has nothing to pick, they only
// ever see their own data.
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const vendors = await prisma.vendor_profile.findMany({
    where: { role: 'vendor' },
    orderBy: { company_name: 'asc' },
    select: { id: true, company_name: true },
  })
  return NextResponse.json({ vendors })
}
