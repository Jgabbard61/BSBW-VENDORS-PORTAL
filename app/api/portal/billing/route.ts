export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { getMojaBillingCallsForPeriod } from '@/lib/moja'

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const url = new URL(req.url)
    const role = session.user.role
    let vendorId = session.user.id as string
    if (role === 'admin') {
      const requested = url.searchParams.get('vendor_id')
      if (!requested) return NextResponse.json({ error: 'vendor_id is required for admin role' }, { status: 400 })
      vendorId = requested
    }

    const vendor = await prisma.vendor_profile.findUnique({
      where: { id: vendorId },
      select: { id: true, company_name: true, moja_publisher_id: true, moja_publisher_sync_started_at: true, moja_publisher_created_at: true },
    })
    if (!vendor) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 })

    const records = await prisma.vendor_payment_record.findMany({
      where: { vendor_id: vendorId },
      orderBy: { period_start: 'desc' },
      select: {
        id: true,
        period_start: true,
        period_end: true,
        amount: true,
        status: true,
        paid_at: true,
        paid_method: true,
        paid_reference: true,
      },
    })

    const totals = records.reduce(
      (acc, r) => {
        const amt = Number(r.amount)
        if (r.status === 'paid') acc.paid += amt
        else acc.unpaid += amt
        return acc
      },
      { paid: 0, unpaid: 0 },
    )

    // Admin only logs a payment record when it actually runs a payout — a vendor
    // with none yet would otherwise see $0.00 here even while owed real money
    // (the Call Log tab's live total). Fill the gap between the latest recorded
    // period and today with a live, un-recorded "current" total computed the same
    // way the Call Log tab is, so the vendor always sees what they're actually owed.
    const latestPeriodEnd = records.length ? records[0].period_end : null
    const liveFrom = latestPeriodEnd
      ? new Date(latestPeriodEnd.getTime() + 24 * 60 * 60 * 1000)
      : vendor.moja_publisher_sync_started_at ?? vendor.moja_publisher_created_at ?? new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
    const liveTo = new Date()

    let liveRecord: { id: string; period_start: Date; period_end: Date; amount: number; status: string; paid_at: null; paid_method: null; paid_reference: null; live: true } | null = null
    if (vendor.moja_publisher_id && liveFrom < liveTo) {
      const liveRows = await getMojaBillingCallsForPeriod(liveFrom, liveTo).catch(() => [])
      const liveTotal = liveRows
        .filter((r) => r.traffic_source_id === vendor.moja_publisher_id && r.payout > 0)
        .reduce((sum, r) => sum + r.payout, 0)
      if (liveTotal > 0) {
        liveRecord = {
          id: 'live-current',
          period_start: liveFrom,
          period_end: liveTo,
          amount: Math.round(liveTotal * 100) / 100,
          status: 'unpaid',
          paid_at: null,
          paid_method: null,
          paid_reference: null,
          live: true,
        }
        totals.unpaid += liveRecord.amount
      }
    }

    return NextResponse.json({
      vendor: { id: vendor.id, company_name: vendor.company_name },
      summary: {
        totalPaid: Math.round(totals.paid * 100) / 100,
        totalUnpaid: Math.round(totals.unpaid * 100) / 100,
      },
      records: [
        ...(liveRecord ? [liveRecord] : []),
        ...records.map((r) => ({ ...r, amount: Number(r.amount) })),
      ],
    })
  } catch (error: any) {
    console.error('Portal billing error:', error?.message ?? error)
    return NextResponse.json({ error: 'Failed to load billing' }, { status: 500 })
  }
}
